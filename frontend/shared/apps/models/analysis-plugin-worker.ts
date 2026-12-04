type PluginRequest = { result: unknown; fps: number; pluginRoot: string };

const ids = ['pose-angle', 'pose-angle-velocity', 'pose-joint-velocity', 'pose-joint-height', 'pose-grf', 'ball-speed-angle', 'bat-bbox-series'];
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function hex(bytes: Uint8Array) {
    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

async function verifiedFile(root: string, file: { path: string; size: number; sha256: string }) {
    const response = await fetch(new URL(`${file.path}?bundle=1`, root));
    if (!response.ok) throw new Error(`Cannot load plugin asset ${file.path}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length !== file.size || hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))) !== file.sha256) {
        throw new Error(`Plugin asset integrity check failed: ${file.path}`);
    }
    return bytes;
}

function call(instance: WebAssembly.Instance, name: string, ...args: number[]) {
    const fn = instance.exports[name];
    if (typeof fn !== 'function') throw new Error(`Plugin export missing: ${name}`);
    return fn(...args) as number | bigint;
}

async function runPlugin(id: string, result: Record<string, unknown>, fps: number, pluginRoot: string) {
    const root = new URL(`${id}/`, pluginRoot).href;
    const manifestResponse = await fetch(new URL('plugin.json', root));
    if (!manifestResponse.ok) throw new Error(`Plugin manifest unavailable: ${id}`);
    const manifest = await manifestResponse.json();
    const actual = Object.fromEntries(Object.entries(result.targets as Record<string, { id: string }>).map(([target, schema]) => [target, schema.id]));
    if (Object.entries(manifest.input.targets as Record<string, string[]>).some(([target, schemas]) => !schemas.includes(actual[target]))) return undefined;
    const moduleBytes = await verifiedFile(root, manifest.files.find((file: { path: string }) => file.path === manifest.module));
    const { instance } = await WebAssembly.instantiate(moduleBytes, {});
    const memory = instance.exports.memory as WebAssembly.Memory;
    const allocate = (bytes: Uint8Array) => {
        const pointer = Number(call(instance, 'cvval_plugin_alloc', bytes.length));
        if (!pointer) throw new Error('Plugin allocation failed');
        new Uint8Array(memory.buffer, pointer, bytes.length).set(bytes);
        return pointer;
    };
    const init = encoder.encode(JSON.stringify({ abiVersion: 1, pluginId: id, options: { fps, userWeightKg: 70 } }));
    const initResult = call(instance, 'cvval_plugin_init', allocate(init), init.length);
    if (initResult !== 0) throw new Error(`Plugin initialization failed (${initResult})`);
    const input = encoder.encode(JSON.stringify(result));
    const packed = call(instance, 'cvval_plugin_run', allocate(input), input.length);
    if (packed === 0n) throw new Error('Plugin execution failed');
    const pointer = Number((packed as bigint) >> 32n);
    const length = Number((packed as bigint) & 0xffffffffn);
    return JSON.parse(decoder.decode(new Uint8Array(memory.buffer, pointer, length))) as Record<string, unknown>;
}

self.onmessage = async ({ data }: MessageEvent<PluginRequest>) => {
    try {
        const result = data.result as Record<string, unknown>;
        const analysisTools: Record<string, Record<string, unknown>> = {};
        for (const id of ids) {
            const output = await runPlugin(id, result, data.fps, data.pluginRoot);
            if (output) analysisTools[id] = output;
        }
        self.postMessage({ analysisTools });
    } catch (error) {
        self.postMessage({ error: error instanceof Error ? error.message : 'Wasm plugin execution failed' });
    }
};
