/* 이 어댑터는 가상 학급 iframe에서만 사용하며 운영 로그인·API를 호출하지 않습니다. */
(()=>{
'use strict';
let Demo;try{Demo=window.parent.ClassGyeolDemo}catch{return}if(!Demo||window.parent===window)return;
// 화면을 재사용해도 모든 프로그램 방식 통신을 막아 실제 학생 서버와 분리합니다.
const blocked=()=>{throw new Error('가상 학급 시연에서는 서버에 연결하지 않아요.')};
window.fetch=()=>Promise.reject(new Error('가상 학급 시연에서는 서버에 연결하지 않아요.'));
window.XMLHttpRequest=function(){this.open=blocked;this.send=blocked;};window.WebSocket=function(){blocked()};window.EventSource=function(){blocked()};
try{Object.defineProperty(navigator,'sendBeacon',{value:()=>false,configurable:true})}catch{}
const frame=window.frameElement,role=frame.dataset.role,seat=Number(frame.dataset.seat)||1;
const data=Demo.project(role,seat),calendar=window.ClassGyeolData;
calendar.dates.splice(0,10,...data.historyDates);calendar.days.splice(0,10,...data.historyDates.map(d=>`${Number(d.slice(5,7))}/${Number(d.slice(8))}`));calendar.weekdays.splice(0,10,...data.historyDates.map(d=>['일','월','화','수','목','금','토'][new Date(d+'T12:00:00Z').getUTCDay()]));
const student=data.students.find(s=>s.id===seat)||data.students[0];
let hooks;
window.ClassGyeolPilot={ready:true,data,user:role==='teacher'?{role:'teacher',name:'시연 교사',email:'시연용 교사 계정'}:{role:'student',seat,name:student.name},classroom:{name:data.className,academicYear:data.academicYear},status:'saved',save:async next=>Demo.apply(next,role,seat),deleteCheckins:async(studentId,ids)=>{if(role!=='teacher')throw Error('담임만 대화를 삭제할 수 있어요.');const count=Demo.deleteCheckins(studentId,ids);const fresh=Demo.project(role,seat);window.ClassGyeolPilot.data=fresh;hooks.applyState(fresh);return count;},attach:value=>{hooks=value;Demo.ready();},csrfToken:null};
const aiState={demo:true,live:false,prepared:true,drafts:false,voice:false,localSynthesis:false,checked:false,model:'미리 준비한 예시',error:''};
window.ClassGyeolAI={state:aiState,init:async()=>{
 const info=await Demo.aiReady(),live=!!info?.ai;
 Object.assign(aiState,{live,drafts:role==='teacher'&&!!info?.drafts,prepared:!live,localSynthesis:!!info?.localSynthesis,typecast:!!info?.typecast,provider:info?.chatProvider||'',checked:true,model:info?.chatModel||'미리 준비한 예시'});
 return aiState;
},speech:Demo.speech,chat:async body=>{
 if(aiState.live)return Demo.chat(body);
 const topic=calendar.topics.find(t=>t.id===body.character)||calendar.topics[0];
 return {reply:calendar.guidedReply(topic,body.messages)};
},recordDraft:async body=>{
 if(role!=='teacher'||!aiState.drafts)throw Error('교사 시연의 OpenAI 연결을 확인해 주세요.');
 return Demo.recordDraft(body);
},summarize:async()=>({}),speak:async()=>{},stopSpeaking(){},canRecord:()=>false,startRecording:blocked,stopRecording:async()=>null,cancelRecording(){},transcribe:blocked};
// 생성형 AI·저장 안내 문구를 시연의 실제 동작에 맞게 표시합니다.
function labels(){
 const roots=['#app','#overlay-root','#toast'].map(selector=>document.querySelector(selector)).filter(root=>root?.nodeType===1);
 for(const root of roots){
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),changes=[];let node;
  while((node=walker.nextNode())){
   if(node.parentElement?.closest?.('textarea,input,script,style,[contenteditable]'))continue;
   let text=node.nodeValue;
   text=text.replace(/우리 반 전용 · 서버 보관/g,'가상 학생 · 시연용 기록').replace(/여기서 나눈 이야기는 담임 선생님이 너를 돕기 위해 함께 봐요\./g,'가상 학급을 둘러보는 시연 화면이야.').replace(/학생 개인 기록으로 안전하게 저장해요\./g,'가상 이야기로 시연해 줘. 이름이나 개인 정보는 쓰지 마.').replace(/오늘의 기분과 이야기를 기록에 담았어\. 화면 위에 ‘서버에 저장됨’이 표시되는지 확인해 줘\./g,'이야기를 이 시연 화면에만 담았어. 새로고침하면 처음 상태로 돌아가.').replace(/서버에 저장됨/g,'시연 화면에만 반영됨').replace(/서버에 저장/g,'시연 화면에 반영').replace(/서버에 보관/g,'시연용으로 표시').replace(/서버 보관/g,'가상 학급 시연').replace(/서버 기록/g,'시연용 기록').replace(/서버 백업/g,'백업 기능 안내').replace(/서버의 최신 기록/g,'가상 학급의 현재 기록').replace(/서버에/g,'시연 화면에').replace(/사용 가능 · 미리 준비한 예시/g,'준비된 대화 예시 사용').replace(/교사는 등록된 구글 계정으로, 학생은 각자의 개인 코드로 접속해요\./g,'운영 버전에서는 교사 로그인과 학생 개인 코드를 사용해요.').replace(/기록은 시연 화면에 반영하며 자동 백업 상태를 확인할 수 있어요\./g,'이 시연은 로그인·저장·백업을 실제로 실행하지 않아요.').replace(/기록을 저장할 때마다 자동 백업을 시도해요\./g,'이 시연에서는 자동 백업을 실행하지 않아요.').replace(/(?:시연용 기록이|기록이) 바뀔 때마다 자동 백업을 시도해요\./g,'이 시연에서는 자동 백업을 실행하지 않아요.');
   if(text!==node.nodeValue)changes.push([node,text]);
  }
  for(const [node,text]of changes)if(node.isConnected!==false)node.nodeValue=text;
  for(const link of root.querySelectorAll('a[href="./characters.html"]'))link.remove();
 }
}
let labelObserver;
function attachLabels(){
 const target=document.body||document.documentElement;
 if(!target||target.nodeType!==1)return;
 if(!labelObserver){
  const observer=new MutationObserver(labels);
  try{observer.observe(target,{subtree:true,childList:true,characterData:true});labelObserver=observer;}catch{return;}
 }
 labels();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',attachLabels,{once:true});else attachLabels();
function explain(){const d=document.createElement('dialog');d.className='pilot-dialog';d.innerHTML='<h2>운영 기능 안내 · 시연용</h2><p>실제 운영 버전에서는 교사 구글 로그인, 학생 개인 코드와 서버 저장·자동 백업을 사용해요.</p><p class="demo-frame-notice">지금은 가상 학생으로 참여하는 시연 화면이에요. 로그인, 코드 발급, 서버 저장, 백업은 실행하지 않아요.</p><button class="btn primary" type="button">계속 둘러보기</button>';document.body.append(d);d.querySelector('button').onclick=()=>d.remove();d.showModal();}
document.addEventListener('click',evt=>{const el=evt.target.closest('[data-pilot]');if(!el)return;evt.preventDefault();evt.stopImmediatePropagation();if(el.dataset.pilot==='logout'){Demo.choose('teacher','home');Demo.status('시연 역할을 선생님 화면으로 바꿨어요.');}else explain();});
window.addEventListener('load',()=>{attachLabels();if(role==='teacher'&&frame.dataset.view&&frame.dataset.view!=='home'){const allowed=['calendar','ledger','behavior','heatmap','relations','students','notes','settings'];if(allowed.includes(frame.dataset.view))document.querySelector(`[data-action="nav"][data-view="${frame.dataset.view}"]`)?.click();}labels();Demo.ready();});
})();
