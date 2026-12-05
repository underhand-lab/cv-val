import * as ort from 'onnxruntime-web/wasm';
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import loader from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url';
import { tensor, type Tensor4D } from '@tensorflow/tfjs';
import type { BallGraph } from '@backend/cv-val/detectors/yolo-ball';

export async function loadOnnxBallGraph(url: string): Promise<BallGraph> {
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmPaths = { wasm: new URL(wasm, document.baseURI), mjs: new URL(loader, document.baseURI) };
    const session = await ort.InferenceSession.create(url, { executionProviders: ['wasm'] });
    const [input] = session.inputNames;
    const [output] = session.outputNames;
    if (session.inputNames.length !== 1 || session.outputNames.length !== 1) {
        await session.release();
        throw new Error('ONNX ball model must have one input and one output');
    }

    return {
        async execute(image: Tensor4D) {
            const values = await image.data() as Float32Array;
            const inputTensor = new ort.Tensor('float32', values, image.shape);
            try {
                const result = (await session.run({ [input]: inputTensor }))[output];
                try {
                    if (result.type !== 'float32' || result.dims.length !== 3 ||
                        result.dims[0] !== 1 || result.dims[1] !== 84 || result.dims[2] !== 8400) {
                        throw new Error('Expected ONNX ball output shape [1, 84, 8400]');
                    }
                    return tensor(result.data as Float32Array, [...result.dims]);
                } finally {
                    result.dispose();
                }
            } finally {
                inputTensor.dispose();
            }
        },
        dispose: () => session.release(),
    };
}
