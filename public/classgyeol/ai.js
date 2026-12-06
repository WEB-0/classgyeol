/* AI 대화·음성 연결. AI 연결 전에는 앱에서 준비한 주제별 질문으로 대화를 이어갑니다. */
(() => {
  const state={live:false,voice:false,model:'',checked:false,error:''};
  const overHttp=location.protocol==='http:'||location.protocol==='https:';
  let audio=null,audioUrl='',recorder=null,stream=null,chunks=[];

  async function post(path,body,{raw=false,type='application/json',timeout=30000,signal}={}){
    const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),timeout);
    const abort=()=>ctrl.abort();
    if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});
    try{
      const res=await fetch(path,{method:'POST',credentials:'same-origin',headers:{'Content-Type':type,'X-CSRF-Token':window.ClassGyeolPilot?.csrfToken||''},body:raw?body:JSON.stringify(body),signal:ctrl.signal});
      if(!res.ok){let message='';try{message=(await res.json()).error||''}catch{}state.error=message||`HTTP ${res.status}`;console.warn('[클래스결 AI]',path,state.error);throw new Error(state.error)}
      return res;
    }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort)}
  }
  async function init(){
    if(overHttp){
      try{const res=await fetch('/api/health',{cache:'no-store'});if(res.ok){const info=await res.json();state.live=!!info.ai;state.voice=!!info.ai&&!!info.voice;state.drafts=!!info.drafts;state.localSynthesis=!!info.localSynthesis;state.model=info.chatModel||'';state.provider=info.chatProvider||'';state.typecast=!!info.typecast;state.error=info.aiError||''}}catch{}
    }
    state.checked=true;return state;
  }
  const chat=body=>post('/api/chat',body,{timeout:60000}).then(r=>r.json());
  const summarize=body=>post('/api/summary',body).then(r=>r.json());
  const recordDraft=body=>post('/api/record-draft',body,{timeout:45000}).then(r=>r.json());

  let speakToken=0, speechRequest=null;
  function stopSpeaking(){
    speakToken++;
    speechRequest?.abort();speechRequest=null;
    if(audio){audio.onended=audio.onerror=null;audio.pause();audio.dispatchEvent(new Event('cg-stop'));audio=null}
    if(audioUrl){URL.revokeObjectURL(audioUrl);audioUrl=''}
  }
  async function speak(character,text,{onstart,onend,preview,onerror}={}){
    stopSpeaking();
    const token=speakToken;
    speechRequest=new AbortController();
    const res=await post('/api/tts',preview?{character,text,preview}:{character,text},{timeout:45000,signal:speechRequest.signal}),rate=Math.min(1.5,Math.max(.8,Number(res.headers.get('X-Voice-Rate'))||1)),blob=await res.blob();
    if(token!==speakToken)return;
    const el=new Audio();audio=el;audioUrl=URL.createObjectURL(blob);el.src=audioUrl;el.preservesPitch=true;el.defaultPlaybackRate=rate;el.playbackRate=rate;
    const finish=(callback)=>{callback?.();if(audio===el){audio=null;if(audioUrl){URL.revokeObjectURL(audioUrl);audioUrl=''}}};
    el.onended=()=>finish(onend);el.onerror=()=>finish(onerror);el.addEventListener('cg-stop',()=>onend?.(),{once:true});
    try{await el.play();onstart?.()}catch(error){finish(onerror);throw error}
  }

  const canRecord=()=>!!(window.isSecureContext&&navigator.mediaDevices?.getUserMedia&&window.MediaRecorder);
  function releaseMic(){stream?.getTracks().forEach(track=>track.stop());stream=null;recorder=null;chunks=[]}
  async function startRecording(){
    releaseMic();
    stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}});
    const type=['audio/webm;codecs=opus','audio/webm','audio/mp4'].find(t=>MediaRecorder.isTypeSupported?.(t));
    recorder=type?new MediaRecorder(stream,{mimeType:type}):new MediaRecorder(stream);
    chunks=[];recorder.ondataavailable=event=>{if(event.data?.size)chunks.push(event.data)};
    recorder.start();
  }
  function stopRecording(){
    return new Promise(resolve=>{
      if(!recorder||recorder.state==='inactive'){releaseMic();resolve(null);return}
      const active=recorder;
      active.onstop=()=>{const blob=new Blob(chunks,{type:active.mimeType||'audio/webm'});releaseMic();resolve(blob)};
      active.stop();
    });
  }
  function cancelRecording(){if(recorder&&recorder.state!=='inactive'){recorder.onstop=null;try{recorder.stop()}catch{}}releaseMic()}
  const transcribe=(blob,signal)=>post('/api/stt',blob,{raw:true,type:blob.type||'audio/webm',timeout:45000,signal}).then(r=>r.json()).then(r=>String(r.text||'').trim());

  const speech=(body,signal)=>post('/api/speech',body,{timeout:50000,signal});
  window.ClassGyeolAI={state,speech,init,chat,summarize,recordDraft,speak,stopSpeaking,canRecord,startRecording,stopRecording,cancelRecording,transcribe};
})();
