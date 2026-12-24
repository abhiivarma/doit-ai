import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const wasmDir = path.join(root, 'public', 'wasm');
fs.mkdirSync(wasmDir, { recursive: true });

// Copy pdf.js worker locally so offline PDF extraction works cleanly
const pdfWorkerSrc = path.join(root, 'node_modules', 'pdfjs-dist', 'build', 'pdf.worker.min.mjs');
const pdfWorkerDest = path.join(wasmDir, 'pdf.worker.min.mjs');
if (fs.existsSync(pdfWorkerSrc)) {
  fs.copyFileSync(pdfWorkerSrc, pdfWorkerDest);
  console.log('Copied pdf.worker.min.mjs to public/wasm/');
}

// Copy MediaPipe WASM files locally so webcam inference works without external CDN dependency once copied
const mpWasmDir = path.join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
if (fs.existsSync(mpWasmDir)) {
  for (const file of fs.readdirSync(mpWasmDir)) {
    fs.copyFileSync(path.join(mpWasmDir, file), path.join(wasmDir, file));
  }
  console.log('Copied MediaPipe WASM runtime files to public/wasm/');
}
