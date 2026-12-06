import { configureWasm, initWhisper, loadWasmModule } from './runtime/index.js';

configureWasm({ worker: false, threads: false });
let recognizer;

async function prepare() {
  const runtime = await loadWasmModule();
  const modelPath = '/classgyeol-base.bin';
  const model = new Uint8Array(59707625);
  let offset = 0;
  for (let index = 1; index <= 3; index++) {
    const url = new URL(`./whisper-base-q5-422f1ae4.${index}.bin`, import.meta.url);
    const response = await fetch(url, { cache: 'force-cache' });
    if (!response.ok) throw Error('model');
    const bytes = new Uint8Array(await response.arrayBuffer());
    model.set(bytes, offset);
    offset += bytes.length;
    self.postMessage({ type: 'progress', percent: Math.floor(offset / model.length * 100) });
  }
  if (offset !== model.length) throw Error('model');
  runtime.FS.writeFile(modelPath, model, { canOwn: true });
  try {
    recognizer = await initWhisper({ filePath: modelPath, worker: false, useGpu: !!self.navigator.gpu, useFlashAttn: !!self.navigator.gpu });
  } finally {
    runtime.FS.unlink(modelPath);
  }
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'prepare') {
      await prepare();
      self.postMessage({ type: 'ready' });
    } else if (data.type === 'transcribe') {
      const result = await recognizer.transcribeData(data.samples, {
        language: 'ko', translate: false, temperature: 0, temperatureInc: 0, bestOf: 1, maxThreads: 1
      }).promise;
      self.postMessage({ type: 'result', text: result.result.trim() });
    }
  } catch {
    self.postMessage({ type: 'error' });
  }
};
