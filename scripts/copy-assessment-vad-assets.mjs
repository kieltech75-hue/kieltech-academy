import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const vadDist = dirname(require.resolve('@ricky0123/vad-web'));
const onnxDist = dirname(require.resolve('onnxruntime-web/wasm'));
const assetDirectory = resolve('public', 'assessment-vad');

mkdirSync(assetDirectory, { recursive: true });

for (const file of ['silero_vad_v5.onnx', 'vad.worklet.bundle.min.js']) {
  copyFileSync(join(vadDist, file), join(assetDirectory, file));
}

for (const file of [
  'ort-wasm-simd-threaded.asyncify.mjs',
  'ort-wasm-simd-threaded.asyncify.wasm',
]) {
  copyFileSync(join(onnxDist, file), join(assetDirectory, file));
}
