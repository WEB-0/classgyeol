// Synthesize generated replies on the device. Only public weights and voice styles are fetched.
import * as ort from './runtime/ort.wasm.min.mjs';
import { TextToSpeech, loadCfgs, loadTextProcessor, loadVoiceStyle } from './runtime/supertonic.mjs';

ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = new URL('./runtime/', import.meta.url).href;
const profiles = {
  hamster:['F1',1.02], elephant:['M1',0.98], rabbit:['F2',1.04], dog:['M2',1.04],
  cat:['F3',1], penguin:['M3',1], fox:['F4',1.03], panda:['M4',1], bear:['M5',0.98], chick:['F5',1.04]
};
let engine, style, pace;
async function prepare(character) {
  const [preset, speed] = profiles[character];
  pace = speed;
  const base = new URL('./', import.meta.url).href;
  const [cfg, processor, manifest, selected] = await Promise.all([
    loadCfgs(base.slice(0,-1)), loadTextProcessor(base.slice(0,-1)), fetch('models.json').then(r=>r.json()),
    loadVoiceStyle([base+'styles/'+preset+'.json'])
  ]);
  style = selected;
  const sessions = [];
  for (const key of ['duration_predictor','text_encoder','vector_estimator','vocoder']) {
    const chunks = await Promise.all(manifest[key].map(async file => {
      const response = await fetch(file,{cache:'force-cache'});
      if (!response.ok) throw Error('voice asset unavailable');
      return response.arrayBuffer();
    }));
    const bytes = await new Blob(chunks).arrayBuffer();
    sessions.push(await ort.InferenceSession.create(bytes, {executionProviders:['wasm']}));
  }
  engine = new TextToSpeech(cfg, processor, ...sessions);
}
self.onmessage = async ({data}) => {
  try {
    if (data.type === 'prepare') {
      await prepare(data.character);
      self.postMessage({type:'ready'});
    } else if (data.type === 'speak' && engine) {
      const {wav,duration} = await engine.call(data.text,'ko',style,5,pace);
      const pcm = Float32Array.from(wav.slice(0,Math.ceil(engine.sampleRate*duration[0])));
      self.postMessage({type:'audio',serial:data.serial,pcm,rate:engine.sampleRate},[pcm.buffer]);
    }
  } catch { self.postMessage({type:'error'}); }
};
