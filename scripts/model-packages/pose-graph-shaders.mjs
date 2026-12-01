// Generate flat RGBA32F kernels from the fixed TFLite subgraph descriptors.
const elements = shape => shape.reduce((product, dimension) => product * dimension, 1);

export function textureShape(shape) {
  const texels = Math.ceil(elements(shape) / 4);
  const width = Math.min(1024, texels);
  return { width, height: Math.ceil(texels / width) };
}

function activate(value, activation) {
  if (activation === 0) return value;
  if (activation === 3) return `clamp(${value}, 0.0, 6.0)`;
  throw new Error(`Unsupported activation ${activation}`);
}

function imageCoordinates(shape) {
  const [, height, width, channels] = shape;
  if (shape.length !== 4 || shape[0] !== 1) throw new Error('Expected NHWC single-image tensor');
  return { height, width, channels, code: `int c = i % ${channels};
  int x = (i / ${channels}) % ${width};
  int y = i / (${channels} * ${width});` };
}

function filterOrigin(source, output, options, filter, dilation) {
  return [0, 1].map(axis => options.padding === 0
    ? Math.floor(Math.max(0, (output[axis + 1] - 1) * options.stride[axis] +
      (filter[axis] - 1) * dilation[axis] + 1 - source[axis + 1]) / 2)
    : 0);
}

function convolution(source, weights, output, options, depthwise) {
  const { height, width, channels } = imageCoordinates(source);
  const { code, channels: outputChannels } = imageCoordinates(output);
  const [, filterH, filterW] = weights;
  const [strideH, strideW] = options.stride;
  const [dilationH, dilationW] = options.dilation;
  const [padH, padW] = filterOrigin(source, output, options, [filterH, filterW], options.dilation);
  const weight = depthwise
    ? `(dy * ${filterW} + dx) * ${outputChannels} + c`
    : `((c * ${filterH} + dy) * ${filterW} + dx) * ${channels} + channel`;
  return `${code}
  float sum = read2(c);
  for (int dy = 0; dy < ${filterH}; dy++) {
    int sy = y * ${strideH} + dy * ${dilationH} - ${padH};
    if (sy < 0 || sy >= ${height}) continue;
    for (int dx = 0; dx < ${filterW}; dx++) {
      int sx = x * ${strideW} + dx * ${dilationW} - ${padW};
      if (sx < 0 || sx >= ${width}) continue;
      int offset = (sy * ${width} + sx) * ${channels};
      ${depthwise
        ? `sum += read0(offset + c / ${options.depth_multiplier}) * read1(${weight});`
        : `for (int channel = 0; channel < ${channels}; channel++) sum += read0(offset + channel) * read1(${weight});`}
    }
  }
  return ${activate('sum', options.activation)};`;
}

function resize(source, output, options) {
  const { width, height, channels } = imageCoordinates(source);
  const destination = imageCoordinates(output);
  const scale = (from, to) => options.align_corners && to > 1 ? (from - 1) / (to - 1) : from / to;
  const center = options.half_pixel_centers ? ' + 0.5' : '';
  const correction = options.half_pixel_centers ? ' - 0.5' : '';
  return `${destination.code}
  float px = clamp((float(x)${center}) * float(${scale(width, destination.width)})${correction}, 0.0, ${width - 1}.0);
  float py = clamp((float(y)${center}) * float(${scale(height, destination.height)})${correction}, 0.0, ${height - 1}.0);
  int x0 = int(px), y0 = int(py);
  int x1 = min(x0 + 1, ${width - 1}), y1 = min(y0 + 1, ${height - 1});
  float a = mix(read0((y0 * ${width} + x0) * ${channels} + c), read0((y0 * ${width} + x1) * ${channels} + c), fract(px));
  float b = mix(read0((y1 * ${width} + x0) * ${channels} + c), read0((y1 * ${width} + x1) * ${channels} + c), fract(px));
  return mix(a, b, fract(py));`;
}

function operationBody(name, shapes, output, options) {
  const [source, second] = shapes;
  switch (name) {
    case 'CONV_2D':
    case 'DEPTHWISE_CONV_2D':
      return convolution(source, second, output, options, name === 'DEPTHWISE_CONV_2D');
    case 'RESIZE_BILINEAR':
      return resize(source, output, options);
    case 'PAD': {
      const { width, height, channels } = imageCoordinates(source);
      const [batchBefore,batchAfter,top,,left,,channelBefore,channelAfter] = options.paddings;
      if (batchBefore || batchAfter) throw new Error('Unsupported batch padding');
      if (channelBefore || channelAfter) {
        return `${imageCoordinates(output).code}
      int px = x - ${left}, py = y - ${top}, pc = c - ${channelBefore};
      if (px < 0 || py < 0 || pc < 0 || px >= ${width} || py >= ${height} || pc >= ${channels}) return 0.0;
      return read0((py * ${width} + px) * ${channels} + pc);`;
      }
      return `${imageCoordinates(output).code}
      int px = x - ${left}, py = y - ${top};
      if (px < 0 || py < 0 || px >= ${width} || py >= ${height}) return 0.0;
      return read0((py * ${width} + px) * ${channels} + c);`;
    }
    case 'MAX_POOL_2D': {
      const { width, height, channels } = imageCoordinates(source);
      const [filterH,filterW] = options.filter;
      const [strideH,strideW] = options.stride;
      const [padH,padW] = filterOrigin(source, output, options, options.filter, [1,1]);
      return `${imageCoordinates(output).code}
      float result = -3.402823e38;
      for (int dy = 0; dy < ${filterH}; dy++) {
        int sy = y * ${strideH} + dy - ${padH};
        if (sy < 0 || sy >= ${height}) continue;
        for (int dx = 0; dx < ${filterW}; dx++) {
          int sx = x * ${strideW} + dx - ${padW};
          if (sx >= 0 && sx < ${width}) result = max(result, read0((sy * ${width} + sx) * ${channels} + c));
        }
      }
      return ${activate('result', options.activation)};`;
    }
    case 'DEPTH_TO_SPACE': {
      const block = options.block_size;
      const { width, channels } = imageCoordinates(source);
      const destination = imageCoordinates(output);
      return `${destination.code}
      return read0(((y / ${block}) * ${width} + x / ${block}) * ${channels}
        + ((y % ${block}) * ${block} + x % ${block}) * ${destination.channels} + c);`;
    }
    case 'CONCATENATION': {
      const inner = elements(output.slice(options.axis + 1));
      const stride = inner * output[options.axis];
      let offset = 0;
      const clauses = shapes.map((shape, index) => {
        const length = shape[options.axis] * inner;
        const expression = activate(`read${index}((i / ${stride}) * ${length} + coordinate - ${offset})`, options.activation);
        offset += length;
        return `if (coordinate < ${offset}) return ${expression};`;
      });
      return `int coordinate = i % ${stride}; ${clauses.join('\n')} return 0.0;`;
    }
    case 'ADD':
      if (source.join() !== second.join()) throw new Error('Unsupported ADD broadcast');
      return `return ${activate('read0(i) + read1(i)', options.activation)};`;
    case 'LOGISTIC':
      return 'return 1.0 / (1.0 + exp(-read0(i)));';
    case 'RESHAPE':
      if (elements(source) !== elements(output)) throw new Error('Invalid reshape');
      return 'return read0(i);';
    default:
      throw new Error(`Unsupported graph operation ${name}`);
  }
}

export function createGraphShader(graph, step) {
  const { tensors } = graph;
  const { placements, textures } = graph.texture_schedule.constant_atlas;
  const output = tensors[step.outputs[0]].shape;
  if (step.outputs.length !== 1) throw new Error('Expected a single operation output');
  const sources = step.inputs.map(index => tensors[index].shape);
  const name = step.name.split('@')[0];
  const inputs = ['PAD', 'RESIZE_BILINEAR', 'RESHAPE'].includes(name) ? step.inputs.slice(0, 1) : step.inputs;
  const readers = inputs.map((id, index) => {
    const placement = placements[id];
    const { width } = placement ? textures[placement.atlas] : textureShape(tensors[id].shape);
    return `uniform highp sampler2D cvval_input${index};
float read${index}(int i) {
  int position = i + ${placement?.offset_values ?? 0};
  int texel = position / 4;
  return texelFetch(cvval_input${index}, ivec2(texel % ${width}, texel / ${width}), 0)[position % 4];
}`;
  });
  const { width } = textureShape(output);
  return { inputs, source: `#version 300 es
precision highp float;
precision highp int;
out vec4 result;
${readers.join('\n')}
float run(int i) {
  if (i >= ${elements(output)}) return 0.0;
  ${operationBody(name, sources, output, step.options)}
}
void main() {
  int i = (int(gl_FragCoord.y) * ${width} + int(gl_FragCoord.x)) * 4;
  result = vec4(run(i), run(i+1), run(i+2), run(i+3));
}` };
}
