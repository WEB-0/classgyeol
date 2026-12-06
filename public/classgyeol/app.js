/* 인증한 서버 상태로 동작하는 클래스결 화면. */
(() => {
const {icon,brand,mood,moodColors,moodLabels,animal}=window.ClassGyeolIcons;
const {initialData,days,topics,signals:signalTemplates}=window.ClassGyeolData;
const REL=window.ClassGyeolRelations;
const PILOT=window.ClassGyeolPilot;
if(!PILOT?.ready||!PILOT.data)return;
const IS_STUDENT=PILOT.user.role==='student';
const AI=window.ClassGyeolAI;
const RECORDS=window.ClassGyeolRecords;
const TURN_LIMIT=10;
const HELP_TEXT=AI.state.demo?'말해 줘서 고마워. 가까운 선생님이나 믿을 수 있는 어른에게 지금 이야기해 줘.':'이야기해 줘서 고마워. 혼자 감당하지 않아도 괜찮아. 가까운 선생님이나 믿을 수 있는 어른에게 지금 함께 있어 달라고 이야기해 줘. 선생님이 확인할 수 있도록 기록을 남길게. 급한 일이라면 화면을 기다리지 말고 바로 가까운 어른에게 가 줘.';

const VIEWS=['home','calendar','ledger','behavior','heatmap','relations','students','notes','settings'];
const uid=()=>globalThis.crypto?.randomUUID?.()||'id-'+Date.now().toString(36)+Math.random().toString(36).slice(2,10);
let data=PILOT.data;
let view='home',studentMode=IS_STUDENT,stage=0,currentStudent=PILOT.user.seat||data.students[0]?.id||1,currentTopic=topics[0],selectedMood=0,chat=[],replyCount=0,chatBlocked=false,waiting=false;
let relationships=[],relMemo=null;
let studentFilter='all',search='',relationFilter='all',relationStudent=0,noteFilter='all',showValues=false,drawerStudent=null;
let replyError='';
let previousFocus='',toastTimer,replyTimer;
let renderId=0,topicTransition=false;
let heatSort='number',heatFilter='all',heatLevel=0,heatView='table',introView='',flowL=null;
let previewing=false,typedBeforeVoice='';
let chatSession=0,recState='idle',recStarted=0,recTimer,aiWarned=false,voiceOn=true,typecastReadAloud=false;
try{voiceOn=localStorage.getItem('classgyeol-voice')!=='off';typecastReadAloud=localStorage.getItem('classgyeol-read-aloud')==='on'}catch{}
const root=document.querySelector('#app'),overlays=document.querySelector('#overlay-root');
const voiceSession=window.ClassGyeolVoice?.create({
 ai:AI,
 onChange:()=>{if(studentMode&&(stage===1||stage===2))renderKeepingInput();},
 onTurn:sendMessage
});
const navItems=[['home','home','오늘 우리 반'],['calendar','calendar','학사일정 · 행사'],['ledger','note','월별 누가기록'],['behavior','leaf','행발 초안'],['heatmap','grid','마음결 히트맵'],['relations','network','관계결 지도'],['students','users','우리 반 학생'],['notes','chat','관찰 메모']];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const student=id=>data.students.find(s=>s.id===Number(id));
const todayISO=()=>{const p=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const part=t=>p.find(x=>x.type===t).value;return `${part('year')}-${part('month')}-${part('day')}`};
RECORDS.init({getData:()=>data,save,render,modal,closeOverlay,toast,esc,uid,icon,student,AI,todayISO,openBehavior:()=>{view="behavior";closeOverlay();render();window.scrollTo(0,0);},needsHelp:text=>needsHelp(text),helpText:HELP_TEXT});
const today=s=>s.history[9];
const topicOf=s=>topics.find(t=>t.id===s.topic)||topics[0];
const checked=()=>data.students.filter(s=>today(s));
const avg=()=>checked().length?(checked().reduce((n,s)=>n+today(s),0)/checked().length).toFixed(1):'—';
function activeSignals(){
 const result=[];
 for(const s of data.students){
  const recent=s.history.slice(-3), valid=recent.every(n=>Number.isInteger(n));
  let item=null;
  if(valid&&recent.every(n=>n<=2)) item={studentId:s.id,title:'힘든 날이 이어져요',detail:'최근 체크인 3회 모두 기분 2단계 이하',type:'low',suggestion:`${s.name.slice(1)}, 요즘 어떤 마음인지 선생님이 이야기를 들어도 될까?`};
  else if(valid&&recent[0]>recent[1]&&recent[1]>recent[2]&&recent[0]-recent[2]>=2&&recent[2]<=3) item={studentId:s.id,title:'기분이 내려가고 있어요',detail:`최근 3회 기분 ${recent.join(' → ')}단계`,type:'low',suggestion:`${s.name.slice(1)}, 요즘 마음에 걸리는 일이 있니? 함께 이야기해 볼까?`};
  if(s.id===2&&!item) item=signalTemplates.find(x=>x.studentId===2);
  if(item){const original=signalTemplates.find(x=>x.studentId===s.id&&x.type===item.type);result.push({...item,suggestion:original?.suggestion||item.suggestion})}
 }
 return result;
}
const openSignals=()=>activeSignals().filter(s=>!data.reviewed.includes(s.studentId));
function helpNotices(){const seen=new Set();return data.notifications.filter(n=>{if(data.acknowledged.includes(n.id)||!student(n.studentId)||seen.has(n.studentId))return false;seen.add(n.studentId);return true})}
function careItems(){const help=helpNotices().map(n=>({studentId:n.studentId,title:'도움이 필요한 표현',detail:'학생이 남긴 표현에서 감지한 도움 신호 · 원문을 확인해 주세요',type:'help'}));return [...help,...openSignals().filter(s=>!help.some(h=>h.studentId===s.studentId))]}
const teacherShort=()=>{const t=String(data.teacher||'').trim();return t.length>2?t.slice(-2):t};
function brightSpot(){let best=null;for(const s of checked()){const early=s.history.slice(0,5).filter(Boolean);if(!early.length||today(s)<4)continue;const rise=today(s)-early.reduce((a,b)=>a+b,0)/early.length;if(rise>=1.5&&(!best||rise>best.rise))best={s,rise}}return best?.s}
function focusKey(el){if(!el||el===document.body||!el.dataset)return '';if(el.id)return '#'+el.id;const d=el.dataset;if(el.classList?.contains('rel-node'))return `.rel-node[data-id="${d.id}"]`;if(el.classList?.contains('flow-svg'))return '.flow-svg';if(!d.action)return '';return `[data-action="${d.action}"]`+['id','view','filter','mood','topic','day'].filter(k=>d[k]!=null).map(k=>`[data-${k}="${d[k]}"]`).join('')}
const stateHash=()=>studentMode?'#/checkin':'#/'+view;
function save(){return PILOT.save(data)}
function toast(text,ms=3500){if(/저장했|삭제했|기록했|확인했|되돌렸|복원했/.test(text)&&PILOT.status!=='saved')text=PILOT.status==='error'||PILOT.status==='conflict'?'아직 서버에 저장되지 않았어요. 화면 위의 저장 상태를 확인해 주세요.':'변경을 서버에 저장하고 있어요.';clearTimeout(toastTimer);const el=document.querySelector('#toast');el.textContent=text;el.classList.add('visible');toastTimer=setTimeout(()=>el.classList.remove('visible'),ms)}
function pageHeading(title,desc,action=''){return `<div class="page-heading"><div><h1>${title}</h1><p>${desc}</p></div>${action||`<div class="date-label">${icon('calendar',15)} ${new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'long',day:'numeric',weekday:'long'}).format(new Date())}</div>`}</div>`}
function studentAvatar(s,cls=''){return `<span class="avatar ${cls}" aria-hidden="true">${esc(s.name.slice(1))}</span>`}
function footer(){return `<footer class="page-foot"><span class="flex">${icon('shield',12)} 관찰 신호는 진단이 아니며, 지도 여부와 방법은 선생님이 결정해요.</span></footer>`}
function legend(){return `<div class="legend">${[1,2,3,4,5].map(n=>`<span class="legend-item"><i class="legend-swatch" style="background:${moodColors[n]}"></i>${moodLabels[n]}</span>`).join('')}<span class="legend-item"><i class="legend-swatch" style="background:#edf0e7"></i>미참여</span></div>`}
function teacherShell(){const label=navItems.find(n=>n[0]===view)?.[2]||'학급 설정';return `<aside class="sidebar" id="sidebar"><div class="brand">${brand}<div><div class="brand-name">클래스결</div></div></div><button class="class-switch" data-action="nav" data-view="settings"><span class="class-icon">${icon('leaf',17)}</span><span style="flex:1;text-align:left"><strong>${esc(data.className)}</strong><small>${PILOT.classroom.academicYear}학년도 · ${data.students.length}명</small></span>${icon('down',14)}</button><div class="nav-label">우리 반 살펴보기</div><nav class="nav" aria-label="교사 메뉴">${navItems.map(([id,ic,text])=>`<button class="nav-item ${view===id?'active':''}" data-action="nav" data-view="${id}" ${view===id?'aria-current="page"':''}>${icon(ic,18)} ${text}${id==='notes'?`<span class="badge-count">${data.notes.length}</span>`:''}</button>`).join('')}</nav><div class="sidebar-bottom"><button class="nav-item ${view==='settings'?'active':''}" data-action="nav" data-view="settings" style="margin-top:12px">${icon('settings',18)} 학급 설정</button><div class="teacher-card"><span class="avatar sage">${esc(teacherShort())}</span><div><strong>${esc(data.teacher)} 선생님</strong><small>함께 자라는 우리 반</small></div><button class="icon-btn" data-action="help" aria-label="운영 안내">${icon('help',17)}</button></div></div></aside><button class="mobile-nav-backdrop" data-action="close-menu" aria-label="메뉴 닫기"></button><div class="workspace"><header class="topbar"><div class="flex gap8"><button class="icon-btn mobile-toggle" data-action="menu" aria-label="메뉴 열기">${icon('grid',19)}</button><div class="breadcrumb"><span class="breadcrumb-root">우리 교실</span> ${icon('chevron',12)} <strong>${label}</strong></div></div><div class="top-actions"><button class="motion-toggle" data-motion-toggle></button><span class="demo-label"><i class="dot"></i> 우리 반 전용 · 서버 보관</span><span class="vertical-line"></span><button class="icon-btn bell-btn" data-action="notifications" aria-label="알림 확인${helpNotices().length?` · 확인하지 않은 알림 ${helpNotices().length}건`:''}">${icon('bell',19)}${helpNotices().length?'<i class="bell-dot"></i>':''}</button><button class="btn secondary" data-pilot="manage">${icon('users',16)} 학생 접속 코드</button></div></header><main class="content" id="main" tabindex="-1">${teacherContent()}${footer()}</main></div>`}
function teacherContent(){switch(view){case 'calendar':return RECORDS.renderCalendar();case 'ledger':return RECORDS.renderLedger();case 'behavior':return RECORDS.renderBehavior();case 'heatmap':return renderHeatmap();case 'relations':return renderRelations();case 'students':return renderStudents();case 'notes':return renderNotes();case 'settings':return renderSettings();default:return dashboard()}}
function recordHome(){
 const store=data.records||{},month=todayISO().slice(0,7),target=store.monthlyTarget===1?1:2;
 const observations=store.observations||[];
 const reached=data.students.filter(s=>observations.filter(n=>n.studentId===s.id&&n.confirmed&&n.date?.startsWith(month)).length>=target).length;
 const next=(store.events||[]).filter(e=>e.date>=todayISO()).sort((a,b)=>a.date.localeCompare(b.date))[0];
 return `<section class="rec-home-strip" aria-label="행사와 교사 기록"><div><strong>이달의 학급 기록</strong><p>${next?`다가오는 행사 ${esc(next.date)} · ${esc(next.title)}<br>`:''}${Number(month.slice(5))}월 우리 반 기록 목표 · 학생마다 ${target}회 · ${reached}/${data.students.length}명 기록 완료</p></div><div class="inline-actions"><button class="btn secondary small" data-action="nav" data-view="calendar">학사일정</button><button class="btn primary small" data-action="nav" data-view="ledger">월별 누가기록</button><button class="btn secondary small" data-action="nav" data-view="behavior">행발 초안</button></div></section>`
}
function dashboard(){const n=checked().length,care=careItems(),needs=care.length,bright=brightSpot();return `<section class="welcome" aria-labelledby="teacher-home-title"><div class="welcome-text"><span class="welcome-class">${icon('users',15)} ${esc(data.className)}</span><h1 id="teacher-home-title">오늘 우리 반의 마음</h1><p>${n ? `오늘 ${n}명이 마음 친구와 이야기를 나눴어요.` : '오늘의 첫 마음 대화를 기다리고 있어요.'}</p></div><div class="welcome-portrait">${animal('hamster',118)}<span class="hello-dots" aria-hidden="true">•••</span></div></section><section class="stat-grid" aria-label="학급 현황"><article class="stat-card"><div class="stat-top">마음을 나눈 학생 ${icon('chat',17)}</div><div class="stat-value">${n}<span>/ ${data.students.length}명</span></div><div class="stat-foot"><strong>${Math.round(n/(data.students.length||1)*100)}% 참여</strong> · ${data.students.length-n}명 기다리는 중</div></article><article class="stat-card"><div class="stat-top">우리 반 평균 기분 ${icon('sun',18)}</div><div class="stat-value">${avg()}<span>/ 5단계</span></div><div class="stat-foot">오늘 참여한 ${n}명의 직접 선택</div></article><article class="stat-card warning"><div class="stat-top">먼저 살펴볼 학생 ${icon('heart',17)}</div><div class="stat-value">${needs}<span>명</span></div><div class="stat-foot">작은 관심이 필요한 순간</div></article><article class="stat-card"><div class="stat-top">선생님이 남긴 관찰 메모 ${icon('leaf',17)}</div><div class="stat-value">${data.notes.length}<span>개</span></div><div class="stat-foot">직접 보고 들은 작은 발견</div></article></section>${recordHome()}<div class="dashboard-columns"><section class="panel"><div class="panel-head"><div><div class="panel-heading"><span class="heading-dot"></span><h2>오늘 먼저 살펴봐 주세요</h2><span class="number-badge">${needs}</span></div><p>판단보다 관심을, 짧은 대화부터 시작해요.</p></div><button class="link-btn" data-action="nav" data-view="students">전체 보기 ${icon('chevron',13)}</button></div><div class="care-list">${needs?care.map(careRow).join(''):`<div class="empty-state">${icon('check',28)}<h3>오늘의 관찰 신호를 모두 확인했어요.</h3><p>선생님의 관심이 아이들에게 이어집니다.</p></div>`}</div><div class="care-footer">${icon('shield',12)} 날짜와 기록을 함께 살펴보고, 선생님이 판단해 주세요.</div></section><div class="stack"><section class="panel"><div class="panel-head"><div><h2>오늘 우리 반 마음 날씨</h2><p>아이들이 직접 고른 오늘의 기분</p></div>${icon('sun',19)}</div>${moodOverview()}</section>${bright?`<div class="gentle-note"><span class="text-green">${icon('leaf',26)}</span><div><strong>기분 좋은 변화도 발견했어요</strong><p>${esc(bright.name)} 학생의 마음이 지난주보다 밝아졌어요.<br>“${esc(bright.quote)}”</p><button class="link-btn" data-action="detail" data-id="${bright.id}">이야기 살펴보기 ${icon('arrow',12)}</button></div></div>`:''}</div></div><section class="panel heatmap-panel"><div class="panel-head"><div><h2>마음결, 하루하루의 흐름</h2><p>최근 10일의 마음을 한눈에 살펴보세요.</p></div><button class="link-btn" data-action="nav" data-view="heatmap">${data.students.length}명 모두 보기 ${icon('chevron',13)}</button></div><div class="heatmap-wrap">${heatTable(data.students.slice(0,6),false)}<div class="between" style="margin-top:12px">${legend()}<span class="caption">셀을 누르면 기록을 볼 수 있어요</span></div></div></section>`}
function careRow(signal){const s=student(signal.studentId);return `<div class="care-row"><div class="care-avatar">${studentAvatar(s)}</div><div class="care-info"><div class="care-name"><strong>${esc(s.name)}</strong><span>${String(s.id).padStart(2,'0')}번</span><span class="chip ${signal.type==='help'?'rose':signal.type==='relation'?'sage':'sand'}">${signal.title}</span></div><p>${signal.detail}</p><p style="color:#a1aa95">“${esc(s.quote)}”</p></div><button class="icon-btn" data-action="detail" data-id="${s.id}" aria-label="${esc(s.name)} 상세 기록">${icon('chevron',17)}</button></div>`}
function moodOverview(){const n=checked().length;let total=0;const stops=[5,4,3,2,1].map(m=>{const count=checked().filter(s=>today(s)===m).length,start=total;total+=n?count/n*100:0;return `${moodColors[m]} ${start}% ${total}%`}).join(',');return `<div class="mood-overview"><div class="donut-area"><div class="donut" style="background:${n?`conic-gradient(${stops})`:'#edf0e7'}"><div class="donut-center"><strong>${n}<small style="display:inline;font-size:12px">명</small></strong><small>오늘 도착한 마음</small></div></div><div class="donut-key"><div><span>${checked().filter(s=>today(s)>=4).length}명</span> 괜찮거나 아주 좋아요</div><div><span>${checked().filter(s=>today(s)===3).length}명</span> 그냥 그래요</div><div><span>${checked().filter(s=>today(s)<=2).length}명</span> 조금 더 살펴봐요</div></div></div><div class="mood-bars">${[1,2,3,4,5].map(m=>{const count=checked().filter(s=>today(s)===m).length;return `<div class="mood-bar">${mood(m,27)}<span>${moodLabels[m]}</span><strong>${count}명</strong><div class="progress-track"><i style="width:${n?count/n*100:0}%;background:${moodColors[m]}"></i></div></div>`}).join('')}</div></div>`}
const WEEKDAYS=window.ClassGyeolData.weekdays;
const mean=list=>list.length?list.reduce((x,y)=>x+y,0)/list.length:null;
function studentStats(s){const first=mean(s.history.slice(0,3).filter(Boolean)),last=mean(s.history.slice(-3).filter(Boolean));return {avg:mean(s.history.filter(Boolean)),delta:first!=null&&last!=null?last-first:null}}
function heatRows(){let list=data.students.slice();if(heatFilter==='care'){const ids=new Set(careItems().map(c=>c.studentId));list=list.filter(s=>ids.has(s.id))}
 if(heatSort==='today')list.sort((x,y)=>(today(x)??9)-(today(y)??9)||x.id-y.id);
 if(heatSort==='change')list.sort((x,y)=>(studentStats(x).delta??9)-(studentStats(y).delta??9)||x.id-y.id);
 return list}
function deltaMark(d){if(d==null)return '<span class="hm-delta">–</span>';const r=Math.round(d*10)/10;return `<span class="hm-delta ${r<=-1?'down':r>=1?'up':''}"><i aria-hidden="true">${r>0?'▲':r<0?'▼':'–'}</i>${r>0?'+':r<0?'−':''}${Math.abs(r).toFixed(1)}</span>`}
function heatTable(list,full=true){
 const care=new Map(careItems().map(c=>[c.studentId,c])),col=i=>`${i===9?'today':''} ${i===5?'week-start':''}`;
 const head=days.map((d,i)=>`<th scope="col" class="hm-day ${col(i)}" data-c="${i}" aria-label="${d} ${WEEKDAYS[i]}요일"><span class="hm-wd">${WEEKDAYS[i]}</span><span class="hm-date">${i===9?'오늘':d.split('/')[1]}</span></th>`).join('');
 const classRow=full?`<tr class="hm-class"><th scope="row">반 평균</th>${days.map((d,i)=>{const v=data.students.map(s=>s.history[i]).filter(Boolean),m=mean(v);return `<td class="${col(i)}" data-c="${i}"><span class="hm-avg">${m?m.toFixed(1):'–'}</span></td>`}).join('')}<td class="hm-side"></td><td class="hm-side"></td></tr>`:'';
 const rows=list.map((s,r)=>{const st=studentStats(s),c=care.get(s.id);return `<tr data-r="${r}" style="--row:${Math.min(r,30)*12}"><th scope="row"><button class="hm-name" data-action="detail" data-id="${s.id}"><span class="hm-no">${String(s.id).padStart(2,'0')}</span><span class="hm-nm">${esc(s.name)}</span>${c?`<i class="hm-flag ${c.type==='help'?'help':''}" title="${esc(c.title)}"></i><span class="sr-only">${esc(c.title)}</span>`:''}</button></th>${s.history.map((m,i)=>`<td class="${col(i)} ${i%5===0?'w-first':''} ${i%5===4?'w-last':''}"><button class="hm-cell ${m?'':'empty'}" ${m?`data-m="${m}" style="--c:${moodColors[m]}"`:''} data-action="day-detail" data-id="${s.id}" data-day="${i}" data-r="${r}" data-c="${i}" aria-label="${esc(s.name)} ${days[i]} ${m?moodLabels[m]:'미참여'}">${m?`<span class="cell-num">${m}</span>`:''}</button></td>`).join('')}${full?`<td class="hm-side"><span class="hm-mean"><b>${st.avg?st.avg.toFixed(1):'–'}</b><i><u style="width:${st.avg?st.avg/5*100:0}%"></u></i></span></td><td class="hm-side">${deltaMark(st.delta)}</td>`:''}</tr>`}).join('');
 return `<table class="hm ${full?'full':'mini'} ${showValues?'show-values':''} ${introView==='heatmap'&&full?'intro':''}" ${heatLevel&&full?`data-level="${heatLevel}"`:''}><caption class="sr-only">학생별 최근 10개 등교일의 기분 기록. 1단계는 많이 힘들어, 5단계는 아주 좋아입니다.</caption><thead>${full?`<tr class="hm-weeks"><td></td><th colspan="5" scope="colgroup">${days[0]}부터</th><th colspan="5" scope="colgroup" class="week-start">${days[5]}부터</th><th scope="col" class="hm-side">10일 평균</th><th scope="col" class="hm-side" title="최근 3일 평균에서 처음 3일 평균을 뺀 값">변화</th></tr>`:''}<tr class="hm-days"><th scope="col" class="hm-corner">학생</th>${head}${full?'<td class="hm-side"></td><td class="hm-side"></td>':''}</tr></thead><tbody>${classRow}${rows||`<tr><td colspan="13"><div class="empty-state"><p>조건에 맞는 학생이 없어요.</p></div></td></tr>`}</tbody></table>`}
function heatLegend(){return `<div class="hm-legend" role="group" aria-label="기분 단계 하나만 골라 보기">${[1,2,3,4,5].map(n=>`<button type="button" data-action="heat-level" data-level="${n}" aria-pressed="${heatLevel===n}"><i class="hm-swatch" data-m="${n}" style="--c:${moodColors[n]}"></i>${moodLabels[n]}</button>`).join('')}<span class="hm-legend-static"><i class="hm-swatch empty"></i>미참여</span></div>`}
const threadColors=['','#b9584a','#e59f85','#c9c7bb','#7cc2ab','#2f8a78'];
function flowLayout(){
 const W=1000,left=128,right=74,top=58,pitch=5.6,weekGap=26;
 const xs=days.map((d,i)=>left+12+(W-left-right-24-weekGap)*(i/9)+(i>=5?weekGap:0));
 const order=[];
 for(let d=0;d<days.length;d++){const lv={1:[],2:[],3:[],4:[],5:[]};
  const from=id=>{for(let k=d-1;k>=0;k--){const m=student(id).history[k];if(m)return (5-m)*1000+order[k][m].indexOf(id)}return 9000+id};
  data.students.forEach(s=>{const m=s.history[d];if(m)lv[m].push(s.id)});
  for(const m of [1,2,3,4,5])lv[m].sort((x,y)=>from(x)-from(y));
  order.push(lv)}
 const band={};let y=top;
 for(const m of [5,4,3,2,1]){const most=Math.max(1,...order.map(o=>o[m].length)),h=Math.max(34,most*pitch+22);band[m]={y,h,mid:y+h/2};y+=h+8}
 const pos={};data.students.forEach(s=>pos[s.id]=s.history.map((m,d)=>{if(!m)return null;const list=order[d][m];return band[m].mid+(list.indexOf(s.id)-(list.length-1)/2)*pitch}));
 return {W,H:y+6,left,right,xs,band,pos,order,pitch,half:10}}
function flowPath(id,L){const ys=L.pos[id],h=L.half,f=n=>n.toFixed(1);let d='',pen=false;
 for(let i=0;i<ys.length;i++){const y=ys[i];if(y==null){pen=false;continue}const x=L.xs[i];
  if(!pen){d+=`M${f(x-h)} ${f(y)}`;pen=true}else{const px=L.xs[i-1]+h,py=ys[i-1],mx=(px+x-h)/2;d+=`C${f(mx)} ${f(py)} ${f(mx)} ${f(y)} ${f(x-h)} ${f(y)}`}
  d+=`L${f(x+h)} ${f(y)}`}
 return d}
function flowChart(){
 const L=flowL=flowLayout(),care=new Set(careItems().map(c=>c.studentId)),x0=L.xs[0]-L.half,x1=L.xs[9]+L.half,pct=x=>((x-x0)/(x1-x0)*100).toFixed(2);
 const grads=data.students.map(s=>`<linearGradient id="flow-g${s.id}" gradientUnits="userSpaceOnUse" x1="${x0}" x2="${x1}" y1="0" y2="0">${s.history.map((m,i)=>m?`<stop offset="${pct(L.xs[i]-L.half)}%" stop-color="${threadColors[m]}"/><stop offset="${pct(L.xs[i]+L.half)}%" stop-color="${threadColors[m]}"/>`:'').join('')}</linearGradient>`).join('');
 const bands=[5,4,3,2,1].map(m=>{const b=L.band[m],n=L.order[9][m].length;return `<rect class="flow-band" x="${L.left}" y="${b.y}" width="${L.W-L.left-L.right}" height="${b.h}" rx="10" fill="${moodColors[m]}"/>${mood(m,22).replace('<svg ',`<svg x="6" y="${b.mid-11}" `)}<text class="flow-level" x="36" y="${b.mid+(n?-2:4)}">${moodLabels[m]}</text><text class="flow-count" x="36" y="${b.mid+14}">${n?`오늘 ${n}명`:''}</text>`}).join('');
 let lastY=-99;const tags=data.students.filter(s=>care.has(s.id)&&L.pos[s.id][9]!=null).sort((x,y)=>L.pos[x.id][9]-L.pos[y.id][9]).map(s=>{const y=Math.max(L.pos[s.id][9]+4,lastY+15);lastY=y;return `<text class="flow-tag" x="${L.xs[9]+L.half+9}" y="${y.toFixed(1)}">${esc(s.name)}</text>`}).join('');
 const heads=days.map((d,i)=>`<g class="flow-day ${i===9?'today':''}" data-d="${i}"><text class="wd" x="${L.xs[i]}" y="18" text-anchor="middle">${WEEKDAYS[i]}</text><text class="dt" x="${L.xs[i]}" y="36" text-anchor="middle">${i===9?'오늘':d.split('/')[1]}</text><line x1="${L.xs[i]}" x2="${L.xs[i]}" y1="${L.band[5].y}" y2="${L.H-6}"/></g>`).join('');
 const threads=data.students.map((s,o)=>`<path class="flow-thread ${care.has(s.id)?'care':heatFilter==='care'?'mute':''}" data-id="${s.id}" style="--o:${o}" pathLength="1" stroke="url(#flow-g${s.id})" d="${flowPath(s.id,L)}"/>`).join('');
 return `<svg class="flow-svg ${introView==='heatmap'?'intro':''}" viewBox="0 0 ${L.W} ${L.H}" tabindex="0" role="img" aria-label="학생 ${data.students.length}명의 열흘 기분 흐름. 위쪽 띠일수록 기분이 좋은 날입니다. 방향키로 학생과 날짜를 옮기고 Enter로 기록을 엽니다. 같은 내용을 표 보기에서도 볼 수 있습니다."><defs>${grads}</defs><rect class="flow-today" x="${L.xs[9]-24}" y="2" width="48" height="${L.H-4}" rx="12"/>${bands}${heads}<g class="flow-threads">${threads}</g><g class="flow-tags" aria-hidden="true">${tags}</g><g class="flow-focus" aria-hidden="true"><path class="flow-case"/><path class="flow-top"/>${days.map(()=>'<circle class="flow-dot" r="5"/>').join('')}<text class="flow-name"></text></g></svg>`}
function renderHeatmap(){const table=heatView==='table',list=heatRows(),careCount=careItems().length;
 return `${pageHeading('마음결 히트맵','하루의 점수보다, 이어지는 마음의 흐름을 살펴보세요.')}<div class="toolbar"><div class="flex gap8" style="flex-wrap:wrap"><div class="segmented" role="group" aria-label="보기 방식">${[['table','표'],['flow','흐름으로 보기']].map(([id,label])=>`<button data-action="heat-view" data-filter="${id}" class="${heatView===id?'active':''}" aria-pressed="${heatView===id}">${label}</button>`).join('')}</div><div class="segmented" role="group" aria-label="학생 범위">${[['all',`전체 ${data.students.length}명`],['care',`살펴볼 학생 ${careCount}`]].map(([id,label])=>`<button data-action="heat-filter" data-filter="${id}" class="${heatFilter===id?'active':''}" aria-pressed="${heatFilter===id}">${label}</button>`).join('')}</div>${table?`<div class="segmented" role="group" aria-label="정렬">${[['number','번호순'],['today','오늘 기분 낮은 순'],['change','내려간 순']].map(([id,label])=>`<button data-action="heat-sort" data-filter="${id}" class="${heatSort===id?'active':''}" aria-pressed="${heatSort===id}">${label}</button>`).join('')}</div>`:''}</div><div class="flex gap16">${table?`<label class="check-label"><input type="checkbox" id="show-values" ${showValues?'checked':''}> 숫자로 보기</label>`:''}<button class="btn secondary small" data-action="export">${icon('download',14)} 기록 내보내기</button></div></div>${table?`<section class="panel hm-panel"><div class="panel-head"><div><h2>${esc(data.className)}의 열흘</h2><p>${days[0]}부터 ${days[9]}까지 · 날짜별 학생 기록</p></div>${heatLegend()}</div><div class="hm-wrap">${heatTable(list,true)}</div><p class="hm-note">칸에 마우스를 올리면 그날의 기록이 보이고, 누르면 학생 기록이 열려요. 점이 찍힌 칸은 힘들었던 날이에요. 변화는 최근 3일 평균에서 처음 3일 평균을 뺀 값이에요.</p></section>`:`<section class="panel flow-panel"><div class="panel-head"><div><h2>${esc(data.className)}의 열흘</h2><p>한 줄이 한 학생이에요. 줄이 위로 흐르면 기분이 좋아진 날, 아래로 흐르면 힘들어진 날이에요.</p></div></div><div class="flow-wrap">${flowChart()}</div><p class="hm-note">굵은 줄은 먼저 살펴볼 학생이에요. 줄 가까이 마우스를 가져가면 그 학생의 열흘이 떠오르고, 누르면 기록이 열려요. 끊어진 곳은 체크인하지 않은 날이에요.</p></section>`}`}
function filteredStudents(){return data.students.filter(s=>(studentFilter==='all'||studentFilter==='pending'&&!today(s)||studentFilter==='care'&&careItems().some(x=>x.studentId===s.id))&&s.name.includes(search.trim()))}
function renderStudents(){return `${pageHeading('우리 반 학생','한 명 한 명의 이야기가 우리 반의 이야기가 됩니다.')}<div class="toolbar"><div class="segmented" aria-label="학생 목록 필터">${[['all',`전체 ${data.students.length}명`],['care',`살펴볼 학생 ${careItems().length}`],['pending',`미참여 ${data.students.length-checked().length}`]].map(([id,label])=>`<button data-action="student-filter" data-filter="${id}" class="${studentFilter===id?'active':''}" aria-pressed="${studentFilter===id}">${label}</button>`).join('')}</div><label class="search-field">${icon('search',16)}<input id="student-search" type="search" placeholder="학생 이름으로 찾기" value="${esc(search)}" aria-label="학생 이름 검색"></label></div><div class="student-grid" id="student-grid">${studentCards()}</div>`}
function studentCards(){const list=filteredStudents(),care=careItems();return list.length?list.map(s=>`<button class="student-card" data-action="detail" data-id="${s.id}"><div class="between"><div class="flex gap12">${studentAvatar(s,s.id%2?'':'sage')}<div><h3>${esc(s.name)}</h3><span class="number">${String(s.id).padStart(2,'0')}번</span></div></div>${today(s)?mood(today(s),33):`<span class="chip gray">미참여</span>`}</div><div class="mini-chart" aria-hidden="true">${s.history.map(m=>`<span style="height:${m?m/5*100:9}%;background:${m?moodColors[m]:'#edf0e5'}"></span>`).join('')}</div><div class="student-card-bottom"><span>${today(s)?`${topicOf(s).topic} · ${s.emotion}`:'아직 오늘의 이야기를 기다려요'}</span>${care.some(x=>x.studentId===s.id&&x.type==='help')?'<span class="chip rose">도움 표현</span>':care.some(x=>x.studentId===s.id)?'<span class="chip sand">관찰 신호</span>':icon('chevron',13)}</div></button>`).join(''):`<div class="panel empty-state">${icon('search',28)}<h3>해당하는 학생이 없어요.</h3><p>이름이나 필터를 다시 확인해 주세요.</p></div>`}
function renderNotes(){return `${pageHeading('관찰 메모','직접 보고 들은 구체적인 장면을 남겨요.',`<button class="btn primary" data-action="new-note">${icon('plus',16)} 관찰 기록 남기기</button>`)}<section class="panel"><div class="panel-head"><h2>우리 반 관찰 메모</h2><span class="number-badge">${data.notes.length}</span></div><div class="note-list">${data.notes.length?data.notes.map(n=>{const s=student(n.studentId);if(!s)return '';return `<article class="note-row">${studentAvatar(s)}<div class="note-body"><div class="between"><button data-action="detail" data-id="${s.id}" style="font-weight:600">${esc(s.name)}</button><span class="caption">${esc(n.date)}</span></div><p>${esc(n.text)}</p><div class="inline-actions" style="margin-top:11px"><button class="link-btn" data-action="edit-note" data-id="${esc(n.id)}">기록 수정 ${icon('chevron',12)}</button><button class="link-btn danger-link" data-action="delete-note-confirm" data-id="${esc(n.id)}">삭제</button></div></div></article>`}).join(''):`<div class="empty-state">${icon('note',28)}<h3>아직 기록이 없어요.</h3><p>오늘 발견한 작은 변화부터 남겨 보세요.</p></div>`}</div></section>`}

// 대화에서 같은 반 친구 이름이 나온 문장. 교사가 확인하기 전에는 'pending'으로 둡니다.
function relationStories(){
 const names=data.students.map(s=>s.id+':'+s.name).join('|');
 if(!relMemo||relMemo.ref!==data.checkins||relMemo.len!==data.checkins.length||relMemo.names!==names)relMemo={ref:data.checkins,len:data.checkins.length,names,list:REL?REL.find(data.checkins,data.students):[]};
 const decided=new Map((data.relations||[]).map(x=>[x.id,x.type]));
 return relMemo.list.map(m=>({...m,status:decided.get(m.id)||'pending'}));
}
function renderRelations(){
 const stories=relationStories(),waiting=stories.filter(r=>r.status==='pending').length,removed=stories.filter(r=>r.status==='hidden').length;
 if(relationFilter==='hidden'&&!removed)relationFilter='all';
 const review=relationFilter==='pending'||relationFilter==='hidden';
 // 교사가 확인한 이야기만 관계로 그립니다. 확인 전·뺀 이야기는 각자의 탭에서만 보입니다.
 const shown=stories.filter(r=>review?r.status===relationFilter:(r.status==='positive'||r.status==='conflict')&&(relationFilter==='all'||r.status===relationFilter)).map(r=>({...r,type:review?relationFilter==='hidden'?'removed':'pending':r.status}));
 // 지도에는 방향·종류마다 선 하나, 목록에는 그 선을 이루는 이야기를 모두 보여 줍니다.
 const lines=new Map();
 for(const r of shown){const key=r.a+'>'+r.b+':'+r.type;let line=lines.get(key);if(!line){line={a:r.a,b:r.b,type:r.type,count:0,date:'',text:'',k:lines.size};lines.set(key,line)}line.count++;if(r.date>=line.date){line.date=r.date;line.text=r.text}r.k=line.k}
 relationships=[...lines.values()];for(const r of shown)r.count=relationships[r.k].count;
 const byType=relationships;
 const filtered=shown.filter(r=>!relationStudent||r.a===relationStudent||r.b===relationStudent);
 const N=data.students.length,[GW,GH]=window.innerWidth<=700?[460,560]:[760,600];
 const linked=new Set();filtered.forEach(r=>{linked.add(r.a);linked.add(r.b)});
 const focus=relationStudent?student(relationStudent):null;
 const short=s=>esc(s.name.slice(1)),count=(list,type)=>list.filter(r=>r.type===type).length,no=s=>String(s.id).padStart(2,'0');
 const reviewLabel=relationFilter==='hidden'?'뺀 이야기':'확인 전 이야기';
 const edge=r=>{const on=!relationStudent||r.a===relationStudent||r.b===relationStudent;return `<g class="rel-edge ${r.type} ${on?relationStudent?'focus':'':'faded'}" data-edge="${r.k}" data-a="${r.a}" data-b="${r.b}"><path class="vis"/><path class="hit"/></g>`};
 const spark=r=>r.type==='positive'&&(!relationStudent||r.a===relationStudent||r.b===relationStudent)?`<circle class="rel-spark ${relationStudent?'on':''}" data-edge="${r.k}" r="2.6"/>`:'';
 const cls=s=>`${relationStudent===s.id?'selected':''} ${relationStudent&&relationStudent!==s.id&&!linked.has(s.id)?'dim':''}`;
 const seat=s=>{const m=today(s);return `<g class="rel-seat ${cls(s)}" data-id="${s.id}"><polygon class="rel-tile" ${m?`style="fill:${moodColors[m]}"`:''}/><ellipse class="rel-shadow"/><line class="rel-stem"/><text class="rel-no" text-anchor="middle">${no(s)}</text></g>`};
 const node=s=>{const m=today(s),mine=shown.filter(r=>r.a===s.id||r.b===s.id);
  return `<g class="rel-node ${cls(s)}" data-id="${s.id}" data-mood="${m?esc(moodLabels[m]):'미참여'}" data-m="${m||0}" data-counts="${review?`${reviewLabel} ${mine.length}`:`함께한 이야기 ${count(mine,'positive')} · 갈등 이야기 ${count(mine,'conflict')}`}" tabindex="0" role="button" aria-label="${no(s)}번 ${esc(s.name)}, 오늘 ${m?esc(moodLabels[m]):'미참여'}, 이야기 ${mine.length}건" aria-pressed="${relationStudent===s.id}"><circle class="ring ${m?'':'absent'}" r="25" ${m?`style="stroke:${moodColors[m]}"`:''}/><text y="5" text-anchor="middle">${short(s)}</text></g>`};
 const act=(r,type,label,on)=>`<button type="button" class="rel-act ${on?'suggest':''}" data-action="relation-set" data-rel="${esc(r.id)}" data-type="${type}">${label}</button>`;
 const acts=r=>r.status==='pending'?act(r,'positive','함께한 이야기',r.guess==='positive')+act(r,'conflict','갈등 이야기',r.guess==='conflict')+act(r,'hidden','지도에서 빼기'):r.status==='hidden'?act(r,'','다시 확인하기'):act(r,r.status==='positive'?'conflict':'positive',r.status==='positive'?'갈등 이야기로 바꾸기':'함께한 이야기로 바꾸기')+act(r,'','확인 취소')+act(r,'hidden','지도에서 빼기');
 const tags=r=>(r.status==='conflict'?`<em>갈등 ${r.count}회</em>`:'')+(r.status==='pending'&&r.guess?`<em class="hint">${r.guess==='conflict'?'갈등 낱말':'함께 낱말'}</em>`:'')+(r.flagged?'<em>도움 요청 대화</em>':'')+(r.shared>1?`<em class="hint">같은 이름 ${r.shared}명</em>`:'');
 const row=r=>{const a=student(r.a),b=student(r.b);return `<div class="rel-item"><button type="button" class="rel-row ${r.type}" data-action="detail" data-id="${r.a}" data-edge="${r.k}" aria-label="${esc(a.name)}의 이야기: ${esc(r.text)} 기록 열기"><span class="rel-row-head"><i class="rel-key ${r.type}"></i><strong>${short(a)}<span aria-hidden="true"> → </span>${short(b)}</strong>${tags(r)}<time>${r.date}</time></span><span class="rel-row-text">${esc(r.text)}</span></button><div class="rel-acts" role="group" aria-label="${short(a)}의 이야기 확인">${acts(r)}</div></div>`};
 const empty=!stories.length?'아직 대화에서 같은 반 친구 이름이 나온 이야기가 없어요.':!review&&waiting&&!stories.some(r=>r.status==='positive'||r.status==='conflict')?`확인 전 이야기 ${waiting}건이 있어요. 확인한 이야기만 지도에 그려요.</p><p><button type="button" class="btn secondary small" data-action="relation-filter" data-filter="pending">확인 전 이야기 보기</button>`:'이 조건에 맞는 이야기가 없어요.';
 const list=filtered.slice().sort((x,y)=>y.date.localeCompare(x.date)).map(row).join('')||`<div class="empty-state"><p>${empty}</p></div>`;
 const tabs=[['all','모든 이야기'],['positive','함께한 이야기'],['conflict','갈등 이야기'],['pending',`확인 전 ${waiting}`]];if(removed)tabs.push(['hidden',`뺀 이야기 ${removed}`]);
 const tool=(action,dir,label,body)=>`<button type="button" data-action="${action}" ${dir?`data-dir="${dir}"`:''} aria-label="${label}" title="${label}">${body}</button>`,glyph=d=>`<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
 return `${pageHeading('관계결 지도','아이들의 이야기 속에서 발견한 연결을 살펴보세요.')}<div class="toolbar"><div class="segmented">${tabs.map(([id,label])=>`<button data-action="relation-filter" data-filter="${id}" class="${relationFilter===id?'active':''}" aria-pressed="${relationFilter===id}">${label}</button>`).join('')}</div>${relationStudent||relationFilter!=='all'?`<button class="btn secondary small" data-action="relation-reset">${icon('close',13)} ${focus?esc(focus.name)+' 선택 해제':'필터 해제'}</button>`:''}</div><p class="rel-note">대화에서 같은 반 친구 이름이 나온 문장을 찾아 보여 줘요. 한 학생의 말만 담긴 것이라, 선생님이 확인한 이야기만 지도에 선으로 그려요.</p><div class="relation-layout"><section class="panel network-panel rel-panel"><div class="rel-head"><h2>${focus?esc(focus.name)+'의 이야기':review?reviewLabel:'우리 반의 연결'}</h2><div class="rel-keys">${review?`<span><i class="rel-key pending"></i>${reviewLabel} ${filtered.length}</span>`:`<span><i class="rel-key positive"></i>함께한 이야기 ${count(filtered,'positive')}</span><span><i class="rel-key conflict"></i>갈등 이야기 ${count(filtered,'conflict')}</span>`}</div></div><div class="rel-stage"><svg class="network-svg rel-svg graph scene" viewBox="0 0 ${GW} ${GH}" role="group" aria-label="${N}명을 번호순으로 놓은 3차원 관계 지도. 학생을 선택하면 관련 이야기를 확인할 수 있습니다. 같은 내용이 옆의 이야기 목록에 있습니다."><defs><marker id="rel-arrow-positive" viewBox="0 0 8 8" refX="5" refY="4" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse"><path d="M1 1 7 4 1 7Z" fill="#4f9580"/></marker><marker id="rel-arrow-conflict" viewBox="0 0 8 8" refX="5" refY="4" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse"><path d="M1 1 7 4 1 7Z" fill="#c2714f"/></marker><marker id="rel-arrow-pending" viewBox="0 0 8 8" refX="5" refY="4" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse"><path d="M1 1 7 4 1 7Z" fill="#8b958c"/></marker><linearGradient id="rel-floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f1f4ec"/><stop offset="1" stop-color="#e6ebdf"/></linearGradient></defs><rect class="rel-ground" width="${GW}" height="${GH}" fill="transparent"/><polygon class="rel-plane"/><g class="rel-seats">${data.students.map(seat).join('')}</g><g class="rel-edges">${byType.map(edge).join('')}</g><g class="rel-sparks">${byType.map(spark).join('')}</g><g class="rel-nodes">${data.students.map(node).join('')}</g></svg><div class="rel-tools" role="group" aria-label="지도 돌리기와 확대">${tool('graph-turn','-1','왼쪽으로 돌리기',glyph('<path d="M4 12a8 8 0 1 0 3-6.2"/><path d="M3 4v5h5"/>'))}${tool('graph-turn','1','오른쪽으로 돌리기',glyph('<path d="M20 12a8 8 0 1 1-3-6.2"/><path d="M21 4v5h-5"/>'))}${tool('graph-zoom','1','확대',icon('plus',15))}${tool('graph-zoom','-1','축소',glyph('<path d="M5 12h14"/>'))}<button type="button" data-action="graph-reset" class="wide">처음 각도</button></div></div><div class="rel-foot"><span class="rel-ring-key">고리와 바닥 색은 오늘 기분 ${[1,2,3,4,5].map(n=>`<i style="border-color:${moodColors[n]}" title="${moodLabels[n]}"></i>`).join('')}<i class="absent" title="미참여"></i></span><span>번호순으로 한 줄에 여섯 명씩 놓았어요. 끌어서 돌려 보고, 학생에 마우스를 올리면 이어진 친구와 이야기한 방향이 보여요.</span></div></section><section class="panel relation-side"><div class="panel-head"><div><h2>${focus?esc(focus.name)+'의 이야기':'이야기 목록'}</h2><p>누르면 이야기한 학생의 기록이 열려요</p></div><span class="number-badge">${filtered.length}</span></div><div class="rel-list relation-scroll">${list}</div></section></div><section class="panel relation-full" style="margin-top:20px"><div class="panel-head"><h2>이야기 목록</h2><span class="caption">${filtered.length}건</span></div><div class="rel-list">${list}</div></section>`}
function renderSettings(){return `${pageHeading('우리 반 설정','학급 정보, 학생 접속과 서버 보관을 관리해요.')}<div class="settings-grid"><section class="panel"><div class="panel-head"><h2>학급 기본 정보</h2></div><form class="settings-body" id="settings-form"><div class="form-field"><label for="class-name">학급 이름</label><input id="class-name" name="className" value="${esc(data.className)}" maxlength="30" required></div><div class="form-field"><label for="teacher-name">선생님 이름</label><input id="teacher-name" name="teacher" value="${esc(data.teacher)}" maxlength="20" required></div><div class="settings-line"><span>학생 수</span><strong>${data.students.length}명</strong></div><div class="settings-line"><span>학년도</span><strong>${PILOT.classroom.academicYear}학년도</strong></div><button class="btn primary" style="margin-top:20px" type="submit">변경 사항 저장</button></form></section><section class="panel"><div class="panel-head"><h2>접속과 서버 보관</h2></div><div class="settings-body"><div class="intro-box">교사는 등록된 구글 계정으로, 학생은 각자의 개인 코드로 접속해요. 기록은 서버에 저장하며, 저장소의 백업·복구 상태를 확인할 수 있어요.</div><div class="settings-line"><span>교사 계정</span><strong>${esc(PILOT.user.email)}</strong></div><div class="settings-line"><span>AI 대화</span><strong>${AI.state.live?'사용 가능 · '+esc(AI.state.model):'연결 전 · 준비된 질문으로 대화'}</strong></div><p class="caption">AI 연결 전에는 주제별로 미리 준비한 질문으로 마음 대화를 나눠요.</p><div class="inline-actions" style="margin-top:22px"><button class="btn primary" data-pilot="manage">학생 코드 · 보관 안내</button><button class="btn secondary" data-action="export">${icon('download',15)} 기분 기록 CSV</button></div></div></section></div>`}

function render(){renderId++;hideTip();const key=!overlays.innerHTML&&root.contains(document.activeElement)?focusKey(document.activeElement):'';root.innerHTML=studentMode?studentShell():teacherShell();window.ClassGyeolCharacters.sync();if(studentMode&&stage===2)scrollChat();const intro=introView;introView='';mountGraph(intro==='relations');if(key){try{root.querySelector(key)?.focus?.({preventScroll:true})}catch{}}
 document.title=`${studentMode?'학생 마음 대화':navItems.find(n=>n[0]===view)?.[2]||'학급 설정'} · 클래스결`;
 if(!AI.state.demo&&location.hash!==stateHash()){try{if(location.hash)location.hash=stateHash();else history.replaceState(null,'',stateHash())}catch{}}}
function applyHash(){const h=location.hash.replace(/^#\/?/,'');if(IS_STUDENT){studentMode=true;return true}studentMode=false;if(VIEWS.includes(h)){view=h;return true}return false}

function voiceCredit(){
 if(!AI.state.typecast||stage<1)return '';
 const actor=voiceSession?.actor(currentTopic.id);
 return `<p class="caption">이 콘텐츠는 인공지능 가상 연기자 서비스, <a href="https://typecast.ai/kr/" target="_blank" rel="noopener noreferrer">타입캐스트</a>를 활용하여 제작되었습니다.${actor?' 출연 '+esc(actor):''}</p>`;
}
function studentShell(){return `<div class="student-shell"><header class="student-topbar"><div class="brand">${brand}<div><div class="brand-name">클래스결</div></div></div><div class="student-context"><button class="motion-toggle" data-motion-toggle></button><span>${esc(data.className)}</span><span class="student-flow-label">${AI.state.prepared?'예시 마음 대화':AI.state.live?'AI 마음 대화':'질문으로 나누는 대화'}</span><button class="btn secondary small" data-pilot="logout">로그아웃</button></div></header><main class="student-container" id="main" tabindex="-1"><nav class="student-progress" aria-label="마음 대화 진행 단계">${['친구 고르기','기분 고르기','마음 대화','마무리'].map((s,i)=>`${i?'<span class="step-line"></span>':''}<span class="step ${stage===i?'active':''}" ${stage===i?'aria-current="step"':''}><span>${stage>i?icon('check',12):i+1}</span>${s}</span>`).join('')}</nav>${stage===0?studentTopics():stage===1?studentMood():stage===2?studentChat():studentComplete()}${voiceCredit()}<p class="student-disclosure">${icon('shield',14)} 여기서 나눈 이야기는 담임 선생님이 너를 돕기 위해 함께 봐요.<br> 학교에서 한 일은 선생님이 읽고 관찰 기록을 작성할 때 참고할 수 있어요.</p></main></div>`}
function studentTopics(){
 const name=student(currentStudent).name;
 const familiar=name.length>1?name.slice(1):name;
 const calling=(name.charCodeAt(name.length-1)-44032)%28?'아':'야';
 return `<header class="student-heading"><h1>${esc(familiar)}${calling}, 오늘은 누구와 이야기할까?</h1>
 <p>마음에 드는 친구를 골라 봐. 어떤 말부터 꺼내도 괜찮아.</p></header>
 <div class="topic-grid">${topics.map(t=>`<button class="topic-card" style="--topic-bg:${t.color}" data-action="topic" data-topic="${t.id}">
 <span class="topic-portrait">${animal(t.id,132,false)}</span><span class="topic-info"><b>${t.name}</b><span>${t.topic}</span></span></button>`).join('')}</div>
 ${RECORDS.studentEventPicker(currentStudent)}
 <a class="character-gallery-link" href="./characters.html">${icon('users',16)} 마음 친구들 더 알아보기</a>`;
}
function studentMood(){return `<div class="mood-choice-layout"><div class="character-speech">${animal(currentTopic.id,155)}<h2>안녕! 나는 ${currentTopic.name}야.</h2><p>이야기하기 전에, 지금 네 마음은 어때?</p>${voiceSession?`<button class="link-btn voice-preview" type="button" data-action="voice-preview" aria-pressed="${previewing}">${icon(previewing?'stop':'volume',15)} ${previewing?'미리 듣기 멈추기':'목소리 미리 듣기'}</button>`:''}</div><div class="mood-choices" role="group" aria-label="오늘의 기분 선택">${[1,2,3,4,5].map(m=>`<button class="mood-choice ${selectedMood===m?'selected':''}" data-action="mood" data-mood="${m}" aria-pressed="${selectedMood===m}">${mood(m,56)}<span>${moodLabels[m]}</span></button>`).join('')}</div><div class="chat-mode-choices">
 <button class="btn primary" data-action="start-voice" ${!selectedMood||!voiceSession||voiceSession.availability()?'disabled':''}>${icon('mic',18)} 목소리로 대화하기</button>
 <button class="btn secondary" data-action="start-chat" ${!selectedMood?'disabled':''}>${icon('chat',17)} 글로 대화하기</button></div>
 <p class="voice-mode-help">${esc(voiceSession?.availability() || (AI.state.typecast?`네 목소리는 이 기기에서 글자로 바뀌어. ${AI.state.provider||'AI'}가 대화를 읽고, 타입캐스트가 친구의 답을 읽어 줘. 처음에 음성 인식 파일(약 64MB)을 불러와.`:AI.state.localSynthesis?`목소리는 이 기기에서 글자로 바뀌고, ${AI.state.provider||'AI'}가 대화를 읽고 답해. 처음에는 듣기와 말하기 파일(약 180MB)을 불러와.`:AI.state.voice?'마이크로 말하면 연결된 AI 음성 서비스가 말을 알아듣고 친구가 답해.':'처음 한 번 한국어 음성 인식 파일(약 64MB)을 불러와. 네 목소리는 이 기기에서 글자로 바뀌어.'))}</p><button class="link-btn" style="margin-top:14px" data-action="back-topics">${icon('back',13)} 다른 이야기 고르기</button></div>`}
function suggestedReplies(){
 if(!replyCount)return currentTopic.replies[0];
 if(AI.state.live&&!AI.state.prepared)return [];
 if(replyCount===3)return ['조금 더 이야기할래','그냥 들어 줘'];
 return [];
}
function voicePanel(limit){
 if(!voiceSession)return '';
 const {active,phase,message}=voiceSession;
 const disabled=waiting||recState!=='idle'||limit||!!voiceSession.availability();
 if(!active&&limit)return '';
 return `<section class="voice-panel ${active?'active':''}" aria-label="음성 대화" data-phase="${phase}">
 <div class="voice-state"><span class="voice-symbol">${icon(phase==='speaking'?'volume':'mic',19)}</span>
 <span role="status">${esc(message||(active?'음성 대화 중':voiceSession.availability()||'목소리로도 이야기할 수 있어.'))}</span></div>
 <div class="voice-actions">${active?`${phase==='speaking'&&!limit?'<button data-action="voice-interrupt">내가 말할게</button>':''}
 ${phase==='listening'&&voiceSession.heard?'<button data-action="voice-send">다 말했어</button>':''}<button data-action="voice-stop">음성 끄기</button>`:`<button data-action="voice-start" ${disabled?'disabled':''}>음성 대화 켜기</button>`}</div></section>`;
}
function studentChat(){const readAloud=AI.state.typecast?typecastReadAloud:voiceOn,live=AI.state.live,voice=AI.state.voice,userTurns=chat.filter(m=>m.role==='user').length,limit=userTurns>=TURN_LIMIT,mic=voice&&AI.canRecord(),talking=!!voiceSession?.active,suggestions=suggestedReplies();return `<div class="chat-shell ${voiceSession?.phase==='speaking'?'is-speaking':''}"><div class="chat-head"><div class="chat-character">${animal(currentTopic.id,46)}<div><strong>${currentTopic.name}와 마음 나누기</strong><small>${currentTopic.topic} · ${live?'AI 대화':'미리 준비한 질문'}<span class="speaking-dots" aria-hidden="true"><i></i><i></i><i></i></span></small></div></div><div class="chat-head-actions">${(voice||AI.state.typecast)&&!talking?`<button type="button" class="voice-toggle" data-action="voice-toggle" aria-pressed="${readAloud}">${icon(readAloud?'volume':'mute',15)} ${readAloud?'목소리 켜짐':'목소리 꺼짐'}</button>`:''}<span class="chip sage">${mood(selectedMood,19)} ${moodLabels[selectedMood]}</span></div></div><div class="chat-messages" id="messages" role="log" aria-label="대화 내용" aria-live="polite">${chat.map(m=>m.role==='meta'?`<div class="message mini">${esc(m.text)}</div>`:`<div class="message ${m.role==='user'?'user':''}">${m.role==='assistant'?animal(currentTopic.id,37,false):''}<div class="bubble">${esc(m.text)}</div></div>`).join('')}${waiting?`<div class="message"><span class="bubble loading-dots">이야기를 읽고 있어…</span></div>`:''}</div>${replyError?`<div class="notice-row" role="status"><div><p>${esc(replyError)}</p><button type="button" class="btn soft small" data-action="retry-chat">같은 말로 다시 보내기</button></div></div>`:chatBlocked?`<div class="notice-row" style="margin:0 16px 16px"><div><strong>가까운 선생님이나 믿을 수 있는 어른에게 직접 이야기해 줘.</strong><p>선생님이 기록을 확인할 수 있어. 지금 바로 가까운 어른에게 직접 이야기해 줘.</p></div></div>`:limit?`<div class="notice-row" style="margin:0 16px 16px"><div><strong>오늘 이야기를 많이 나눴어.</strong><p>아래 ‘오늘 대화 마치기’를 눌러 마무리해 줘. 내일 또 만나자.</p></div></div>`:talking?'':`<form class="chat-form" id="chat-form">${mic?`<button type="button" class="mic-btn ${recState}" data-action="mic" aria-label="${recState==='rec'?'말하기 끝내기':'말로 이야기하기'}" aria-pressed="${recState==='rec'}" ${waiting||recState==='busy'?'disabled':''}>${icon(recState==='rec'?'stop':'mic',19)}</button>`:''}<label class="sr-only" for="chat-input">하고 싶은 이야기</label><input id="chat-input" name="message" maxlength="500" placeholder="${recState==='rec'?'듣고 있어… 다 말했으면 버튼을 다시 눌러 줘':recState==='busy'?'글자로 바꾸는 중…':mic?'글자로 쓰거나 마이크를 눌러 말해 줘…':'천천히 네 이야기를 들려줘…'}" autocomplete="off" ${waiting||recState!=='idle'?'disabled':''} required><button type="submit" aria-label="메시지 보내기" ${waiting||recState!=='idle'?'disabled':''}>${icon('send',19)}</button></form>${suggestions.length?`<div class="suggested-replies">${suggestions.map(s=>`<button data-action="quick-reply" data-text="${esc(s)}" ${waiting||recState!=='idle'?'disabled':''}>${esc(s)}</button>`).join('')}</div>`:''}`}${voicePanel(limit||!!replyError)}</div><div class="chat-bottom"><span class="caption">${userTurns}번의 이야기를 나눴어요${AI.state.prepared?' · 미리 준비한 예시 대화':live?' · AI가 답변을 만들어요':''}</span><button class="btn soft small" data-action="finish-chat" ${waiting||recState!=='idle'||voiceSession?.phase==='transcribing'||!userTurns?'disabled':''}>오늘 대화 마치기 ${icon('check',14)}</button></div>`}
function studentComplete(){const last=data.checkins.filter(c=>c.studentId===currentStudent).at(-1);return `<div class="complete-screen">${animal(currentTopic.id,170)}<h1>네 이야기를 들려줘서 고마워.</h1><p>내일도 들르거나, 지금 다른 친구와 더 이야기해도 좋아.</p><div class="completion-card"><div class="between"><div class="flex gap12">${mood(selectedMood,42)}<div><strong>${moodLabels[selectedMood]}</strong><div class="caption">${currentTopic.topic} · ${currentTopic.name}와 함께</div></div><span class="checkmark-circle">${icon('check',18)}</span></div><p>${last?.flagged?esc(HELP_TEXT):'오늘의 기분과 이야기를 기록에 담았어. 화면 위에 ‘서버에 저장됨’이 표시되는지 확인해 줘.'}</p></div><div class="inline-actions"><button class="btn primary" data-action="new-checkin">다른 친구 만나기</button><button class="btn secondary" data-pilot="logout">로그아웃</button></div></div>`}


function openOverlay(html,drawer=false){if(!overlays.innerHTML)previousFocus=focusKey(document.activeElement);overlays.innerHTML=`<div class="overlay ${drawer?'drawer-overlay':''}" data-overlay="true">${html}</div>`;document.body.style.overflow='hidden';requestAnimationFrame(()=>{const el=overlays.querySelector('input,select,textarea,button,[tabindex="0"]');el?.focus()})}
function closeOverlay(){overlays.innerHTML='';document.body.style.overflow='';drawerStudent=null;if(previousFocus){try{document.querySelector(previousFocus)?.focus?.({preventScroll:true})}catch{}}previousFocus=''}
function modal(title,body,actions=''){openOverlay(`<section class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}"><header class="modal-head"><h2>${title}</h2><button class="icon-btn" data-action="close" aria-label="닫기">${icon('close',19)}</button></header><div class="modal-body">${body}${actions?`<div class="modal-actions">${actions}</div>`:''}</div></section>`)}
function detail(id){const s=student(id);if(!s||IS_STUDENT)return;drawerStudent=s.id;const signal=activeSignals().find(x=>x.studentId===s.id),isReviewed=data.reviewed.includes(s.id),notes=data.notes.filter(n=>n.studentId===s.id),latest=data.checkins.filter(c=>c.studentId===s.id).at(-1),help=helpNotices().find(n=>n.studentId===s.id),total=data.students.length;openOverlay(`<aside class="drawer" role="dialog" aria-modal="true" aria-label="${esc(s.name)} 학생 상세"><header class="drawer-head"><div class="between"><span class="eyebrow">STUDENT STORY</span><button class="icon-btn" data-action="close" aria-label="학생 상세 닫기">${icon('close',20)}</button></div><div class="flex gap16" style="margin:10px 0">${studentAvatar(s)}<div><h2 class="detail-heading">${esc(s.name)}</h2><span class="caption">${esc(data.className)} · ${String(s.id).padStart(2,'0')}번</span></div></div><div class="drawer-nav"><button class="link-btn" data-action="detail" data-id="${data.students[(data.students.indexOf(s)-1+total)%total].id}">${icon('back',12)} 이전 학생</button><button class="link-btn" data-action="detail" data-id="${data.students[(data.students.indexOf(s)+1)%total].id}">다음 학생 ${icon('arrow',12)}</button></div></header><div class="drawer-body"><div class="drawer-mood"><div class="flex gap12">${today(s)?mood(today(s),43):icon('clock',32)}<div><strong style="font-size:14px">${today(s)?moodLabels[today(s)]:'아직 체크인 전이에요'}</strong><p class="caption">${today(s)?topicOf(s).topic:'오늘의 이야기를 기다리고 있어요'}</p></div></div><span class="chip gray">${todayISO().slice(5).replace('-','월 ')}일</span></div>${help?`<div class="notice-row help"><span>${icon('bell',18)}</span><div><strong>도움이 필요한 표현이 있었어요</strong><p>학생이 남긴 표현에서 감지한 도움 신호예요. 원문을 확인하고 학생과 직접 이야기해 주세요.</p><button class="link-btn" data-action="acknowledge" data-id="${help.id}">확인 완료로 표시 ${icon('check',12)}</button></div></div>`:''}${signal?`<div class="notice-row"><span>${icon('heart',18)}</span><div><strong>${signal.title}</strong><p>${signal.detail}</p><p style="margin-top:5px">${isReviewed?'선생님이 확인한 관찰 신호예요.':'선생님의 짧은 대화가 도움이 될 수 있어요.'}</p></div></div>`:''}${checkinHistory(s)}<section class="drawer-section"><h3>최근 10일의 마음</h3><div class="detail-history">${s.history.map((m,i)=>`<div><div class="bar" style="height:${m?m/5*65:5}px;background:${moodColors[m]||'#eef1e8'}">${m||''}</div><span>${days[i].split('/')[1]}일</span></div>`).join('')}</div></section>${today(s)?`<section class="drawer-section"><div class="between"><h3>오늘의 이야기</h3><span class="ai-label">${icon('spark',12)} ${latest?.aiSummary?'AI 요약':latest?'학생 기록':'기분 기록'}</span></div><p>${esc(s.summary)}</p><div class="quote">“${esc(s.quote)}”</div><span class="chip sage">${esc(s.emotion)}</span>${latest?`<button class="link-btn" style="display:block;margin-top:10px" data-action="conversation" data-id="${s.id}">대화 전체 보기 ${icon('chevron',12)}</button>`:''}</section>`:''}${signal?`<section class="drawer-section"><h3>이렇게 말을 건네 볼까요?</h3><div class="followup-box no-margins">“${esc(signal.suggestion)}”</div><div class="caption" style="margin-top:7px">선생님이 상황에 맞게 바꾸어 사용할 수 있는 예시예요.</div><button class="btn ${isReviewed?'soft':'primary'} small" style="margin-top:12px" data-action="review" data-id="${s.id}">${icon('check',14)} ${isReviewed?'확인 완료 · 되돌리기':'관찰 신호 확인했어요'}</button></section>`:''}<section class="drawer-section"><div class="between"><h3>선생님의 관찰 기록</h3><button class="link-btn" data-action="new-note" data-id="${s.id}">${icon('plus',13)} 기록 남기기</button></div>${notes.length?notes.map(n=>`<div class="timeline-item"><small>${esc(n.date)}</small><p>${esc(n.text)}</p>${n.followup?`<div class="followup-box"><strong>교사 메모</strong>${esc(n.question)}</div>`:''}</div>`).join(''):'<p>아직 관찰 기록이 없어요. 작은 발견부터 남겨 보세요.</p>'}</section>${RECORDS.studentSection(s.id)}<div class="intro-box">아이의 표현과 AI 요약은 다를 수 있어요. 학생과 직접 이야기하며 맥락을 확인해 주세요.</div></div></aside>`,true);drawerStudent=s.id}
const historyDate=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'long'});
const historyTime=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit'});
function checkinHistory(s){
 const entries=data.checkins.filter(c=>c.studentId===s.id).sort((a,b)=>Date.parse(b.date)-Date.parse(a.date));
 const groups=new Map();
 for(const entry of entries){
  const date=historyDate.format(new Date(entry.date));
  if(!groups.has(date))groups.set(date,[]);
  groups.get(date).push(entry);
 }
 const days=[...groups].map(([date,items],i)=>{
  const rows=items.map(c=>{
   const time=historyTime.format(new Date(c.date));
   const conversation=c.messages.filter(m=>m.role==='user'||m.role==='assistant');
   const preview=conversation.find(m=>m.role==='user')?.text||'대화 보기';
   return `<div class="checkin-history-row"><label class="checkin-pick"><input type="checkbox" data-checkin-select value="${esc(c.id)}" aria-label="${esc(date+' '+time+' '+preview.slice(0,32)+' 대화 선택')}"></label><details><summary><strong>${esc(time)} · ${esc(topicOf(c).name)}</strong><span>${esc(preview)}</span></summary><div class="checkin-transcript">${conversation.map(m=>`<p><strong>${esc(m.role==='user'?s.name:topicOf(c).name)}</strong>${esc(m.text)}</p>`).join('')}</div>${!c.flagged?`<button type="button" class="btn soft small" data-action="rec-conversation-draft" data-id="${esc(c.id)}" data-student-id="${s.id}">이 대화로 누가기록 초안 만들기</button>`:''}</details></div>`;
  }).join('');
  return `<details class="checkin-history-day" ${i===0?'open':''}><summary>${esc(date)} <small>${items.length}건</small></summary>${rows}</details>`;
 }).join('');
 return `<section class="drawer-section checkin-history"><div class="between"><h3>날짜별 대화 기록</h3><span class="caption">총 ${entries.length}건</span></div>
 ${days||'<p>저장된 대화가 없어요.</p>'}
 ${entries.length?`<button type="button" class="btn secondary small checkin-delete" data-action="delete-checkins" data-id="${s.id}" disabled>선택한 대화 삭제</button>`:''}
 <p class="caption">대화는 저장한 날부터 1년간 보관해요.</p></section>`;
}
async function deleteSelectedCheckins(button){
 const s=student(button.dataset.id), section=button.closest('.checkin-history');
 const selected=[...section.querySelectorAll('[data-checkin-select]:checked')].map(input=>input.value);
 if(!selected.length||!confirm(`${s.name} 학생의 선택한 대화 ${selected.length}건을 삭제할까요? 삭제하면 교사 화면에서 되돌릴 수 없어요.`))return;
 button.disabled=true;
 try{
  const count=await PILOT.deleteCheckins(s.id,selected);
  if(drawerStudent===s.id)detail(s.id);
  toast(count?`대화 ${count}건을 삭제했어요.`:'이미 삭제된 대화예요.');
 }catch(error){button.disabled=false;toast(error.message);}
}
function noteForm(id=1,noteId=null){
 const n=noteId?data.notes.find(n=>n.id===noteId):null;
 const s=student(n?.studentId||id),observedOn=n?(n.observedOn||''):todayISO();
 modal(n?'관찰 메모 수정':'작은 발견을 기록해요',`<form id="note-form" data-note-id="${esc(n?.id||'')}">
 <div class="form-field"><label for="note-student">학생</label><select name="studentId" id="note-student">${data.students.map(x=>`<option value="${x.id}" ${x.id===s.id?'selected':''}>${esc(x.name)} · ${x.id}번</option>`).join('')}</select></div>
 <div class="form-field"><label for="note-date">관찰한 날짜</label><input type="date" name="observedOn" id="note-date" value="${esc(observedOn)}" max="${todayISO()}" required>${n&&!n.observedOn?'<div class="hint">이전 메모는 실제 관찰 날짜를 확인해 주세요.</div>':''}</div>
 <div class="form-field"><label for="note-text">오늘 관찰한 모습</label><textarea id="note-text" name="text" maxlength="600" placeholder="판단보다, 실제로 보고 들은 모습을 남겨 주세요." required>${esc(n?.text||'')}</textarea></div>
 <div class="form-field" id="followup-field" style="display:none"><label for="note-question">학생에게 건넬 질문</label><textarea id="note-question" name="question" maxlength="200" placeholder="예: 오늘 모둠에서 하고 싶었던 이야기를 해 봤어?" >${esc(n?.question||'')}</textarea><div class="hint">학생에게 보여도 괜찮은 질문인지 직접 확인해 주세요.</div></div>
 <div class="modal-actions"><button type="button" class="btn secondary" data-action="close">취소</button><button type="submit" class="btn primary">${icon('check',15)} 메모 저장</button></div></form>`)
}

function dayDetail(id,day){if(day===9)return detail(id);const s=student(id),m=s.history[day];if(!m)return modal(`${esc(s.name)} · ${days[day]} 마음 기록`,`<p>이 날은 체크인 기록이 없어요. 미참여가 곧 어려움을 뜻하지는 않아요. 출결과 사용 상황을 함께 확인해 주세요.</p>`,`<button class="btn primary" data-action="detail" data-id="${s.id}">학생 상세 보기 ${icon('arrow',15)}</button>`);modal(`${esc(s.name)} · ${days[day]} 마음 기록`,`<div class="flex gap16" style="padding:10px 0 22px">${mood(m,50)}<div><h3>${moodLabels[m]}</h3><span class="caption">학생이 직접 선택한 기분</span></div></div><p>이 날짜에 학생이 남긴 기분이에요. 대화와 관찰 기록은 학생 상세에서 함께 확인해 주세요.</p>`,`<button class="btn primary" data-action="detail" data-id="${s.id}">학생 상세 보기 ${icon('arrow',15)}</button>`)}
function notifications(){const notices=helpNotices();modal('알림과 참여 현황',`${notices.length?notices.map(n=>`<div class="notice-row"><div><strong>${esc(student(n.studentId).name)} · 도움이 필요한 표현</strong><p>학생이 남긴 표현에서 감지한 도움 신호예요. 학생에게 직접 상황을 확인해 주세요.</p><button class="link-btn" data-action="acknowledge" data-id="${n.id}">알림 확인 완료 ${icon('check',12)}</button></div></div>`).join(''):'<div class="intro-box">현재 확인하지 않은 도움 요청 알림이 없어요.</div>'}<h3 style="margin-top:20px">오늘 아직 체크인하지 않은 학생</h3><div class="checkin-list">${data.students.filter(s=>!today(s)).map(s=>`<button data-action="detail" data-id="${s.id}">${s.id}번 ${esc(s.name)} ${icon('chevron',12)}</button>`).join('')||'<p>모두 참여했어요.</p>'}</div><p class="caption">미참여가 곧 어려움을 뜻하지는 않아요. 출결과 사용 상황을 함께 확인해 주세요.</p>`)}
function startChat(withVoice=false){
 resetVoice();stage=2;replyCount=0;chatBlocked=false;replyError='';
 const opening=currentTopic.question;
 chat=[{role:'meta',text:AI.state.live?`${AI.state.provider||'연결된 AI'}가 지금까지 나눈 이야기를 읽고 ${currentTopic.name}의 답을 만들어. 이름이나 연락처는 말하지 않아도 돼.`:'친구가 미리 준비한 질문을 건넬 거야. 한마디만 나누고 마쳐도 돼.'},{role:'assistant',text:opening}];
 render();
 const greeting=chat.at(-1).text;
 if(withVoice){voiceSession?.start(currentTopic.id,currentTopic.name,greeting);return;}
 document.querySelector('#chat-input')?.focus();say(greeting);
}
const IDIOM=/(배고파|웃겨|힘들어|졸려|더워|추워|귀여워|좋아|심심해|피곤해|맛있어|재밌어|재미있어|부끄러워|창피해|궁금해|보고\s*싶어)\s*죽겠\S*/g;
const BENIGN=/(문제|정답|답|개|점|퀴즈|시험|받아쓰기|주사|비)\S{0,3}\s*(다\s*|더\s*)?맞았|(숙제|공부|문제|준비물|청소|정리|만들기|그리기|발표|연습)\S{0,4}\s*(좀\s*|같이\s*)?도와\s*줘/g;
const URGENT=/죽고\s*싶|죽을\s*거|죽을래|죽어\s*버리|사라지고\s*싶|없어지고\s*싶|살기\s*싫|자살|자해|나를\s*때|날\s*때|때렸|때려|맞았|맞고\s*(있|왔|다녀|살)|괴롭|폭력|따돌|왕따|협박|살려\s*줘|도와\s*줘/;
const needsHelp=text=>URGENT.test(text.replace(IDIOM,' ').replace(BENIGN,' '));
function continueGuidedChat(){
 pushReply(window.ClassGyeolData.guidedReply(currentTopic,chat));
}
function stopPreview(){previewing=false;voiceSession?.stopPreview();}
function previewVoice(){
 if(previewing){stopPreview();render();return}
 const friend=currentTopic;
 const done=()=>{previewing=false;if(stage===1&&currentTopic===friend)render()};
 previewing=true;render();
 voiceSession.preview(friend.id,friend.question,done,message=>{done();toast(message||'목소리를 재생하지 못했어. 다시 눌러 줘.')});
}
function resetVoice(){stopPreview();voiceSession?.clearTickets();typedBeforeVoice='';if(voiceSession?.active||voiceSession?.message)voiceSession.stop();chatSession++;clearTimeout(recTimer);recState='idle';AI.stopSpeaking();AI.cancelRecording()}
function say(text){if(AI.state.typecast){if(typecastReadAloud&&text)voiceSession?.preview(currentTopic.id,text,undefined,message=>toast(message||'지금은 목소리를 들을 수 없어.'));return;}if(!AI.state.voice||!voiceOn||!text)return;const session=chatSession,shell=()=>document.querySelector('.chat-shell');AI.speak(currentTopic.id,text,{onstart:()=>{if(session===chatSession)shell()?.classList.add('is-speaking');else AI.stopSpeaking()},onend:()=>shell()?.classList.remove('is-speaking')}).catch(()=>{})}
function renderKeepingInput(){const typed=document.querySelector('#chat-input')?.value??typedBeforeVoice;render();const input=document.querySelector('#chat-input');if(input){input.value=typed;typedBeforeVoice=''}return input}
function pushReply(text){
 chat.push({role:'assistant',text});waiting=false;render();
 if(voiceSession?.active){voiceSession.reply(text,replyCount>=TURN_LIMIT||text===window.ClassGyeolData.voiceLines(currentTopic).finish);return;}
 document.querySelector('#chat-input')?.focus();say(text);
}
function blockForHelp(){
 const localVoice=voiceSession?.active&&!AI.state.voice;
 chatBlocked=true;waiting=false;chat.push({role:'assistant',text:HELP_TEXT});finishChat();
 if(localVoice)voiceSession.preview(currentTopic.id,window.ClassGyeolData.voiceLines(currentTopic).voiceHelp);
 else say(HELP_TEXT);
}
function sendMessage(text){text=String(text||'').trim();if(!text||waiting||chatBlocked||recState!=='idle'||chat.filter(m=>m.role==='user').length>=TURN_LIMIT)return;const bounded=text.slice(0,500);stopPreview();AI.stopSpeaking();chat.push({role:'user',text:bounded});replyCount++;
 if(needsHelp(bounded)){blockForHelp();return}
 if(AI.state.live){requestReply();return;}
 continueGuidedChat();
}
async function requestReply(){
 if(waiting)return;
 const session=chatSession;
 const alive=()=>session===chatSession&&studentMode&&stage===2;
 replyError='';waiting=true;render();
 try{
   const messages=chat.filter(m=>m.role!=='meta').map(({role,text})=>({role,text}));
   const result=await AI.chat({character:currentTopic.id,mood:selectedMood,messages});
   if(!alive())return;
   if(result.flag==='help')blockForHelp();
   else if(result.reply){voiceSession?.remember(result.reply,result.speechTicket);pushReply(result.reply);}
   else throw Error('빈 응답');
 }catch(error){
   if(!alive())return;
   waiting=false;
   replyError=error.message?.includes('오늘')?error.message:'친구의 답이 아직 도착하지 않았어. 네 이야기는 그대로 있어.';
   if(voiceSession?.active)voiceSession.stop();
   render();
 }
}

async function toggleMic(){
 if(recState==='busy'||waiting)return;
 if(recState==='idle'){AI.stopSpeaking();const session=chatSession;try{await AI.startRecording()}catch{toast('마이크를 쓸 수 없어요. 브라우저의 마이크 권한을 확인해 주세요.');return}if(session!==chatSession){AI.cancelRecording();return}recState='rec';recStarted=Date.now();renderKeepingInput();recTimer=setTimeout(()=>{if(recState==='rec')toggleMic()},30000);return}
 clearTimeout(recTimer);const session=chatSession,longEnough=Date.now()-recStarted>=700;recState='busy';renderKeepingInput();
 try{const blob=await AI.stopRecording();if(!longEnough||!blob||blob.size<800)throw new Error('short');const heard=await AI.transcribe(blob);if(session!==chatSession)return;recState='idle';const input=renderKeepingInput();if(!heard){toast('잘 못 들었어. 다시 한 번 말해 줄래?');return}if(input){input.value=(input.value?input.value+' ':'')+heard;input.focus()}}
 catch(error){if(session!==chatSession)return;recState='idle';renderKeepingInput();toast(error.message==='short'?'조금 더 길게 말해 줄래?':`목소리를 글자로 바꾸지 못했어. 글자로 써도 괜찮아.${AI.state.error?` (${AI.state.error})`:''}`,error.message==='short'?3500:9000)}
}
function finishChat(){if(waiting||recState!=='idle'||voiceSession?.phase==='transcribing'||!chat.some(m=>m.role==='user'))return;resetVoice();const s=student(currentStudent),messages=chat.filter(m=>m.role==='user'),last=messages.at(-1).text; s.history[9]=selectedMood;s.topic=currentTopic.id;s.emotion=moodLabels[selectedMood];s.quote=last;s.summary=`학생이 “${moodLabels[selectedMood]}”를 선택하고, ‘${currentTopic.topic}’ 주제로 ${messages.length}번 이야기했어요. 마지막으로 “${last}”라고 남겼어요.`;
 const entry={id:uid(),studentId:currentStudent,mood:selectedMood,topic:currentTopic.id,messages:chat.map(m=>({...m})),flagged:chatBlocked,date:new Date().toISOString()};data.checkins.push(entry);if(chatBlocked)data.notifications.push({id:entry.id,studentId:currentStudent});const pending=data.notes.find(n=>n.studentId===currentStudent&&n.followup&&!n.used);if(pending)pending.used=true;save();stage=3;render();window.scrollTo(0,0);
 if(!PILOT&&AI.state.live){const sid=currentStudent,eid=entry.id;AI.summarize({topic:currentTopic.topic,mood:selectedMood,messages:entry.messages.filter(m=>m.role!=='meta').map(m=>({role:m.role,text:m.text}))}).then(r=>{const st=student(sid),e=data.checkins.find(c=>c.id===eid);if(!st||!e||!r.summary||data.checkins.filter(c=>c.studentId===sid).at(-1)!==e)return;st.summary=r.summary;if(r.emotion)st.emotion=r.emotion;e.aiSummary=true;save();if(!studentMode){const open=drawerStudent;render();if(open===sid)detail(sid)}}).catch(()=>{})}}
function scrollChat(){requestAnimationFrame(()=>{const el=document.querySelector('#messages');if(el)el.scrollTop=el.scrollHeight})}
function switchStudent(id){resetVoice();clearTimeout(replyTimer);waiting=false;currentStudent=Number(id)||1;studentMode=true;stage=0;selectedMood=0;chat=[];chatBlocked=false;closeOverlay();render();window.scrollTo(0,0)}
function exportData(){const rows=[['학생번호','학생이름',...days,'이야기주제','오늘감정'],...data.students.map(s=>[s.id,s.name,...s.history.map(m=>m??''),today(s)?topicOf(s).topic:'',today(s)?s.emotion:''])];const csv='\uFEFF'+rows.map(r=>r.map(x=>'"'+String(x).replaceAll('"','""')+'"').join(',')).join('\r\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='클래스결_우리반_체크인.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),500);toast('우리 반의 기분 기록을 내려받았어요.')}

async function chooseTopic(el){
 if(topicTransition)return;
 const topic=topics.find(t=>t.id===el.dataset.topic),version=renderId;
 if(!topic)return;
 topicTransition=true;el.classList.add('is-chosen');el.setAttribute('aria-busy','true');
 try{
  await window.ClassGyeolCharacters.play(el);
  if(renderId!==version||!studentMode||stage!==0||!el.isConnected)return;
  currentTopic=topic;stage=1;selectedMood=0;render();window.scrollTo(0,0);
  document.querySelector('.character-speech .character')?.focus({preventScroll:true});
 }finally{topicTransition=false;}
}

document.addEventListener('click',e=>{if(e.target.classList?.contains('overlay')){closeOverlay();return}const flowSvg=e.target.closest?.('.flow-svg');if(flowSvg){const at=flowAt(flowSvg,e.clientX,e.clientY);if(at)detail(at.id);return}const hitEdge=e.target.closest?.('.rel-edge');if(hitEdge){const edgeId=hoverKey.startsWith('edge')?hoverKey.slice(4):hitEdge.dataset.edge,target=[...document.querySelectorAll(`.rel-row[data-edge="${edgeId}"]`)].find(n=>n.offsetParent);if(target){target.scrollIntoView({block:'nearest',behavior:'smooth'});target.classList.remove('flash');void target.offsetWidth;target.classList.add('flash')}return}const el=e.target.closest('[data-action]');if(!el||el.disabled)return;const {action,id}=el.dataset;if(IS_STUDENT&&!['close','topic','mood','back-topics','start-chat','quick-reply','retry-chat','finish-chat','mic','voice-toggle','start-voice','voice-start','voice-stop','voice-preview','voice-interrupt','voice-send','new-checkin'].includes(action)&&!action.startsWith('rec-'))return;if(['student-mode','teacher-mode','teacher-result','try-followup','reset','reset-confirm'].includes(action))return;switch(action){
 case 'nav':view=el.dataset.view;introView=view;search='';closeOverlay();render();window.scrollTo(0,0);break;
 case 'menu':document.querySelector('#sidebar').classList.add('open');break;
 case 'close-menu':document.querySelector('#sidebar').classList.remove('open');break;
 case 'detail':detail(Number(id));break;
 case 'delete-checkins':void deleteSelectedCheckins(el);break;
 case 'day-detail':dayDetail(Number(id),Number(el.dataset.day));break;
 case 'close':closeOverlay();break;
 case 'new-note':noteForm(Number(id)||1);break;
 case 'edit-note':noteForm(1,id);break;
 case 'student-filter':studentFilter=el.dataset.filter;render();break;
 case 'note-filter':noteFilter=el.dataset.filter;render();break;
 case 'relation-filter':relationFilter=el.dataset.filter;render();break;
 
 case 'relation-reset':relationStudent=0;relationFilter='all';render();break;
 case 'relation-set':{const rid=el.dataset.rel,type=el.dataset.type,story=relationStories().find(x=>x.id===rid);if(!story||IS_STUDENT)break;data.relations=(data.relations||[]).filter(x=>x.id!==rid);if(type)data.relations.push({id:rid,checkinId:story.checkinId,studentId:story.a,target:story.b,type,updatedAt:new Date().toISOString()});save();render();toast(type==='hidden'?'지도에서 뺀 이야기로 기록했어요.':type?'선생님이 확인한 이야기로 기록했어요.':'확인 상태를 되돌렸어요.');break}
 case 'review':if(data.reviewed.includes(Number(id)))data.reviewed=data.reviewed.filter(x=>x!==Number(id));else data.reviewed.push(Number(id));save();render();detail(Number(id));toast(data.reviewed.includes(Number(id))?'관찰 신호를 확인한 것으로 기록했어요.':'확인 상태를 되돌렸어요.');break;
 case 'notifications':notifications();break;
 case 'acknowledge':{const target=data.notifications.find(x=>x.id===id),from=drawerStudent;data.notifications.filter(x=>x.studentId===target?.studentId).forEach(x=>{if(!data.acknowledged.includes(x.id))data.acknowledged.push(x.id)});save();render();if(from)detail(from);else notifications();toast('알림을 확인했어요.');break;}
 case 'delete-note-confirm':{const n=data.notes.find(x=>x.id===id);if(!n)break;modal('이 관찰 기록을 삭제할까요?',`<p>${esc(student(n.studentId)?.name||'')} · ${esc(n.date)}</p><div class="quote">${esc(n.text)}</div><p>삭제한 기록은 되돌릴 수 없어요.</p>`,`<button class="btn secondary" data-action="close">취소</button><button class="btn primary" data-action="delete-note" data-id="${esc(n.id)}">삭제</button>`);break;}
 case 'delete-note':data.notes=data.notes.filter(x=>x.id!==id);save();closeOverlay();render();toast('관찰 기록을 삭제했어요.');break;
 case 'help':modal('클래스결 운영 안내','<p>학생의 체크인과 행사 소감을 살펴보고, 직접 관찰한 모습을 월별 누가기록으로 남겨 주세요. 교사가 확인한 관찰 기록을 근거로 행발 초안을 만들 수 있어요.</p><p style="margin-top:14px">화면 위에서 서버 저장 상태를 확인하고, 학생 접속 코드와 백업은 ‘접속 코드 · 백업’에서 관리해 주세요. 도움 신호 알림은 수시로 직접 확인해 주세요.</p>');break;
 case 'export':exportData();break;
 case 'topic':chooseTopic(el);break;
 case 'mood':selectedMood=Number(el.dataset.mood);render();break;
 case 'back-topics':resetVoice();stage=0;render();break;
 case 'start-chat':if(selectedMood)startChat();break;
 case 'start-voice':if(selectedMood)startChat(true);break;
 case 'voice-start':if(stage===2&&!waiting&&recState==='idle'&&replyCount<TURN_LIMIT){
   typedBeforeVoice=document.querySelector('#chat-input')?.value||'';AI.stopSpeaking();voiceSession?.start(currentTopic.id,currentTopic.name,chat.filter(m=>m.role==='assistant').at(-1)?.text||currentTopic.question);
 }break;
 case 'voice-preview':if(stage===1&&voiceSession)previewVoice();break;
 case 'retry-chat':if(stage===2&&replyError)requestReply();break;
 case 'voice-stop':voiceSession?.stop();break;
 case 'voice-interrupt':voiceSession?.interrupt();break;
 case 'voice-send':voiceSession?.finishUtterance();break;
 case 'quick-reply':sendMessage(el.dataset.text);break;
 case 'finish-chat':finishChat();break;
 case 'mic':toggleMic();break;
 case 'heat-sort':heatSort=el.dataset.filter;render();break;
 case 'heat-view':heatView=el.dataset.filter;introView=heatView==='flow'?'heatmap':'';render();break;
 case 'graph-zoom':zoomGraph(el.dataset.dir==='1'?1.2:1/1.2);break;
 case 'graph-turn':turnGraph(Number(el.dataset.dir));break;
 case 'graph-reset':resetGraph();break;
 case 'heat-filter':heatFilter=el.dataset.filter;render();break;
 case 'heat-level':heatLevel=heatLevel===Number(el.dataset.level)?0:Number(el.dataset.level);render();break;
 case 'voice-toggle':if(AI.state.typecast){
   typecastReadAloud=!typecastReadAloud;
   try{localStorage.setItem('classgyeol-read-aloud',typecastReadAloud?'on':'off')}catch{}
   if(typecastReadAloud)say(chat.filter(m=>m.role==='assistant').at(-1)?.text);else stopPreview();
   renderKeepingInput();break;
 }voiceOn=!voiceOn;try{localStorage.setItem('classgyeol-voice',voiceOn?'on':'off')}catch{}if(!voiceOn)AI.stopSpeaking();renderKeepingInput();break;
 case 'new-checkin':switchStudent(currentStudent);break;
 case 'conversation':{const s=student(id),c=data.checkins.filter(c=>c.studentId===s.id).at(-1);modal(`${esc(s.name)}의 대화`,c.messages.filter(m=>m.role!=='meta').map(m=>`<div class="timeline-item"><small>${m.role==='user'?esc(s.name):'캐릭터'}</small><p>${esc(m.text)}</p></div>`).join(''));break;}
}});
document.addEventListener('change',e=>{
 if(!e.target.matches?.('[data-checkin-select]'))return;
 const section=e.target.closest('.checkin-history'), count=section.querySelectorAll('[data-checkin-select]:checked').length;
 const button=section.querySelector('.checkin-delete');
 button.disabled=!count;
 button.textContent=count?`선택한 ${count}건 삭제`:'선택한 대화 삭제';
});
document.addEventListener('change',e=>{if(e.target.id==='show-values'){showValues=e.target.checked;document.querySelectorAll('.hm').forEach(el=>el.classList.toggle('show-values',showValues))}if(e.target.id==='followup-checkbox'){document.querySelector('#followup-field').style.display=e.target.checked?'block':'none';document.querySelector('#note-question').required=e.target.checked}});
document.addEventListener('input',e=>{if(e.target.id==='student-search'){search=e.target.value;document.querySelector('#student-grid').innerHTML=studentCards()}});
document.addEventListener('submit',e=>{if(IS_STUDENT&&['settings-form','note-form'].includes(e.target.id)){e.preventDefault();return}if(e.target.id==='chat-form'){e.preventDefault();const f=new FormData(e.target);sendMessage(f.get('message'))}if(e.target.id==='settings-form'){e.preventDefault();const f=new FormData(e.target);const name=f.get('className').trim(),teacher=f.get('teacher').trim();if(!name||!teacher){toast('학급 이름과 선생님 이름을 입력해 주세요.');return}data.className=name;data.teacher=teacher;save();render();toast('학급 정보를 저장했어요.')}if(e.target.id==='note-form'){e.preventDefault();const f=new FormData(e.target),noteId=e.target.dataset.noteId,old=data.notes.find(n=>n.id===noteId);const text=f.get('text').trim(),followup=f.has('followup'),question=f.get('question').trim();if(!text||followup&&!question){toast('관찰 내용과 이어 물을 질문을 확인해 주세요.');return}const observedOn=String(f.get('observedOn')||'');if(!/^\d{4}-\d{2}-\d{2}$/.test(observedOn)||Number.isNaN(new Date(observedOn+'T00:00:00Z').getTime())||new Date(observedOn+'T00:00:00Z').toISOString().slice(0,10)!==observedOn||observedOn>todayISO()){toast('관찰한 날짜를 확인해 주세요.');return}const note={...old,id:noteId||uid(),studentId:Number(f.get('studentId')),text,followup,question:followup?question:'',used:old?.question===question?old.used:false,observedOn,date:observedOn,kind:'observation'};if(old)data.notes[data.notes.indexOf(old)]=note;else data.notes.unshift(note);save();closeOverlay();render();toast('관찰 기록을 저장했어요.');}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(overlays.innerHTML)closeOverlay();else document.querySelector('#sidebar')?.classList.remove('open')}if((e.key==='Enter'||e.key===' ')&&e.target.matches?.('.rel-node')){e.preventDefault();toggleRelation(Number(e.target.dataset.id))}if(e.key==='Tab'&&overlays.innerHTML){const focusables=[...overlays.querySelectorAll('button:not(:disabled),input,select,textarea,[tabindex="0"]')].filter(el=>el.offsetParent!==null);if(!focusables.length)return;const first=focusables[0],last=focusables.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}}});
/* ── 차트의 마우스·키보드 반응. 화면을 다시 그리지 않고 클래스와 좌표만 바꿉니다. ── */
const tip=document.createElement('div');tip.id='viz-tip';tip.setAttribute('role','tooltip');document.body.appendChild(tip);
const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n};
function showTip(parts,x,y){tip.replaceChildren(...parts);tip.classList.add('on');const box=tip.getBoundingClientRect(),pad=10;let left=x+16,top=y+18;if(left+box.width>innerWidth-pad)left=x-box.width-14;if(top+box.height>innerHeight-pad)top=y-box.height-14;tip.style.left=Math.max(pad,left)+'px';tip.style.top=Math.max(pad,top)+'px'}
function hideTip(){tip.classList.remove('on')}
const calm=()=>document.documentElement.classList.contains('motion-paused')||matchMedia('(prefers-reduced-motion: reduce)').matches;
let hoverKey='';
function clearViz(){hoverKey='';hideTip();document.querySelectorAll('.hm.hovering').forEach(t=>{t.classList.remove('hovering');t.querySelectorAll('.is-hover,.hl,.col-hl').forEach(n=>n.classList.remove('is-hover','hl','col-hl'))});
 document.querySelectorAll('.rel-svg.hovering').forEach(svg=>{svg.classList.remove('hovering');svg.querySelectorAll('.hl').forEach(n=>n.classList.remove('hl'))});
 document.querySelectorAll('.rel-row.hl').forEach(n=>n.classList.remove('hl'));
 document.querySelectorAll('.flow-svg.hovering').forEach(svg=>{svg.classList.remove('hovering');svg.querySelectorAll('.hl,.on').forEach(n=>n.classList.remove('hl','on'))})}
function moodTip(s,i,x,y){const m=s.history[i];let prev=null;for(let k=i-1;k>=0;k--)if(s.history[k]){prev=s.history[k];break}
 const head=node('div','tip-head');head.append(node('strong','',s.name),node('span','',`${days[i]} ${WEEKDAYS[i]}요일${i===9?' · 오늘':''}`));
 const value=node('div','tip-value');if(m){const face=node('span','tip-face');face.innerHTML=mood(m,24);value.append(face,node('b','',moodLabels[m]),node('span','',`${m}단계`))}else value.append(node('b','','체크인하지 않은 날'));
 const parts=[head,value];if(m&&prev)parts.push(node('div','tip-sub',m===prev?'앞선 기록과 같아요':`앞선 기록보다 ${Math.abs(m-prev)}단계 ${m>prev?'올라갔어요':'내려갔어요'}`));
 showTip(parts,x,y)}

/* 히트맵 표 */
function columnOn(table,c){table.classList.add('hovering');table.querySelectorAll(`[data-c="${c}"]`).forEach(n=>n.classList.add('col-hl'))}
function hoverCell(cell,x,y){const key='cell'+cell.dataset.id+'-'+cell.dataset.day;if(hoverKey!==key){clearViz();hoverKey=key;const table=cell.closest('.hm');columnOn(table,cell.dataset.c);cell.classList.add('is-hover');cell.closest('tr').classList.add('hl')}
 moodTip(student(cell.dataset.id),Number(cell.dataset.day),x,y)}
function hoverDay(th,x,y){const c=Number(th.dataset.c),key='day'+c;if(hoverKey!==key){clearViz();hoverKey=key;columnOn(th.closest('.hm'),c)}
 const values=data.students.map(s=>s.history[c]).filter(Boolean),avg=mean(values),head=node('div','tip-head');head.append(node('strong','',`${days[c]} ${WEEKDAYS[c]}요일`));
 const value=node('div','tip-value');value.append(node('b','',avg?avg.toFixed(1):'–'),node('span','','반 평균'));
 showTip([head,value,node('div','tip-sub',`${data.students.length}명 중 ${values.length}명 참여 · 힘든 날 ${values.filter(v=>v<=2).length}명`)],x,y)}

/* 흐르는 결 */
function flowAt(svg,cx,cy){if(!flowL)return null;const p=new DOMPoint(cx,cy).matrixTransform(svg.getScreenCTM().inverse());let d=0,dx=Infinity;flowL.xs.forEach((x,i)=>{const gap=Math.abs(x-p.x);if(gap<dx){dx=gap;d=i}});
 let id=null,dy=Infinity;for(const s of data.students){const y=flowL.pos[s.id][d];if(y==null)continue;const gap=Math.abs(y-p.y);if(gap<dy){dy=gap;id=s.id}}return dy<=18?{id,d}:null}
function flowFocus(svg,id,d,x,y){const key=`flow${id}-${d}`,s=student(id),L=flowL;
 if(!hoverKey.startsWith(`flow${id}-`)){clearViz();svg.classList.add('hovering');const path=svg.querySelector(`.flow-thread[data-id="${id}"]`),shape=path.getAttribute('d');path.classList.add('hl');
  svg.querySelector('.flow-case').setAttribute('d',shape);const top=svg.querySelector('.flow-top');top.setAttribute('d',shape);top.setAttribute('stroke',`url(#flow-g${id})`);
  svg.querySelectorAll('.flow-dot').forEach((dot,i)=>{const yy=L.pos[id][i];if(yy==null){dot.setAttribute('visibility','hidden');return}dot.setAttribute('visibility','visible');dot.setAttribute('cx',L.xs[i]);dot.setAttribute('cy',yy);dot.setAttribute('fill',threadColors[s.history[i]])});
  const first=L.pos[id].findIndex(v=>v!=null),label=svg.querySelector('.flow-name');label.textContent=s.name;label.setAttribute('x',L.xs[first]-L.half);label.setAttribute('y',L.pos[id][first]-10)}
 if(hoverKey!==key){hoverKey=key;svg.querySelectorAll('.flow-dot').forEach((dot,i)=>dot.classList.toggle('on',i===d));svg.querySelectorAll('.flow-day').forEach((g,i)=>g.classList.toggle('on',i===d))}
 moodTip(s,d,x,y)}
let flowKey={id:1,d:9};
function flowStep(svg,key){const L=flowL;if(!L)return;let {id,d}=flowKey;
 if(key==='ArrowLeft'||key==='ArrowRight'){let n=d;do{n+=key==='ArrowLeft'?-1:1}while(n>=0&&n<=9&&L.pos[id][n]==null);if(n>=0&&n<=9)d=n}
 else if(key){const col=[5,4,3,2,1].flatMap(m=>L.order[d][m]),at=col.indexOf(id),next=col[Math.max(0,Math.min(col.length-1,at+(key==='ArrowUp'?-1:1)))];if(next)id=next}
 flowKey={id,d};const box=svg.getBoundingClientRect(),scale=box.width/L.W;flowFocus(svg,id,d,box.left+L.xs[d]*scale,box.top+L.pos[id][d]*scale+8)}

/* 관계 지도: 번호순으로 놓은 3차원 장면. 외부 라이브러리 없이 직접 투영합니다. */
const S3={yaw:-.24,pitch:.98,zoom:1,W:760,H:600,svg:null,raf:0,orbit:null,clock:0,last:0,rise:1,riseFrom:0,order:'',edges:[],seats:new Map(),nodes:new Map(),pts:new Map(),plane:null};
const SEAT={cols:6,gap:118,lift:40},HOME={yaw:-.24,pitch:.98,zoom:1};
function seatAt(id){const i=id-1,rows=Math.ceil(data.students.length/SEAT.cols);return {x:(i%SEAT.cols-(SEAT.cols-1)/2)*SEAT.gap,z:((rows-1)/2-Math.floor(i/SEAT.cols))*SEAT.gap}}
function proj(x,y,z,yaw){const cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(S3.pitch),sp=Math.sin(S3.pitch),x1=x*cy-z*sy,z1=x*sy+z*cy,depth=z1*cp-y*sp,s=1500/(1500+depth)*S3.zoom*Math.min(S3.W/990,S3.H/720);return {x:S3.W/2+x1*s,y:S3.H*.475-(y*cp+z1*sp)*s,s,d:depth}}
function mountGraph(intro){const svg=document.querySelector('.rel-svg.scene');if(!svg){S3.svg=null;return}
 const vb=svg.viewBox.baseVal;S3.svg=svg;S3.W=vb.width;S3.H=vb.height;S3.plane=svg.querySelector('.rel-plane');S3.order='';
 S3.seats=new Map([...svg.querySelectorAll('.rel-seat')].map(g=>[Number(g.dataset.id),{tile:g.querySelector('.rel-tile'),shadow:g.querySelector('.rel-shadow'),stem:g.querySelector('.rel-stem'),no:g.querySelector('.rel-no')}]));
 S3.nodes=new Map([...svg.querySelectorAll('.rel-node')].map(n=>[Number(n.dataset.id),n]));
 S3.edges=[...svg.querySelectorAll('.rel-edge')].map(g=>({k:Number(g.dataset.edge),a:Number(g.dataset.a),b:Number(g.dataset.b),el:g,vis:g.querySelector('.vis'),hit:g.querySelector('.hit'),spark:svg.querySelector(`.rel-spark[data-edge="${g.dataset.edge}"]`),pts:[]}));
 if(intro&&!calm()){S3.rise=0;S3.riseFrom=performance.now()}else S3.rise=1;
 drawScene(performance.now());wakeGraph()}
function wakeGraph(){if(!S3.raf&&S3.svg)S3.raf=requestAnimationFrame(loopScene)}
function loopScene(now){S3.raf=0;if(!S3.svg||!S3.svg.isConnected){S3.svg=null;return}
 const rising=S3.rise<1,idle=!calm()&&!S3.orbit&&!hoverKey&&!document.hidden;
 if(rising){const u=Math.min(1,(now-S3.riseFrom)/1300);S3.rise=u<.5?4*u*u*u:1-Math.pow(-2*u+2,3)/2}
 if(idle)S3.clock+=Math.min(.05,(now-(S3.last||now))/1000);S3.last=now;
 drawScene(now);
 if(rising||idle||S3.orbit||document.querySelector('.rel-spark.hl,.rel-spark.on'))S3.raf=requestAnimationFrame(loopScene)}
function drawScene(now){const yaw=S3.yaw+Math.sin(S3.clock*.4)*.055,f=n=>n.toFixed(1),rows=Math.ceil(data.students.length/SEAT.cols),hx=SEAT.gap*SEAT.cols/2+18,hz=SEAT.gap*rows/2+18,lift=SEAT.lift*S3.rise,t=now/1000;
 const P=(x,y,z)=>proj(x,y,z,yaw);
 S3.plane?.setAttribute('points',[[-hx,-hz],[hx,-hz],[hx,hz],[-hx,hz]].map(([x,z])=>{const p=P(x,0,z);return f(p.x)+','+f(p.y)}).join(' '));
 const depth=[];
 for(const s of data.students){const c=seatAt(s.id),e=S3.seats.get(s.id),h=46;if(!e)continue;
  e.tile.setAttribute('points',[[-h,-h],[h,-h],[h,h],[-h,h]].map(([dx,dz])=>{const p=P(c.x+dx,0,c.z+dz);return f(p.x)+','+f(p.y)}).join(' '));
  const base=P(c.x,0,c.z),top=P(c.x,lift,c.z),label=P(c.x,0,c.z-34);
  e.shadow.setAttribute('cx',f(base.x));e.shadow.setAttribute('cy',f(base.y));e.shadow.setAttribute('rx',f(19*base.s));e.shadow.setAttribute('ry',f(19*base.s*Math.sin(S3.pitch)*.8));
  e.stem.setAttribute('x1',f(base.x));e.stem.setAttribute('y1',f(base.y));e.stem.setAttribute('x2',f(top.x));e.stem.setAttribute('y2',f(top.y));
  e.no.setAttribute('x',f(label.x));e.no.setAttribute('y',f(label.y+3));e.no.setAttribute('font-size',f(10.5*Math.max(.75,label.s)));
  S3.nodes.get(s.id)?.setAttribute('transform',`translate(${f(top.x)} ${f(top.y)}) scale(${Math.max(.62,top.s).toFixed(3)})`);
  S3.pts.set(s.id,top);depth.push([top.d,s.id])}
 const order=depth.sort((x,y)=>y[0]-x[0]).map(x=>x[1]).join(',');
 if(order!==S3.order){S3.order=order;const layer=S3.svg.querySelector('.rel-nodes');depth.forEach(([,id])=>{const n=S3.nodes.get(id);if(n&&n!==document.activeElement)layer.appendChild(n)})}
 for(const e of S3.edges){const A=seatAt(e.a),B=seatAt(e.b),dist=Math.hypot(B.x-A.x,B.z-A.z),peak=(30+dist*.3)*S3.rise,n=22;e.pts.length=0;let d='';
  for(let i=0;i<=n;i++){const u=.09+.8*i/n,p=P(A.x+(B.x-A.x)*u,lift+peak*4*u*(1-u),A.z+(B.z-A.z)*u);e.pts.push(p);d+=(i?'L':'M')+f(p.x)+' '+f(p.y)}
  e.vis.setAttribute('d',d);e.hit.setAttribute('d',d);
  if(e.spark){const u=(t*.3+e.k*.173)%1,at=u*n,i=Math.min(n-1,Math.floor(at)),w=at-i,p=e.pts[i],q=e.pts[i+1];e.spark.setAttribute('cx',f(p.x+(q.x-p.x)*w));e.spark.setAttribute('cy',f(p.y+(q.y-p.y)*w));e.spark.setAttribute('opacity',(Math.sin(u*Math.PI)*.95).toFixed(2))}}}
function viewPoint(x,y){return new DOMPoint(x,y).matrixTransform(S3.svg.getScreenCTM().inverse())}
function zoomGraph(factor){S3.zoom=Math.max(.7,Math.min(2.2,S3.zoom*factor));drawScene(performance.now());wakeGraph()}
function turnGraph(dir){S3.yaw+=dir*.35;drawScene(performance.now());wakeGraph()}
function resetGraph(){Object.assign(S3,HOME);S3.clock=0;drawScene(performance.now());wakeGraph()}
function toggleRelation(id){relationStudent=relationStudent===id?0:id;render()}
function nearestEdge(x,y){if(!S3.svg)return null;const at=viewPoint(x,y);let best=null,min=Infinity;for(const e of S3.edges){if(e.el.classList.contains('faded'))continue;for(const p of e.pts){const d=(p.x-at.x)**2+(p.y-at.y)**2;if(d<min){min=d;best=e.k}}}return best}
function relMark(svg,ids,edges){svg.classList.add('hovering');ids.forEach(id=>svg.querySelectorAll(`.rel-node[data-id="${id}"],.rel-seat[data-id="${id}"]`).forEach(n=>n.classList.add('hl')));edges.forEach(k=>{svg.querySelector(`.rel-edge[data-edge="${k}"]`)?.classList.add('hl');svg.querySelector(`.rel-spark[data-edge="${k}"]`)?.classList.add('hl');document.querySelectorAll(`.rel-row[data-edge="${k}"]`).forEach(n=>n.classList.add('hl'))});wakeGraph()}
function hoverNode(g,x,y){const key='node'+g.dataset.id,id=Number(g.dataset.id);if(hoverKey!==key){clearViz();hoverKey=key;const svg=g.closest('.rel-svg'),ids=new Set([id]),edges=[];
  svg.querySelectorAll('.rel-edge').forEach(e=>{const a=Number(e.dataset.a),b=Number(e.dataset.b);if(a===id||b===id){edges.push(e.dataset.edge);ids.add(a);ids.add(b)}});relMark(svg,ids,edges)}
 const m=Number(g.dataset.m),head=node('div','tip-head');head.append(node('strong','',student(id).name),node('span','',`${String(id).padStart(2,'0')}번`));
 const value=node('div','tip-value');if(m){const face=node('span','tip-face');face.innerHTML=mood(m,24);value.append(face)}value.append(node('b','',m?moodLabels[m]:'오늘 미참여'),node('span','',m?'오늘':''));
 showTip([head,value,node('div','tip-sub',g.dataset.counts)],x,y)}
function hoverEdge(k,x,y,withTip=true){const key='edge'+k;if(hoverKey!==key){clearViz();hoverKey=key;const svg=document.querySelector('.rel-svg'),r=relationships[k];if(svg&&r)relMark(svg,[r.a,r.b],[k])}
 const r=relationships[k];if(!r||!withTip)return;const head=node('div','tip-head');head.append(node('strong','',`${student(r.a).name} → ${student(r.b).name}`),node('span','',r.date));
 const value=node('div','tip-value');value.append(node('i','rel-key '+r.type),node('b','',r.type==='pending'?`확인 전 이야기 ${r.count}건`:r.type==='removed'?`뺀 이야기 ${r.count}건`:`${r.type==='positive'?'함께한 이야기':'갈등 이야기'} ${r.count}회`));
 showTip([head,value,node('div','tip-sub tip-wrap',r.text)],x,y)}

function vizTarget(target,x,y){if(S3.orbit&&S3.orbit.moved)return;
 const flow=target.closest?.('.flow-svg');if(flow){const at=flowAt(flow,x,y);if(at)flowFocus(flow,at.id,at.d,x,y);else if(hoverKey)clearViz();return}
 const t=target.closest?.('.hm-cell,.hm-day,.rel-node,.rel-edge,.rel-row');
 if(!t){if(hoverKey)clearViz();return}
 if(t.matches('.hm-cell'))hoverCell(t,x,y);else if(t.matches('.hm-day'))hoverDay(t,x,y);else if(t.matches('.rel-node'))hoverNode(t,x,y);else if(t.matches('.rel-edge'))hoverEdge(nearestEdge(x,y)??Number(t.dataset.edge),x,y);else hoverEdge(Number(t.dataset.edge),x,y,false)}
document.addEventListener('pointerover',e=>{if(e.pointerType==='touch')return;vizTarget(e.target,e.clientX,e.clientY)});
document.addEventListener('pointermove',e=>{
 if(S3.orbit&&S3.svg){const o=S3.orbit,dx=e.clientX-o.sx,dy=e.clientY-o.sy;if(!o.moved&&Math.hypot(dx,dy)>5){o.moved=true;clearViz();S3.svg.classList.add('panning');S3.svg.setPointerCapture?.(e.pointerId)}
  if(o.moved){S3.yaw=o.yaw-dx*.0075;S3.pitch=Math.max(.5,Math.min(1.4,o.pitch+dy*.005));wakeGraph()}return}
 if(e.pointerType==='touch')return;const t=e.target.closest?.('.flow-svg,.hm-cell,.hm-day,.rel-edge,.rel-node');if(t&&(tip.classList.contains('on')||t.matches('.flow-svg')))vizTarget(e.target,e.clientX,e.clientY)});
document.addEventListener('pointerdown',e=>{const svg=e.target.closest?.('.rel-svg.scene');if(!svg||e.button)return;const n=e.target.closest('.rel-node');S3.orbit={sx:e.clientX,sy:e.clientY,yaw:S3.yaw,pitch:S3.pitch,moved:false,id:n?Number(n.dataset.id):0};if(n)n.focus({preventScroll:true});if(e.pointerType!=='touch')e.preventDefault()});
const endPointer=e=>{if(!S3.orbit)return;const {id,moved}=S3.orbit;S3.orbit=null;S3.svg?.classList.remove('panning');if(moved)S3.swallow=performance.now();else if(id&&e.type==='pointerup')toggleRelation(id);wakeGraph()};
document.addEventListener('pointerup',endPointer);document.addEventListener('pointercancel',endPointer);
document.addEventListener('click',e=>{if(S3.swallow&&performance.now()-S3.swallow<350&&e.target.closest?.('.rel-stage')){e.stopPropagation();e.preventDefault()}S3.swallow=0},true);
document.addEventListener('wheel',e=>{const svg=e.target.closest?.('.rel-svg.scene');if(!svg||!(e.ctrlKey||e.metaKey))return;e.preventDefault();zoomGraph(Math.exp(-e.deltaY*.0022))},{passive:false});
document.addEventListener('dblclick',e=>{if(e.target.closest?.('.rel-svg.scene')&&!e.target.closest('.rel-node,.rel-edge'))resetGraph()});
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){stopPreview();if(stage===1)render()}
 if(document.hidden&&voiceSession?.active)voiceSession.stop('화면을 떠나서 마이크를 껐어. 다시 켜면 이어서 대화할 수 있어.');
 if(!document.hidden)wakeGraph();
});
window.addEventListener('pagehide',()=>{stopPreview();if(voiceSession?.active)voiceSession.stop();});
document.documentElement.addEventListener('pointerleave',clearViz);
window.addEventListener('scroll',()=>{if(tip.classList.contains('on'))clearViz()},{passive:true,capture:true});
document.addEventListener('focusin',e=>{const flow=e.target.closest?.('.flow-svg');if(flow&&flow.matches(':focus-visible')){const care=careItems()[0];flowKey={id:care?care.studentId:1,d:9};flowStep(flow,'');return}
 const t=e.target.closest?.('.hm-cell,.rel-node,.rel-row');if(!t||!t.matches(':focus-visible'))return;const box=t.getBoundingClientRect();vizTarget(t,box.left+box.width/2,box.bottom-6)});
document.addEventListener('focusout',e=>{if(e.target.closest?.('.hm-cell,.rel-node,.rel-row,.flow-svg'))clearViz()});
document.addEventListener('keydown',e=>{const flow=e.target.closest?.('.flow-svg');if(flow){if(e.key.startsWith('Arrow')){e.preventDefault();flowStep(flow,e.key)}else if(e.key==='Enter'||e.key===' '){e.preventDefault();detail(flowKey.id)}return}
 const cell=e.target.closest?.('.hm-cell');if(!cell||!e.key.startsWith('Arrow'))return;const step={ArrowLeft:[0,-1],ArrowRight:[0,1],ArrowUp:[-1,0],ArrowDown:[1,0]}[e.key],next=cell.closest('.hm').querySelector(`.hm-cell[data-r="${Number(cell.dataset.r)+step[0]}"][data-c="${Number(cell.dataset.c)+step[1]}"]`);if(next){e.preventDefault();next.focus()}});

window.addEventListener('hashchange',()=>{if(location.hash===stateHash())return;if(applyHash()){closeOverlay();render();window.scrollTo(0,0)}});
PILOT.attach({getData:()=>data,applyState:next=>{data=next;RECORDS.ensure();render()},isEditing:()=>!!overlays.innerHTML||stage===2,toast});
applyHash();
render();
AI.init().then(()=>{if(AI.state.live||AI.state.error)renderKeepingInput()});
})();
