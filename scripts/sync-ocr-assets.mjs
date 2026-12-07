import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const destDir = path.join(rootDir, 'public', 'ocr');

const MAX_BYTES = 24 * 1024 * 1024; // Cloudflare Pages enforces a 25 MiB per-file limit

const ASSETS = [
  {
    src: path.join(rootDir, 'node_modules', 'onnxruntime-web', 'dist', 'ort-wasm-simd-threaded.mjs'),
    dest: path.join(destDir, 'ort-wasm-simd-threaded.mjs'),
    label: 'onnxruntime-web Emscripten loader module',
    minBytes: 10_000,
    maxBytes: MAX_BYTES,
  },
  {
    src: path.join(rootDir, 'node_modules', 'onnxruntime-web', 'dist', 'ort-wasm-simd-threaded.wasm'),
    dest: path.join(destDir, 'ort-wasm-simd-threaded.wasm'),
    label: 'onnxruntime-web SIMD WASM',
    minBytes: 1_000_000,
    maxBytes: MAX_BYTES,
  },
  {
    src: path.join(rootDir, 'node_modules', '@gutenye', 'ocr-models', 'assets', 'ch_PP-OCRv4_det_infer.onnx'),
    dest: path.join(destDir, 'ch_PP-OCRv4_det_infer.onnx'),
    label: 'PP-OCRv4 DBNet text detector ONNX',
    minBytes: 1_000_000,
    maxBytes: MAX_BYTES,
  },
  {
    src: path.join(rootDir, 'node_modules', '@gutenye', 'ocr-models', 'assets', 'ch_PP-OCRv4_rec_infer.onnx'),
    dest: path.join(destDir, 'ch_PP-OCRv4_rec_infer.onnx'),
    label: 'PP-OCRv4 SVTR text recognizer ONNX',
    minBytes: 1_000_000,
    maxBytes: MAX_BYTES,
  },
  {
    src: path.join(rootDir, 'node_modules', '@gutenye', 'ocr-models', 'assets', 'ppocr_keys_v1.txt'),
    dest: path.join(destDir, 'ppocr_keys_v1.txt'),
    label: 'PP-OCRv4 CTC character dictionary',
    minBytes: 10_000,
    maxBytes: MAX_BYTES,
  },
];

fs.mkdirSync(destDir, { recursive: true });

for (const asset of ASSETS) {
  if (!fs.existsSync(asset.src)) {
    throw new Error(`Missing required OCR source asset (${asset.label}): ${asset.src}`);
  }
  const srcStat = fs.statSync(asset.src);
  if (srcStat.size <= asset.minBytes || srcStat.size >= asset.maxBytes) {
    throw new Error(
      `Invalid size for ${asset.label} (${srcStat.size} bytes): must be between ${asset.minBytes} and ${asset.maxBytes} bytes.`
    );
  }

  let needsCopy = true;
  if (fs.existsSync(asset.dest)) {
    const destStat = fs.statSync(asset.dest);
    if (destStat.size === srcStat.size) {
      needsCopy = false;
    }
  }

  if (needsCopy) {
    fs.copyFileSync(asset.src, asset.dest);
  }

  const finalStat = fs.statSync(asset.dest);
  if (
    !fs.existsSync(asset.dest) ||
    finalStat.size <= asset.minBytes ||
    finalStat.size >= asset.maxBytes
  ) {
    throw new Error(
      `Destination OCR asset validation failed (${asset.dest}): ${finalStat.size} bytes.`
    );
  }
}

console.log('OCR static assets synced cleanly to public/ocr/.');
