/* One microphone session per conversation. Each turn listens, transcribes, then speaks. */
(() => {
  const assets = new URL('./assets/speech/', document.currentScript.src);
  const AudioEngine = window.AudioContext || window.webkitAudioContext;
  const listenPause = 1450;
  const voices = new URL('../voices/', assets);
  // The demo adapter blocks API access. Keep a loader scoped to bundled, authored voice clips.
  const fetchAsset = window.fetch.bind(window);
  function clipUrl(character, text) {
    const data = window.ClassGyeolData;
    const topic = data.topics.find(t => t.id === character);
    if (!topic) return null;
    const entry = Object.entries(data.voiceLines(topic)).find(([,line]) => line === text);
    return entry ? new URL(character + '/' + entry[0] + '.mp3?v=dialog2', voices) : null;
  }

  function to16k(blocks, rate) {
    const input = new Float32Array(blocks.reduce((sum, block) => sum + block.length, 0));
    let offset = 0;
    for (const block of blocks) { input.set(block, offset); offset += block.length; }
    if (rate === 16000) return input;
    const ratio = rate / 16000;
    const pcm = new Float32Array(Math.floor(input.length / ratio));
    for (let i = 0; i < pcm.length; i++) {
      const from = Math.floor(i * ratio), to = Math.max(from + 1, Math.floor((i + 1) * ratio));
      let sum = 0;
      for (let j = from; j < to; j++) sum += input[j];
      pcm[i] = sum / (to - from);
    }
    return pcm;
  }

  function wav(pcm) {
    const bytes = new ArrayBuffer(44 + pcm.length * 2), view = new DataView(bytes);
    const label = (at, text) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
    label(0, 'RIFF'); view.setUint32(4, bytes.byteLength - 8, true); label(8, 'WAVE');
    label(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, 16000, true); view.setUint32(28, 32000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
    label(36, 'data'); view.setUint32(40, pcm.length * 2, true);
    pcm.forEach((value, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, value)) * 32767, true));
    return new Blob([bytes], { type: 'audio/wav' });
  }

  function create({ ai, onChange, onTurn }) {
    let session = null, previewAudio = null, previewRequest = null, phase = 'off', message = '';
    const tickets=new Map(), greetings=new Map(), actors=new Map();
    let previewController, previewUrl;
    function remember(text,ticket) { if(ticket)tickets.set(text,ticket); }
    async function typecastAudio(character,text,signal) {
      const greeting=window.ClassGyeolData.topics.find(t=>t.id===character)?.question===text;
      if(greeting && greetings.has(character))return greetings.get(character);
      const r=await ai.speech({character,text,ticket:tickets.get(text)},signal);
      const blob=await r.blob();
      if(signal.aborted)throw Error('cancelled');
      actors.set(character,decodeURIComponent(r.headers.get('X-Typecast-Actor')||''));
      if(greeting)greetings.set(character,blob);
      onChange();
      return blob;
    }
    function update(next, text = '') { phase = next; message = text; onChange(); }
    function availability() {
      if (assets.protocol === 'file:') return '음성 대화는 클래스결 웹 주소에서 사용할 수 있어.';
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !AudioEngine || !window.AudioWorkletNode)
        return '마이크를 지원하는 브라우저에서 클래스결 웹 주소를 열어 줘.';
      return '';
    }
    function stopPreview() {
      previewController?.abort();previewController=null;
      if(previewUrl){URL.revokeObjectURL(previewUrl);previewUrl=null;}
      if (previewRequest) {
        previewRequest = null;
        ai.stopSpeaking();
      }
      if (!previewAudio) return;
      previewAudio.onended = previewAudio.onerror = null;
      previewAudio.pause();
      previewAudio = null;
    }
    async function preview(character, text, done, failed) {
      stopPreview();
      if(ai.state.typecast && (tickets.has(text)||window.ClassGyeolData.topics.find(t=>t.id===character)?.question===text)){
        const ctrl=new AbortController();previewController=ctrl;
        const finish=callback=>{if(previewController===ctrl){stopPreview();callback?.();}};
        try{
          const blob=await typecastAudio(character,text,ctrl.signal);
          if(ctrl.signal.aborted)return;
          previewUrl=URL.createObjectURL(blob);
          const player=new Audio(previewUrl);previewAudio=player;
          player.onended=()=>finish(done);player.onerror=()=>finish(failed);
          await player.play();
        }catch(error){finish(()=>failed?.(error.message));}
        return;
      }
      if (ai.state.voice) {
        const request = {};
        previewRequest = request;
        const release = callback => {
          if (previewRequest !== request) return;
          previewRequest = null;
          callback?.();
        };
        try { await ai.speak(character, text, { onend: () => release(done), onerror: () => release(failed) }); }
        catch { release(failed); }
        return;
      }
      const url = clipUrl(character, text);
      if (!url) { failed?.(); return; }
      const player = new Audio(url.href);
      previewAudio = player;
      const release = callback => {
        if (previewAudio !== player) return;
        stopPreview();
        callback?.();
      };
      player.onended = () => release(done);
      player.onerror = () => release(failed);
      try { await player.play(); } catch { release(failed); }
    }
    function stopClip(s) {
      if (!s.clip) return;
      s.clip.onended = null;
      s.clip.stop();
      s.clip.disconnect();
      s.clip = null;
    }
    function mute(s, muted) { s.stream?.getAudioTracks().forEach(track => { track.enabled = !muted; }); }
    function stop(reason = '') {
      const s = session;
      session = null;
      if (s) {
        clearTimeout(s.timer);
        clearTimeout(s.playTimer);
        s.controller.abort();
        stopClip(s);
        s.worker?.terminate();
        s.speaker?.terminate();
        if (s.mic) { s.mic.port.onmessage = null; s.mic.disconnect(); }
        s.source?.disconnect();
        s.stream?.getTracks().forEach(track => { track.onended = null; track.stop(); });
        if (s.audio?.state !== 'closed') s.audio?.close().catch(() => {});
        ai.stopSpeaking();
        s.blocks = [];
      }
      update('off', reason);
    }
    function timer(s, ms, fn) {
      clearTimeout(s.timer);
      s.timer = setTimeout(() => { if (session === s) fn(); }, ms);
    }
    function listen(s) {
      if (session !== s) return;
      if (s.terminal) { stop(); return; }
      clearTimeout(s.playTimer);
      s.blocks = []; s.loud = 0; s.silent = 0; s.duration = 0; s.heard = false; s.noise = .0015;
      update('listening', '네 차례야. 편하게 말해 줘.');
      mute(s, false);
      timer(s, 18000, () => stop('목소리가 들리지 않아 잠시 쉬고 있어. 준비되면 음성 대화를 다시 켜 줘.'));
    }
    function afterSpeech(s, serial) {
      if (session !== s || serial !== s.play || phase !== 'speaking') return;
      clearTimeout(s.playTimer);
      timer(s, 260, () => listen(s));
    }
    function playBuffer(s, serial, buffer) {
      if(session!==s || serial!==s.play)return;
      const source=s.audio.createBufferSource();
      source.buffer=buffer;
      source.connect(s.audio.destination);
      source.onended=()=>{source.disconnect();s.clip=null;afterSpeech(s,serial);};
      s.clip=source;
      source.start();
    }
    function prepareSpeaker(s) {
      return new Promise((resolve,reject)=>{
        const speaker=new Worker(new URL('../synthesis/speaker.js',assets),{type:'module'});
        s.speaker=speaker;
        const fail=()=>{
          reject(Error('voice-model'));
          if(session===s)stop('친구 목소리를 준비하지 못했어. 글로 계속 이야기하거나 잠시 뒤 다시 켜 줘.');
        };
        s.controller.signal.addEventListener('abort',()=>reject(Error('cancelled')),{once:true});
        speaker.onerror=fail;
        speaker.onmessage=({data})=>{
          if(session!==s)return;
          if(data.type==='ready')resolve();
          else if(data.type==='error')fail();
          else if(data.type==='audio' && data.serial===s.play){
            const buffer=s.audio.createBuffer(1,data.pcm.length,data.rate);
            buffer.copyToChannel(data.pcm,0);
            playBuffer(s,data.serial,buffer);
          }
        };
        speaker.postMessage({type:'prepare',character:s.character});
      });
    }
    async function reply(text, terminal = false) {
      const s = session;
      if (!s) return;
      mute(s, true);
      clearTimeout(s.timer);
      const serial = ++s.play;
      s.terminal = terminal;
      update('speaking', s.name + '의 목소리를 듣는 중');
      const ended = () => afterSpeech(s, serial);
      const failed = () => {
        if (session === s && serial === s.play) stop('목소리를 재생하지 못했어. 잠시 뒤 다시 켜거나 글로 이어 가 줘.');
      };
      clearTimeout(s.playTimer);
      s.playTimer = setTimeout(failed, 60000);
      try {
        const url = clipUrl(s.character, text);
        if(ai.state.typecast){
          const blob=await typecastAudio(s.character,text,s.controller.signal);
          const buffer=await s.audio.decodeAudioData(await blob.arrayBuffer());
          playBuffer(s,serial,buffer);
        } else if (s.server && ai.state.voice) {
          await ai.speak(s.character, text, { onend: ended, onerror: failed });
        } else if(!url && s.speaker) {
          s.speaker.postMessage({type:'speak',text,serial});
        } else {
          if (!url) throw Error('missing-voice-line');
          const response = await fetchAsset(url, { cache: 'force-cache', signal: s.controller.signal });
          if (!response.ok) throw Error('voice-clip');
          const buffer = await s.audio.decodeAudioData(await response.arrayBuffer());
          playBuffer(s,serial,buffer);
        }
      } catch(error) {
        if(ai.state.typecast && session===s && serial===s.play)stop(error.message?.includes('무료')||error.message?.includes('목소리')?error.message:'목소리가 잠시 끊겼어. 글로 계속 이야기해 줘.');
        else failed();
      }
    }
    function deliver(s, text) {
      if (session !== s || phase !== 'transcribing') return;
      clearTimeout(s.timer);
      text = String(text || '').trim();
      if (!text || /^[[(（].*[\])）]$/.test(text)) {
        listen(s);
        update('listening', '잘 듣지 못했어. 한 번 더 말해 줄래?');
        return;
      }
      update('thinking', s.name + '가 답을 생각하고 있어.');
      onTurn(text);
    }
    async function finishUtterance() {
      const s = session;
      if (!s || phase !== 'listening' || !s.heard) return;
      mute(s, true);
      const pcm = to16k(s.blocks, s.audio.sampleRate);
      s.blocks = [];
      update('transcribing', '방금 한 말을 알아듣고 있어.');
      timer(s, 90000, () => stop('음성 인식에 시간이 걸려 잠시 멈췄어. 다시 시작할 수 있어.'));
      try {
        if (s.server) deliver(s, await ai.transcribe(wav(pcm), s.controller.signal));
        else s.worker.postMessage({ type: 'transcribe', samples: pcm }, [pcm.buffer]);
      } catch {
        if (session === s) stop('방금 한 말을 인식하지 못했어. 마이크를 다시 켜거나 글로 이어 가 줘.');
      }
    }
    function receive(s, block) {
      if (session !== s || phase !== 'listening') return;
      const ms = block.length / s.audio.sampleRate * 1000;
      let energy = 0;
      for (const v of block) energy += v * v;
      const rms = Math.sqrt(energy / block.length);
      const voiced = rms > Math.max(.007, s.noise * 3);
      s.blocks.push(block);
      if (!s.heard) {
        if (!voiced) s.noise = .93 * s.noise + .07 * Math.min(rms, .012);
        s.loud = voiced ? s.loud + ms : 0;
        if (s.blocks.length > Math.ceil(420 / ms)) s.blocks.shift();
        if (s.loud < 95) return;
        s.heard = true;
        clearTimeout(s.timer);
        update('listening', '듣고 있어. 말을 마치면 대답할게.');
      }
      s.silent = voiced ? 0 : s.silent + ms;
      s.duration += ms;
      if (s.silent >= listenPause || s.duration >= 28000) finishUtterance();
    }

    function prepareLocal(s) {
      return new Promise((resolve, reject) => {
        const fail = () => {
          reject(Error('speech-model'));
          if (session === s) stop('음성 인식을 준비하지 못했어. 연결을 확인하고 다시 켜 줘.');
        };
        s.controller.signal.addEventListener('abort', () => reject(Error('cancelled')), { once: true });
        s.worker = new Worker(new URL('transcriber.js', assets), { type: 'module' });
        s.worker.onerror = fail;
        s.worker.onmessage = ({ data }) => {
          if (session !== s) return;
          if (data.type === 'ready') resolve();
          else if (data.type === 'progress') update('preparing', '한국어 음성 인식 준비 중 · ' + data.percent + '%');
          else if (data.type === 'result') deliver(s, data.text);
          else if (data.type === 'error') fail();
        };
        s.worker.postMessage({ type: 'prepare' });
      });
    }
    async function start(character, name, opening) {
      if (session) return;
      stopPreview();
      const unavailable = availability();
      if (unavailable) { update('off', unavailable); return; }
      const s = { character, name, server: !!ai.state.voice, play: 0, controller: new AbortController() };
      session = s;
      update('preparing', '마이크 사용을 허용해 줘.');
      try {
        s.audio = new AudioEngine();
        const mic = navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }).then(stream => {
          if (session !== s) { stream.getTracks().forEach(track => track.stop()); throw Error('cancelled'); }
          s.stream = stream; mute(s, true);
          for (const track of stream.getAudioTracks()) track.onended = () => { if (session === s) stop('마이크 연결이 끊겼어. 연결한 뒤 다시 시작해 줘.'); };
        });
        await Promise.all([mic, s.audio.resume()]);
        if (session !== s) return;
        update('preparing', s.server ? '목소리를 준비하고 있어.' : '한국어 음성 인식을 준비하고 있어.');
        timer(s, 120000, () => stop('음성 준비 시간이 길어졌어. 연결을 확인하고 다시 시작해 줘.'));
        await Promise.all([s.audio.audioWorklet.addModule(new URL('microphone.js', assets)), s.server ? null : prepareLocal(s), ai.state.localSynthesis ? prepareSpeaker(s) : null]);
        if (session !== s) return;
        clearTimeout(s.timer);
        s.source = s.audio.createMediaStreamSource(s.stream);
        s.mic = new AudioWorkletNode(s.audio, 'classgyeol-voice-input');
        s.mic.port.onmessage = event => receive(s, event.data);
        s.source.connect(s.mic);
        s.mic.connect(s.audio.destination);
        const topic = window.ClassGyeolData.topics.find(t => t.id === character);
        await reply(ai.state.typecast || s.server || s.speaker || clipUrl(character, opening) ? opening : topic.question);
      } catch (error) {
        if (session === s) stop(error.name === 'NotAllowedError' ? '마이크 권한이 꺼져 있어. 주소창의 사이트 설정에서 마이크를 허용해 줘.' :
          error.name === 'NotFoundError' ? '연결된 마이크가 없어. 마이크를 연결하고 다시 시작해 줘.' : '마이크와 음성 인식을 시작하지 못했어. 기기 연결을 확인해 줘.');
      }
    }
    function interrupt() {
      const s = session;
      if (!s || phase !== 'speaking' || s.terminal) return;
      ++s.play;
      clearTimeout(s.playTimer);
      stopClip(s);
      ai.stopSpeaking();
      timer(s, 200, () => listen(s));
    }
    return { start, stop, reply, remember, clearTickets:()=>tickets.clear(), actor:id=>actors.get(id), interrupt, finishUtterance, availability, preview, stopPreview,
      get active() { return !!session; }, get phase() { return phase; }, get message() { return message; },
      get heard() { return !!session?.heard; } };
  }
  window.ClassGyeolVoice = { create };
})();
