import * as ort from 'onnxruntime-web/wasm';
import {
  type CoverTextMaskResult,
  type DbNetRunner,
  detectCoverTextMaskCore,
} from './coverTextDetectorCore';

interface WarmupRequest {
  type: 'warmup';
  id: number;
  baseUrl: string;
}

interface ScanRequest {
  type: 'scan';
  id: number;
  baseUrl: string;
  priority: 'high' | 'low';
  width: number;
  height: number;
  rgbaBuffer: ArrayBuffer;
}

type WorkerRequest = WarmupRequest | ScanRequest;

interface DedicatedWorkerScope {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
}

const workerSelf = globalThis as unknown as DedicatedWorkerScope;

const CDN_MJS_URL =
  'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort-wasm-simd-threaded.mjs';
const CDN_WASM_URL =
  'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort-wasm-simd-threaded.wasm';
const CDN_MODEL_URL =
  'https://cdn.jsdelivr.net/npm/@gutenye/ocr-models@1.4.2/assets/ch_PP-OCRv4_det_infer.onnx';

let sessionPromise: Promise<ort.InferenceSession | null> | null = null;
let cachedSession: ort.InferenceSession | null = null;

async function resolveValidMjsUrl(
  primaryUrl: string,
  cdnFallbackUrl: string
): Promise<string> {
  try {
    const response = await fetch(primaryUrl, { credentials: 'same-origin' });
    if (response.ok) {
      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      if (!contentType.includes('text/html')) {
        const text = await response.text();
        if (text.includes('ortWasmThreaded')) {
          return primaryUrl;
        }
      }
    }
  } catch {
    // Fall back to CDN module URL
  }
  return cdnFallbackUrl;
}

async function fetchBinaryWithFallback(
  primaryUrl: string,
  cdnFallbackUrl: string
): Promise<ArrayBuffer> {
  for (const url of [primaryUrl, cdnFallbackUrl]) {
    try {
      const response = await fetch(url, { credentials: 'same-origin' });
      if (!response.ok) continue;
      const contentType = response.headers.get('content-type') || '';
      if (contentType.toLowerCase().includes('text/html')) continue;
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength > 500_000) {
        return buffer;
      }
    } catch {
      // Try next binary URL
    }
  }
  throw new Error(`Unable to fetch OCR asset from ${primaryUrl} or CDN fallback.`);
}

async function ensureOrtSession(baseUrl: string): Promise<ort.InferenceSession | null> {
  if (cachedSession) return cachedSession;
  if (!sessionPromise) {
    sessionPromise = (async () => {
      try {
        const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
        const primaryMjsUrl = `${normalizedBase}ocr/ort-wasm-simd-threaded.mjs`;
        const primaryWasmUrl = `${normalizedBase}ocr/ort-wasm-simd-threaded.wasm`;
        const primaryModelUrl = `${normalizedBase}ocr/ch_PP-OCRv4_det_infer.onnx`;

        const [mjsUrl, wasmBuffer, modelBuffer] = await Promise.all([
          resolveValidMjsUrl(primaryMjsUrl, CDN_MJS_URL),
          fetchBinaryWithFallback(primaryWasmUrl, CDN_WASM_URL),
          fetchBinaryWithFallback(primaryModelUrl, CDN_MODEL_URL),
        ]);

        ort.env.wasm.numThreads = 1;
        ort.env.wasm.simd = true;
        ort.env.wasm.proxy = false;
        ort.env.wasm.wasmPaths = {
          mjs: mjsUrl,
          wasm: mjsUrl === CDN_MJS_URL ? CDN_WASM_URL : primaryWasmUrl,
        };
        ort.env.wasm.wasmBinary = wasmBuffer;

        const session = await ort.InferenceSession.create(new Uint8Array(modelBuffer), {
          executionProviders: ['wasm'],
          graphOptimizationLevel: 'all',
        });
        cachedSession = session;
        return session;
      } catch {
        sessionPromise = null;
        return null;
      }
    })();
  }
  return sessionPromise;
}

const highQueue: WorkerRequest[] = [];
const lowQueue: WorkerRequest[] = [];
let isProcessing = false;

async function handleJob(job: WorkerRequest): Promise<void> {
  if (job.type === 'warmup') {
    const session = await ensureOrtSession(job.baseUrl);
    workerSelf.postMessage({
      type: 'warmup-done',
      id: job.id,
      ok: Boolean(session),
    });
    return;
  }

  const session = await ensureOrtSession(job.baseUrl);
  const rgba = new Uint8ClampedArray(job.rgbaBuffer);

  const runDbNet: DbNetRunner | undefined = session
    ? async (bgrChwTensor, height, width) => {
        const inputName = session.inputNames[0];
        const outputName = session.outputNames[0];
        const tensor = new ort.Tensor('float32', bgrChwTensor, [1, 3, height, width]);
        const outputs = await session.run({ [inputName]: tensor });
        const outTensor = outputs[outputName];
        const data = outTensor?.data;
        if (data instanceof Float32Array) {
          return data;
        }
        return Float32Array.from(data as ArrayLike<number>);
      }
    : undefined;

  let result: CoverTextMaskResult;
  try {
    result = await detectCoverTextMaskCore(rgba, job.width, job.height, runDbNet);
  } catch {
    result = await detectCoverTextMaskCore(rgba, job.width, job.height, undefined);
  }

  const transfers: Transferable[] = [];
  if (result.mask) {
    transfers.push(result.mask.buffer);
  }

  workerSelf.postMessage(
    {
      type: 'scan-done',
      id: job.id,
      result,
    },
    transfers
  );
}

async function drainQueues(): Promise<void> {
  if (isProcessing) return;
  isProcessing = true;
  try {
    while (highQueue.length > 0 || lowQueue.length > 0) {
      const nextJob = highQueue.length > 0 ? highQueue.shift()! : lowQueue.shift()!;
      try {
        await handleJob(nextJob);
      } catch (err) {
        workerSelf.postMessage({
          type: 'error',
          id: nextJob.id,
          error: err instanceof Error ? err.message : 'Worker job failed',
        });
      }
    }
  } finally {
    isProcessing = false;
  }
}

workerSelf.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  if (!req) return;
  if (req.type === 'scan' && req.priority === 'high') {
    highQueue.push(req);
  } else {
    lowQueue.push(req);
  }
  void drainQueues();
};
