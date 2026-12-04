import { FilesetResolver } from '@mediapipe/tasks-vision';
// The package's runtime exports point outside its installed wasm directory.
import simdLoader from '../../../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?url';
import simdBinary from '../../../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm?url';
import fallbackLoader from '../../../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.js?url';
import fallbackBinary from '../../../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.wasm?url';

export async function mediaPipeVisionFileset() {
    const simd = await FilesetResolver.isSimdSupported();
    return {
        wasmLoaderPath: new URL(simd ? simdLoader : fallbackLoader, document.baseURI).href,
        wasmBinaryPath: new URL(simd ? simdBinary : fallbackBinary, document.baseURI).href,
    };
}
