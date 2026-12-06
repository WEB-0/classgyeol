/* 가상 학급 전용. 서버·브라우저 저장소 없이 현재 창의 메모리만 사용합니다. */
(()=>{
'use strict';
const demoPath=location.protocol==='file:'?/\/demo(?:\/|$)/:/\/classgyeol\/demo(?:\/|$)/;
if(!demoPath.test(location.pathname))return;
const clone=value=>JSON.parse(JSON.stringify(value));
const parts=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
const part=t=>parts.find(x=>x.type===t).value;
const today=`${part('year')}-${part('month')}-${part('day')}`;
const dateAt=offset=>{const d=new Date(today+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+offset);return d.toISOString().slice(0,10)};
function createState(){
 const historyDates=[];for(let offset=0;historyDates.length<10;offset--){const date=dateAt(offset),day=new Date(date+'T12:00:00Z').getUTCDay();if(offset===0||![0,6].includes(day))historyDates.unshift(date);}
 const names=['김하늘','이도담','박봄','최가온','정다온','강마루','윤새봄','한누리'];
 const rows=[['4454443455','dog','친구가 준비물을 안 가져와서 내 것을 같이 썼어요.'],['3333233322','penguin','발표 차례가 다가오니까 조금 긴장됐어요.'],['3343444445','chick','줄넘기를 처음으로 스무 번 넘었어요!'],['5444444434','rabbit','도담이가 지우개를 빌려줘서 고마웠어요.'],['4443333333','panda','어려운 문제를 마루랑 같이 풀었어요.'],['3334444454','hamster','쉬는 시간에 다온이랑 운동장에서 놀았어요.'],['444454454-','bear',''],['344434443-','fox','']];
 const labels=['','많이 힘들어','조금 힘들어','그냥 그래','괜찮아','아주 좋아'];
 const students=names.map((name,i)=>({id:i+1,name,history:[...rows[i][0]].map(v=>v==='-'?null:Number(v)),topic:rows[i][1],emotion:labels[Number(rows[i][0].at(-1))]||'',quote:rows[i][2],summary:rows[i][2]?`시연용 기록: ${rows[i][2]}`:''}));
 const stamp=today+'T03:00:00.000Z',year=Number(today.slice(0,4))-(Number(today.slice(5,7))<3?1:0);
 const events=[{id:'demo-sports',date:dateAt(-3),title:'[시연] 우리 반 가을 운동회',category:'체육 활동',question:'운동회에서 가장 기억에 남는 장면은 뭐야?',createdAt:stamp,updatedAt:stamp},{id:'demo-project',date:dateAt(-8),title:'[시연] 함께 만드는 모둠 발표',category:'학급 활동',question:'친구들과 준비하며 내가 맡았던 일은 무엇이었어?',createdAt:stamp,updatedAt:stamp},{id:'demo-library',date:dateAt(3),title:'[시연] 도서관 책 나눔',category:'학교 행사',question:'친구에게 소개하고 싶은 책과 이유를 알려 줘.',createdAt:stamp,updatedAt:stamp}];
 const texts=[['이어달리기 순서를 정할 때 친구들의 의견을 차례로 듣고 자신이 맡을 구간을 정함.','모둠 발표 자료를 정리하고 준비물이 없는 친구에게 재료를 나누어 줌.'],['경기 시작 전 규칙을 다시 확인하고 정해진 순서를 지켜 참여함.','발표 전 연습에서 작은 목소리로 시작했으나 준비한 내용을 끝까지 말함.'],['줄넘기 연습에서 횟수를 기록하며 여러 차례 다시 도전함.','모둠 친구에게 자신이 조사한 내용을 그림으로 설명함.'],['넘어진 친구에게 먼저 다가가 괜찮은지 묻고 함께 이동함.','친구가 설명할 때 말을 끊지 않고 들은 뒤 질문함.'],['팀 기록을 맡아 경기 결과를 빠짐없이 적음.','이해하지 못한 부분을 구체적으로 질문하고 풀이 과정을 다시 정리함.'],['경기가 끝난 뒤 주변에 남은 도구를 스스로 정리함.','역할을 나눌 때 자신이 할 수 있는 일을 제안하고 마무리함.'],['응원 구호를 함께 정하며 조용한 친구의 의견을 다시 물어봄.','모둠 결과물의 글씨를 점검하고 읽기 쉽게 고쳐 씀.'],['처음 참여하는 친구에게 경기 순서를 설명함.','정해진 시간 안에 맡은 조사 내용을 모둠에 전달함.']];
 const observations=students.flatMap((s,i)=>texts[i].map((text,k)=>({id:`demo-o-${s.id}-${k}`,studentId:s.id,date:events[k].date,eventId:events[k].id,text,rawText:text,area:k?'책임·자율':'협력·배려',source:'teacher',confirmed:i!==7||k===0,confirmedAt:stamp,createdAt:stamp,updatedAt:stamp})));
 const reflections=[{id:'demo-r-1',studentId:1,eventId:'demo-sports',text:'달리기 순서를 친구들이랑 같이 정해서 좋았어요. 모두 끝까지 뛰어서 뿌듯했어요.',date:events[0].date,source:'student',flagged:false,createdAt:stamp},{id:'demo-r-2',studentId:3,eventId:'demo-sports',text:'줄넘기를 계속 연습했더니 기록이 늘었어요. 친구가 응원해 줘서 힘이 났어요.',date:events[0].date,source:'student',flagged:false,createdAt:stamp},{id:'demo-r-3',studentId:1,eventId:'demo-project',text:'그림 자료를 정리하는 역할을 맡았어요. 친구들이 이해하기 쉽다고 해 줬어요.',date:events[1].date,source:'student',flagged:false,createdAt:stamp}];
 const evidence=observations.filter(x=>x.studentId===1),fingerprint=JSON.stringify(evidence.map(x=>[x.id,x.date,x.text,x.eventId,events.find(v=>v.id===x.eventId).title,x.confirmed,x.source]).sort((a,b)=>a[0].localeCompare(b[0])));
 const draft={id:'demo-draft-1',studentId:1,year,term:'year',text:'모둠 활동에서 친구들의 의견을 차례로 듣고 자신의 역할을 정함. 발표 자료를 정리하며 준비물이 없는 친구에게 재료를 나누어 주는 모습을 보임.',evidenceIds:evidence.map(x=>x.id),evidenceFingerprint:fingerprint,mode:'ai',createdAt:stamp,updatedAt:stamp,reviewedAt:'',reviewedText:''};
 const earlier=[{id:'demo-checkin-earlier',studentId:1,mood:4,topic:'rabbit',date:historyDates[8]+'T01:00:00Z',source:'demo',messages:[{role:'user',text:'쉬는 시간에 친구가 먼저 말을 걸어 줬어.'},{role:'assistant',text:'먼저 와 줘서 반가웠구나.'}]},{id:'demo-checkin-earlier-2',studentId:6,mood:4,topic:'hamster',date:historyDates[7]+'T01:30:00Z',source:'demo',messages:[{role:'user',text:'가온이가 내 말을 안 들어줘서 조금 속상했어.'},{role:'assistant',text:'속상했겠다. 이야기해 줘서 고마워.'}]}];
 return {version:2,className:'시연용 1학년 2반',teacher:'시연 교사',academicYear:year,historyDates,students,notes:[{id:'demo-note-1',studentId:1,text:'모둠 활동에서 친구의 의견을 차례로 듣는 모습을 관찰함.',observedOn:dateAt(-1),date:dateAt(-1),followup:false,question:'',used:false,kind:'observation'}],checkins:earlier.concat(students.filter(s=>s.history[9]).map(s=>({id:`demo-checkin-${s.id}`,studentId:s.id,mood:s.history[9],topic:s.topic,date:stamp,messages:[{role:'meta',text:'가상 학생의 예시 대화입니다.'},{role:'assistant',text:'오늘 기억에 남는 일을 들려줄래?'},{role:'user',text:s.quote},{role:'assistant',text:'이 이야기는 시연을 위해 준비한 예시야.'}],flagged:false,source:'demo'}))),relations:[{id:'demo-checkin-4:2',checkinId:'demo-checkin-4',studentId:4,target:2,type:'positive',updatedAt:stamp}],reviewed:[],acknowledged:[],notifications:[],records:{version:1,events,reflections,observations,behaviorDrafts:[draft],monthlyTarget:2}};
}
const initialRole=location.hash==='#teacher'?'teacher':'student';
let state=createState(),role=initialRole,seat=1,currentView=role==='student'?'checkin':'home',timer;
function project(nextRole='teacher',nextSeat=1){const d=clone(state);if(nextRole==='student'){d.students=d.students.filter(x=>x.id===Number(nextSeat));d.checkins=d.checkins.filter(x=>x.studentId===Number(nextSeat));d.notes=[];d.relations=[];d.notifications=[];d.reviewed=[];d.acknowledged=[];d.records.reflections=d.records.reflections.filter(x=>x.studentId===Number(nextSeat));d.records.observations=[];d.records.behaviorDrafts=[];d.teacher='';}return d;}
function apply(next,nextRole='teacher',nextSeat=1){if(nextRole==='teacher'){for(const key of ['className','teacher','notes','relations','reviewed','acknowledged'])if(next[key]!==undefined)state[key]=clone(next[key]);for(const key of ['events','observations','behaviorDrafts','monthlyTarget'])if(next.records?.[key]!==undefined)state.records[key]=clone(next.records[key]);}else{const own=Number(nextSeat);for(const key of ['checkins','reflections']){const target=key==='checkins'?state.checkins:state.records.reflections,source=key==='checkins'?next.checkins:next.records?.reflections;for(const entry of source||[])if(entry.studentId===own&&!target.some(x=>x.id===entry.id))target.push(clone(entry));}const student=state.students.find(x=>x.id===own),incoming=next.students?.find(x=>x.id===own);if(student&&incoming)for(const key of ['history','topic','emotion','summary','quote'])if(incoming[key]!==undefined)student[key]=clone(incoming[key]);}status('시연 화면에만 반영했어요. 서버에는 저장하지 않았어요.');return {saved:true};}
function deleteCheckins(studentId,ids){
 if(role!=='teacher')throw Error('담임만 대화를 삭제할 수 있어요.');
 const selected=new Set(ids);
 const removed=state.checkins.filter(c=>c.studentId===studentId&&selected.has(c.id));
 const removedIds=new Set(removed.map(c=>c.id));
 state.checkins=state.checkins.filter(c=>!removedIds.has(c.id));
 state.notifications=state.notifications.filter(n=>!removedIds.has(n.id));
 state.acknowledged=state.acknowledged.filter(id=>!removedIds.has(id));
 state.relations=(state.relations||[]).filter(r=>!removedIds.has(r.checkinId));
 const s=state.students.find(item=>item.id===studentId);
 const remaining=state.checkins.filter(c=>c.studentId===studentId).sort((a,b)=>Date.parse(a.date)-Date.parse(b.date));
 const dayOf=c=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date(c.date));
 for(const entry of removed){
  const day=dayOf(entry), index=state.historyDates.indexOf(day);
  if(index>=0)s.history[index]=remaining.filter(c=>dayOf(c)===day).at(-1)?.mood??null;
 }
 const last=remaining.at(-1);
 s.topic=last?.topic||'hamster';
 s.quote=last?.messages?.filter(m=>m.role==='user').at(-1)?.text||'';
 s.summary=s.quote;
 s.emotion=['','많이 힘들어','조금 힘들어','그냥 그래','괜찮아','아주 좋아'][last?.mood||0];
 return removed.length;
}
function status(text){const el=document.querySelector('#demo-status');if(!el)return;el.textContent=text;el.classList.add('on');clearTimeout(timer);timer=setTimeout(()=>el.classList.remove('on'),4500);}
function reset(){state=createState();role=initialRole;seat=1;currentView=role==='student'?'checkin':'home';renderFrame();status('가상 학급을 처음 상태로 되돌렸어요.');return project();}
function choose(nextRole=role,view=currentView,nextSeat=seat){role=nextRole;seat=Number(nextSeat)||1;currentView=role==='student'?'checkin':view;renderFrame();}
function renderFrame(){const frame=document.querySelector('#demo-frame');if(!frame)return;for(const button of document.querySelectorAll('[data-demo-role]'))button.setAttribute('aria-pressed',String(button.dataset.demoRole===role));document.querySelector('#demo-student-label').hidden=role!=='student';const picker=document.querySelector('#demo-student');picker.innerHTML=state.students.map(s=>`<option value="${s.id}" ${s.id===seat?'selected':''}>${s.id}번 ${s.name}</option>`).join('');frame.dataset.role=role;frame.dataset.seat=String(seat);frame.dataset.view=currentView;const assets=new URL('../',location.href).href.replace(/&/g,'&amp;').replace(/"/g,'&quot;');document.querySelector('#demo-loading').hidden=false;frame.srcdoc=`<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="form-action 'none'"><meta name="viewport" content="width=device-width,initial-scale=1"><base href="${assets}"><link rel="stylesheet" href="style.css"><link rel="stylesheet" href="characters.css"><link rel="stylesheet" href="records.css"><link rel="stylesheet" href="classroom.css"><link rel="stylesheet" href="demo/frame.css"></head><body><div id="app"></div><div id="overlay-root"></div><div id="toast" role="status" aria-live="polite"></div><script src="character-rigs.js"><\/script><script src="characters.js"><\/script><script src="data.js"><\/script><script src="icons.js"><\/script><script src="voice.js"><\/script><script src="demo/frame.js"><\/script><script src="records.js"><\/script><script src="relations.js"><\/script><script src="app.js"><\/script></body></html>`;}
async function aiReady() {
 if(!['https:','http:'].includes(location.protocol))return false;
 try {
  const r=await fetch('/api/demo/health',{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(4000)});
  return r.ok ? await r.json() : null;
 } catch { return false; }
}
async function chat({character,mood,messages}) {
 const r=await fetch('/api/demo/chat',{method:'POST',credentials:'omit',cache:'no-store',
  headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(60000),
  body:JSON.stringify({character,mood,messages:messages.map(({role,text})=>({role,text}))})});
 const data=await r.json();
 if(!r.ok)throw Error(data.error || 'AI에 연결하지 못했어.');
 return data;
}
async function recordDraft(body){
 if(role!=='teacher')throw Error('교사 시연에서 사용할 수 있어요.');
 let payload;
 if(body.kind==='conversation'){
  const c=state.checkins.find(x=>x.id===body.checkinId&&x.studentId===body.studentId);
  if(!c||c.flagged)throw Error('초안을 만들 수 있는 대화를 골라 주세요.');
  payload={kind:body.kind,statements:c.messages.filter(x=>x.role==='user').map(x=>x.text)};
 }else if(body.kind==='behavior'){
  const ids=body.evidenceIds;
  if(!Array.isArray(ids)||!ids.length)throw Error('관찰 근거를 골라 주세요.');
  const records=ids.map(id=>state.records.observations.find(x=>x.id===id&&x.source==='teacher'&&x.confirmed));
  if(records.some(x=>!x)||new Set(records.map(x=>x.studentId)).size!==1)throw Error('같은 학생의 확인된 기록을 골라 주세요.');
  payload={kind:body.kind,records:records.map(x=>({id:x.id,date:x.date,text:x.text,eventTitle:state.records.events.find(v=>v.id===x.eventId)?.title||''}))};
 }else payload={kind:'observation',note:body.note};
 const r=await fetch('/api/demo/record-draft',{method:'POST',credentials:'omit',cache:'no-store',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(45000),body:JSON.stringify(payload)});
 const result=await r.json();
 if(!r.ok)throw Error(result.error||'시연 초안을 받지 못했어요.');
 return result;
}
async function speech({character,text,ticket},signal) {
 const r=await fetch('/api/demo/speech',{method:'POST',credentials:'omit',cache:'no-store',signal,
   headers:{'Content-Type':'application/json'},body:JSON.stringify({character,text,ticket})});
 if(!r.ok)throw Error((await r.json()).error||'친구 목소리를 지금 들을 수 없어.');
 return r;
}
window.ClassGyeolDemo={createState,project,apply,reset,choose,status,aiReady,chat,speech,recordDraft,deleteCheckins,ready:()=>{document.querySelector('#demo-loading').hidden=true;}};
document.addEventListener('click',evt=>{const roleButton=evt.target.closest('[data-demo-role]'),tour=evt.target.closest('[data-demo-view]');if(roleButton)choose(roleButton.dataset.demoRole,roleButton.dataset.demoRole==='teacher'?'home':'checkin');if(tour){if(tour.dataset.demoView==='student'){choose('student','checkin',1);status('학생 화면에서 운동회 버튼을 눌러 행사 소감을 남겨 보세요.');}else{choose('teacher',tour.dataset.demoView);if(tour.dataset.demoView==='behavior')status('하늘 학생의 확인한 관찰 근거와 행발 예시 초안을 함께 살펴보세요.');}}if(evt.target.closest('#demo-reset')&&confirm('이 창에서 바꾼 가상 기록을 지우고 처음 상태로 돌아갈까요?'))reset();});
document.querySelector('#demo-student').addEventListener('change',evt=>choose('student','checkin',evt.target.value));
renderFrame();
})();
