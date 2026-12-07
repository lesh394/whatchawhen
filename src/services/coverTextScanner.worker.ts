import * as ort from 'onnxruntime-web/wasm';
import {
  type CoverTargetText,
  type CoverTextMaskResult,
  type DbNetRunner,
  type RecNetRunner,
  decodePaddleRecCtc,
  detectCoverTextMaskCore,
  parsePaddleDictText,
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
  target?: CoverTargetText;
}

type WorkerRequest = WarmupRequest | ScanRequest;

interface DedicatedWorkerScope {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
}

interface LoadedOcrBundle {
  detSession: ort.InferenceSession | null;
  recSession: ort.InferenceSession | null;
  ctcDict: string[] | null;
}

const workerSelf = globalThis as unknown as DedicatedWorkerScope;

const CDN_MJS_URL =
  'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort-wasm-simd-threaded.mjs';
const CDN_WASM_URL =
  'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort-wasm-simd-threaded.wasm';
const CDN_DET_MODEL_URL =
  'https://cdn.jsdelivr.net/npm/@gutenye/ocr-models@1.4.2/assets/ch_PP-OCRv4_det_infer.onnx';
const CDN_REC_MODEL_URL =
  'https://cdn.jsdelivr.net/npm/@gutenye/ocr-models@1.4.2/assets/ch_PP-OCRv4_rec_infer.onnx';
const CDN_KEYS_URL =
  'https://cdn.jsdelivr.net/npm/@gutenye/ocr-models@1.4.2/assets/ppocr_keys_v1.txt';

let bundlePromise: Promise<LoadedOcrBundle> | null = null;
let cachedBundle: LoadedOcrBundle | null = null;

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

async function fetchTextWithFallback(
  primaryUrl: string,
  cdnFallbackUrl: string
): Promise<string> {
  for (const url of [primaryUrl, cdnFallbackUrl]) {
    try {
      const response = await fetch(url, { credentials: 'same-origin' });
      if (!response.ok) continue;
      const contentType = response.headers.get('content-type') || '';
      if (contentType.toLowerCase().includes('text/html')) continue;
      const text = await response.text();
      if (text.length > 10_000) {
        return text;
      }
    } catch {
      // Try next text URL
    }
  }
  throw new Error(`Unable to fetch OCR dictionary from ${primaryUrl} or CDN fallback.`);
}

async function ensureOrtSessions(baseUrl: string): Promise<LoadedOcrBundle> {
  if (cachedBundle?.detSession) return cachedBundle;
  if (!bundlePromise) {
    bundlePromise = (async () => {
      try {
        const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
        const primaryMjsUrl = `${normalizedBase}ocr/ort-wasm-simd-threaded.mjs`;
        const primaryWasmUrl = `${normalizedBase}ocr/ort-wasm-simd-threaded.wasm`;
        const primaryDetUrl = `${normalizedBase}ocr/ch_PP-OCRv4_det_infer.onnx`;
        const primaryRecUrl = `${normalizedBase}ocr/ch_PP-OCRv4_rec_infer.onnx`;
        const primaryKeysUrl = `${normalizedBase}ocr/ppocr_keys_v1.txt`;

        const [mjsUrl, wasmBuffer, detBuffer] = await Promise.all([
          resolveValidMjsUrl(primaryMjsUrl, CDN_MJS_URL),
          fetchBinaryWithFallback(primaryWasmUrl, CDN_WASM_URL),
          fetchBinaryWithFallback(primaryDetUrl, CDN_DET_MODEL_URL),
        ]);

        ort.env.wasm.numThreads = 1;
        ort.env.wasm.simd = true;
        ort.env.wasm.proxy = false;
        ort.env.wasm.wasmPaths = {
          mjs: mjsUrl,
          wasm: mjsUrl === CDN_MJS_URL ? CDN_WASM_URL : primaryWasmUrl,
        };
        ort.env.wasm.wasmBinary = wasmBuffer;

        const detSessionPromise = ort.InferenceSession.create(new Uint8Array(detBuffer), {
          executionProviders: ['wasm'],
          graphOptimizationLevel: 'all',
        });

        const recSetupPromise = (async (): Promise<{
          recSession: ort.InferenceSession | null;
          ctcDict: string[] | null;
        }> => {
          try {
            const [recBuffer, keysText] = await Promise.all([
              fetchBinaryWithFallback(primaryRecUrl, CDN_REC_MODEL_URL),
              fetchTextWithFallback(primaryKeysUrl, CDN_KEYS_URL),
            ]);
            const recSession = await ort.InferenceSession.create(new Uint8Array(recBuffer), {
              executionProviders: ['wasm'],
              graphOptimizationLevel: 'all',
            });
            return {
              recSession,
              ctcDict: parsePaddleDictText(keysText),
            };
          } catch {
            return { recSession: null, ctcDict: null };
          }
        })();

        const [detSession, recBundle] = await Promise.all([detSessionPromise, recSetupPromise]);
        const result: LoadedOcrBundle = {
          detSession,
          recSession: recBundle.recSession,
          ctcDict: recBundle.ctcDict,
        };
        cachedBundle = result;
        return result;
      } catch {
        bundlePromise = null;
        return { detSession: null, recSession: null, ctcDict: null };
      }
    })();
  }
  return bundlePromise;
}

const highQueue: WorkerRequest[] = [];
const lowQueue: WorkerRequest[] = [];
let isProcessing = false;

async function handleJob(job: WorkerRequest): Promise<void> {
  if (job.type === 'warmup') {
    const bundle = await ensureOrtSessions(job.baseUrl);
    workerSelf.postMessage({
      type: 'warmup-done',
      id: job.id,
      ok: Boolean(bundle.detSession),
    });
    return;
  }

  const bundle = await ensureOrtSessions(job.baseUrl);
  const rgba = new Uint8ClampedArray(job.rgbaBuffer);

  const detSession = bundle.detSession;
  const runDbNet: DbNetRunner | undefined = detSession
    ? async (bgrChwTensor, height, width) => {
        const inputName = detSession.inputNames[0];
        const outputName = detSession.outputNames[0];
        const tensor = new ort.Tensor('float32', bgrChwTensor, [1, 3, height, width]);
        const outputs = await detSession.run({ [inputName]: tensor });
        const outTensor = outputs[outputName];
        const data = outTensor?.data;
        if (data instanceof Float32Array) {
          return data;
        }
        return Float32Array.from(data as ArrayLike<number>);
      }
    : undefined;

  const recSession = bundle.recSession;
  const ctcDict = bundle.ctcDict;
  const runRecNet: RecNetRunner | undefined =
    recSession && ctcDict
      ? async (bgrChwTensor, height, width) => {
          const inputName = recSession.inputNames[0];
          const outputName = recSession.outputNames[0];
          const tensor = new ort.Tensor('float32', bgrChwTensor, [1, 3, height, width]);
          const outputs = await recSession.run({ [inputName]: tensor });
          const outTensor = outputs[outputName];
          const dims = outTensor?.dims || [];
          const steps = Number(dims[1] || 0);
          const classes = Number(dims[2] || 0);
          const rawData = outTensor?.data;
          const logits =
            rawData instanceof Float32Array ? rawData : Float32Array.from(rawData as ArrayLike<number>);
          return decodePaddleRecCtc(logits, steps, classes, ctcDict);
        }
      : undefined;

  let result: CoverTextMaskResult;
  try {
    result = await detectCoverTextMaskCore(
      rgba,
      job.width,
      job.height,
      runDbNet,
      runRecNet,
      job.target
    );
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
