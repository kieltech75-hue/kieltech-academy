import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { Transform } from 'node:stream';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { resolve } from 'node:path';
import { InferenceSession, Tensor } from 'onnxruntime-node';

const MODEL_REVISION = 'e02e1da805ae49635fe1aa7913c3f1e7f5f5fde6';
const MODEL_URL = `https://huggingface.co/christopherthompson81/voxlingua107-lid-onnx/resolve/${MODEL_REVISION}/voxlingua107.onnx`;
const LABELS_URL = `https://huggingface.co/christopherthompson81/voxlingua107-lid-onnx/resolve/${MODEL_REVISION}/lang_map.json`;
const MODEL_SHA256 = 'e2c3c3da39b99e3f9196d15fceef6a65f702320038bbc08813a4f21280255ce8';
const LABELS_SHA256 = 'd593825e7e8ce82c8b50c0810a371a3e69cd0293b52751ddf515f6ee2c592182';
const LANGUAGE_SAMPLE_RATE = 16_000;
const MIN_SAMPLE_SECONDS = 5;
const MAX_SAMPLE_SECONDS = 15;
const MIN_CONFIDENCE = 0.65;
const MIN_CONFIDENCE_MARGIN = 0.15;

interface LanguageLabel {
  iso: string;
  name: string;
}

interface ModelAssets {
  session: InferenceSession;
  labels: LanguageLabel[];
}

export interface SpokenLanguageEstimate {
  languageCode: string;
  confidence: number;
}

let modelAssetsPromise: Promise<ModelAssets> | null = null;

function sha256(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

async function downloadFile(url: string, destination: string, expectedSha256: string): Promise<void> {
  const temporaryPath = `${destination}.${process.pid}.download`;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(10 * 60 * 1000) });
    if (!response.ok || !response.body) {
      throw new Error(`The language model source returned HTTP ${response.status}.`);
    }

    const checksum = createHash('sha256');
    const body = response.body;
    const downloadStream = Readable.from((async function* () {
      const reader = body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) return;
          yield value;
        }
      } finally {
        reader.releaseLock();
      }
    })());
    const checksumTransform = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        checksum.update(chunk);
        callback(null, chunk);
      },
    });
    await pipeline(
      downloadStream,
      checksumTransform,
      createWriteStream(temporaryPath, { flags: 'wx' }),
    );
    if (checksum.digest('hex') !== expectedSha256) {
      throw new Error('The downloaded language model asset did not match its verified checksum.');
    }
    await rename(temporaryPath, destination);
  } catch (error) {
    await rm(temporaryPath, { force: true });
    throw error;
  }
}

async function getFileSha256(path: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

async function ensureModelAssets(): Promise<ModelAssets> {
  const modelDirectory = resolve(process.env.ASSESSMENT_LANGUAGE_MODEL_DIR || '.server-models');
  const modelPath = resolve(modelDirectory, 'voxlingua107.onnx');
  const labelsPath = resolve(modelDirectory, 'lang_map.json');
  await mkdir(modelDirectory, { recursive: true });
  const [modelExists, labelsExist] = await Promise.all([
    stat(modelPath).then(() => true, () => false),
    stat(labelsPath).then(() => true, () => false),
  ]);
  if (!modelExists) await downloadFile(MODEL_URL, modelPath, MODEL_SHA256);
  if (!labelsExist) await downloadFile(LABELS_URL, labelsPath, LABELS_SHA256);

  const labelsBuffer = await readFile(labelsPath);
  if (sha256(labelsBuffer) !== LABELS_SHA256) {
    await rm(labelsPath, { force: true });
    throw new Error('The cached spoken-language labels failed checksum validation.');
  }
  const labelsRecord = JSON.parse(labelsBuffer.toString('utf8')) as Record<string, LanguageLabel>;
  if (Object.keys(labelsRecord).length !== 107
    || Object.values(labelsRecord).some((label) => (
      typeof label?.iso !== 'string' || typeof label.name !== 'string'
    ))) {
    throw new Error('The spoken-language model label file has an unsupported format.');
  }

  if (await getFileSha256(modelPath) !== MODEL_SHA256) {
    await rm(modelPath, { force: true });
    throw new Error('The cached spoken-language model failed checksum validation.');
  }

  const session = await InferenceSession.create(modelPath, { executionProviders: ['cpu'] });
  if (!session.inputNames.includes('audio') || !session.outputNames.includes('logits')) {
    await session.release();
    throw new Error('The spoken-language model has an unsupported inference format.');
  }
  return {
    session,
    labels: Object.keys(labelsRecord)
      .sort((first, second) => Number(first) - Number(second))
      .map((index) => labelsRecord[index]),
  };
}

function getModelAssets(): Promise<ModelAssets> {
  if (!modelAssetsPromise) {
    const pending = ensureModelAssets().catch((error: unknown) => {
      if (modelAssetsPromise === pending) modelAssetsPromise = null;
      throw error;
    });
    modelAssetsPromise = pending;
  }
  return modelAssetsPromise;
}

export async function identifySpokenLanguage(audioBytes: Buffer): Promise<SpokenLanguageEstimate | null> {
  const sampleBytes = Float32Array.BYTES_PER_ELEMENT;
  const minimumBytes = LANGUAGE_SAMPLE_RATE * MIN_SAMPLE_SECONDS * sampleBytes;
  const maximumBytes = LANGUAGE_SAMPLE_RATE * MAX_SAMPLE_SECONDS * sampleBytes;
  if (audioBytes.length < minimumBytes
    || audioBytes.length > maximumBytes
    || audioBytes.length % sampleBytes !== 0) {
    throw new Error('LANGUAGE_AUDIO_INVALID');
  }

  const audio = new Float32Array(audioBytes.length / sampleBytes);
  for (let index = 0; index < audio.length; index += 1) {
    const value = audioBytes.readFloatLE(index * sampleBytes);
    if (!Number.isFinite(value) || value < -1 || value > 1) {
      throw new Error('LANGUAGE_AUDIO_INVALID');
    }
    audio[index] = value;
  }

  try {
    const { session, labels } = await getModelAssets();
    const input = new Tensor('float32', audio, [1, audio.length]);
    try {
      const output = await session.run({ audio: input });
      try {
        const logits = output.logits;
        if (!logits || logits.data.length !== labels.length) {
          throw new Error('The spoken-language model returned an invalid prediction.');
        }

        const scores = Array.from(logits.data, Number);
        const maximum = Math.max(...scores);
        const probabilities = scores.map((score) => Math.exp(score - maximum));
        const total = probabilities.reduce((sum, probability) => sum + probability, 0);
        if (!Number.isFinite(total) || total <= 0) {
          throw new Error('The spoken-language model returned invalid confidence scores.');
        }
        const ranked = probabilities
          .map((probability, index) => ({ index, probability: probability / total }))
          .sort((first, second) => second.probability - first.probability);
        const best = ranked[0];
        const next = ranked[1];
        const language = labels[best.index];
        if (!language
          || !/^[a-z]{2,3}$/.test(language.iso)
          || best.probability < MIN_CONFIDENCE
          || best.probability - next.probability < MIN_CONFIDENCE_MARGIN) {
          return null;
        }
        return { languageCode: language.iso, confidence: best.probability };
      } finally {
        Object.values(output).forEach((value) => value.dispose());
      }
    } finally {
      input.dispose();
    }
  } finally {
    audio.fill(0);
    audioBytes.fill(0);
  }
}
