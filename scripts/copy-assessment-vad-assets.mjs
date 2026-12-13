import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const vadDist = dirname(require.resolve('@ricky0123/vad-web'));
const onnxDist = dirname(require.resolve('onnxruntime-web/wasm'));
const visionDist = dirname(require.resolve('@mediapipe/tasks-vision/vision_wasm_internal.js'));
const assetDirectory = resolve('public', 'assessment-vad');
const visionAssetDirectory = resolve('public', 'mediapipe', 'wasm');

mkdirSync(assetDirectory, { recursive: true });
mkdirSync(visionAssetDirectory, { recursive: true });

for (const file of ['silero_vad_v5.onnx', 'vad.worklet.bundle.min.js']) {
  copyFileSync(join(vadDist, file), join(assetDirectory, file));
}

for (const file of [
  'ort-wasm-simd-threaded.asyncify.mjs',
  'ort-wasm-simd-threaded.asyncify.wasm',
]) {
  copyFileSync(join(onnxDist, file), join(assetDirectory, file));
}

for (const file of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) {
  copyFileSync(join(visionDist, file), join(visionAssetDirectory, file));
}
