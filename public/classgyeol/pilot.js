/* 로그인 후에만 학급 화면을 여는 한 반 운영용 진입점. 개인정보는 브라우저 저장소에 쓰지 않습니다. */
(()=>{
 const C=window.ClassGyeolPilotCore,app=document.querySelector('#app');
 const e=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const P=window.ClassGyeolPilot={user:null,csrfToken:null,data:null,classroom:null,revision:0,ready:false,queue:[],busy:false,status:'loading',error:'',backupError:'',backupMode:'',hooks:null};let loginConfig,loaded=false,lastLocal=null,serverData=null,cards=[];
 let teacherIntent='login',loginBusy=false,configLoading=false,googleRender=0,gisPromise=null;
 async function request(path,body,options={}){const res=await fetch(path,{credentials:'same-origin',cache:'no-store',...options,method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'Content-Type':'application/json','X-CSRF-Token':P.csrfToken||''}),...options.headers},...(body===undefined?{}:{body:JSON.stringify(body)})});let data;try{data=await res.json()}catch{data={error:'서버 응답을 읽지 못했어요.'}}if(!res.ok){const err=new Error(data.error||data.message||'요청을 처리하지 못했어요.');err.status=res.status;err.detail=data;throw err}return data;}
 P.request=request;
 const logo=()=>`<a class="lobby-brand" href="./index.html" aria-label="클래스결 홈"><img src="./favicon.svg" alt="" width="40" height="40"><span>클래스결</span></a>`;
 function landing(message=''){
  document.body.classList.add('pilot-auth');
  document.querySelector('#pilot-session')?.remove();
  const glyph=(name,size=18)=>window.ClassGyeolIcons?.icon(name,size)||'';
  const date=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'long',day:'numeric',weekday:'long'}).format(new Date());
  app.innerHTML=`
    <header class="lobby-header"><div class="lobby-header-inner">${logo()}
      <nav aria-label="주 메뉴"><a class="lobby-current" href="./index.html" aria-current="page">우리 교실</a><a href="./characters.html">마음 친구들</a></nav>
      <a class="lobby-demo" href="./demo/index.html#teacher">${glyph('grid',16)} 학급 시연</a>
    </div></header>
    <main class="lobby-main" id="main">
      <section class="lobby-hero" aria-labelledby="lobby-title">
        <div class="lobby-hero-copy"><p class="lobby-date">${glyph('calendar',16)} ${date}</p>
          <h1 id="lobby-title">오늘은 어떤<br><em>마음이야?</em></h1>
          <p class="lobby-intro">기쁜 일도, 아직 말로 하기 어려운 마음도.<br>오늘은 어떤 친구와 이야기해 볼까?</p>
          <a class="lobby-try" href="./demo/index.html#student">${glyph('chat',17)} 대화 체험하기</a>
        </div>
        <div class="lobby-art"><img class="lobby-illustration" src="./assets/friends-talking.webp" width="1200" height="800" fetchpriority="high" alt="콩이가 두 손을 펴고 이야기하자 토리가 귀를 쫑긋 세워 들어요."></div>
      </section>
      <section class="pilot-login lobby-entry" aria-labelledby="entry-title">
        <h2 class="lobby-section-head" id="entry-title">우리 반에 들어가기<span class="lobby-entry-rule" aria-hidden="true"></span></h2>
        ${message?`<div class="pilot-error" role="alert">${e(message)}</div>`:''}
        <div class="lobby-entry-grid">
          <form id="pilot-student-login" class="entry-card student-entry">
            <div class="entry-heading"><div class="entry-icon">${glyph('chat',23)}</div><div><h3>학생 입장</h3><p>선생님이 나눠 준 개인 코드로 들어가요.</p></div></div>
            <label for="access-code">내 접속 코드</label>
            <div class="code-line"><input id="access-code" name="accessCode" maxlength="20" inputmode="text" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="12자리 개인 코드" required aria-describedby="code-help"><button class="btn primary" type="submit">친구 만나기</button></div>
            <p id="code-help">코드를 잊었다면 선생님께 물어봐 주세요.</p>
          </form>
          <div class="entry-card pilot-login-teacher">
            <div class="entry-heading"><div class="entry-icon">${glyph('users',23)}</div><div><h3>선생님 입장</h3><p>구글 계정으로 우리 반 마음을 살펴봐요.</p></div></div>
            <div id="teacher-auth-options"></div><div id="google-signin"></div>
            <div id="google-status" class="pilot-muted" role="status">로그인 설정을 확인하고 있어요…</div><small id="teacher-access-hint"></small>
          </div>
        </div>
      </section>
      <footer class="lobby-footer">${glyph('shield',15)} 학생은 자기 이야기만 볼 수 있어요. 공용 기기를 쓴 뒤에는 로그아웃해 주세요.</footer>
    </main>`;
  document.querySelector('#pilot-student-login').onsubmit=loginStudent;
  configureLogin();
 }
 function renderTeacherOptions(){
  const options=document.querySelector('#teacher-auth-options'),hint=document.querySelector('#teacher-access-hint');if(!options)return;
  const enabled=loginConfig?.signupEnabled===true;if(!enabled)teacherIntent='login';
  options.innerHTML=enabled?`<div class="pilot-auth-tabs" role="group" aria-label="교사 계정 접속"><button type="button" data-teacher-intent="login" aria-pressed="${teacherIntent==='login'}">로그인</button><button type="button" data-teacher-intent="signup" aria-pressed="${teacherIntent==='signup'}">회원가입</button></div>${teacherIntent==='signup'?'<div class="pilot-signup-notice"><p>구글 이름과 이메일을 교사 계정정보로 저장합니다. 가입 후 내 학급을 만들 수 있어요.</p><label class="pilot-consent"><input id="teacher-account-consent" type="checkbox"><span>교사용 계정을 만들고 이름·이메일을 계정정보로 저장하는 데 동의합니다.</span></label></div>':''}`:'';
  if(hint)hint.textContent=enabled?(teacherIntent==='signup'?'교사용 계정을 새로 만듭니다.':'이미 가입한 교사 계정으로 로그인해 주세요.'):'초대받은 교사만 로그인할 수 있어요.';
 }
 async function loadGoogle(){
  if(window.google?.accounts?.id)return;
  if(!gisPromise)gisPromise=new Promise((resolve,reject)=>{let script=document.querySelector('#google-gis');if(!script){script=document.createElement('script');script.id='google-gis';script.src='https://accounts.google.com/gsi/client';script.async=true;document.head.append(script)}script.onload=resolve;script.onerror=()=>{gisPromise=null;reject(new Error('구글 로그인 화면을 불러오지 못했어요.'));};});
  await gisPromise;
 }
 async function renderGoogleButton(){
  const generation=++googleRender,container=document.querySelector('#google-signin'),status=document.querySelector('#google-status');if(!container||!status)return;container.innerHTML='';
  const config=loginConfig,intent=teacherIntent;
  if(!config){status.textContent='로그인 설정을 확인하고 있어요…';return;}
  if(!config.googleReady){status.innerHTML='<strong>구글 로그인 연결 준비 중</strong><br>연결을 마치면 교사 계정을 사용할 수 있어요.';return;}
  if(intent==='signup'&&(!config.signupEnabled||!config.consentVersion)){status.textContent='회원가입 설정을 확인해 주세요.';return;}
  if(intent==='signup'&&!document.querySelector('#teacher-account-consent')?.checked){status.textContent='계정정보 저장에 동의한 뒤 구글로 회원가입해 주세요.';return;}
  status.textContent='구글 버튼을 불러오고 있어요…';
  try{await loadGoogle();if(generation!==googleRender||config!==loginConfig||intent!==teacherIntent||loginBusy)return;status.textContent='';google.accounts.id.initialize({client_id:config.googleClientId,nonce:config.nonce,callback:value=>loginGoogle(value,{intent,config,generation}),auto_select:false});google.accounts.id.renderButton(container,{theme:'outline',size:'large',text:intent==='signup'?'signup_with':'signin_with',locale:'ko',width:Math.min(320,container.clientWidth||300)});}
  catch(err){if(generation===googleRender)status.textContent=err.message;}
 }
 async function configureLogin(){
  if(configLoading)return;configLoading=true;loginConfig=null;++googleRender;const container=document.querySelector('#google-signin');if(container)container.innerHTML='';
  try{loginConfig=await request('/api/auth/config');renderTeacherOptions();await renderGoogleButton();}
  catch(err){const status=document.querySelector('#google-status');if(status)status.textContent=err.message;}
  finally{configLoading=false;}
 }
 async function loginStudent(evt){evt.preventDefault();const code=new FormData(evt.target).get('accessCode').replace(/[\s-]/g,'').toUpperCase();if(!/^[A-Z0-9]{12}$/.test(code)){loginError('접속 코드 12자리를 다시 확인해 주세요.');return}await login('/api/auth/student',{accessCode:code});}
 async function loginGoogle(value,context){
  if(loginBusy||configLoading)return;
  if(!context||context.generation!==googleRender||context.config!==loginConfig||context.intent!==teacherIntent){loginError('접속 방식을 바꿨어요. 구글 버튼을 다시 눌러 주세요.');return;}
  if(!value?.credential){loginError('구글 계정을 다시 선택해 주세요.');return;}
  const body={credential:value.credential,intent:context.intent};
  if(context.intent==='signup'){
   if(!loginConfig.signupEnabled||!loginConfig.consentVersion||!document.querySelector('#teacher-account-consent')?.checked){loginError('계정정보 저장 동의를 확인한 뒤 구글 버튼을 다시 눌러 주세요.');await configureLogin();return;}
   body.acceptAccountCreation=true;body.consentVersion=loginConfig.consentVersion;
  }
  await login('/api/auth/google',body);
 }
 document.addEventListener('click',async evt=>{const tab=evt.target.closest?.('[data-teacher-intent]');if(!tab||loginBusy||configLoading||!loginConfig?.signupEnabled)return;const intent=tab.dataset.teacherIntent;if(!['login','signup'].includes(intent)||intent===teacherIntent)return;teacherIntent=intent;renderTeacherOptions();await configureLogin();});
 document.addEventListener('change',evt=>{if(evt.target.id==='teacher-account-consent'&&!loginBusy)renderGoogleButton();});
 function loginError(message){document.querySelector('.pilot-login .pilot-error')?.remove();const el=document.createElement('div');el.className='pilot-error';el.setAttribute('role','alert');el.textContent=message;document.querySelector('.pilot-login h2')?.after(el);}
 async function login(path,body){
  if(loginBusy)return;if(!loginConfig||configLoading){loginError('로그인 설정을 확인하고 있어요. 잠시 후 다시 시도해 주세요.');return;}
  loginBusy=true;++googleRender;const enabledSignup=loginConfig.signupEnabled===true,buttons=[...document.querySelectorAll('.pilot-login button')];buttons.forEach(x=>x.disabled=true);const container=document.querySelector('#google-signin');if(container)container.innerHTML='';
  try{const session=await request(path,{...body,csrfToken:loginConfig.csrfToken});await enter(session);}
  catch(err){if(path==='/api/auth/google'&&err.detail?.code==='SIGNUP_REQUIRED'&&enabledSignup){teacherIntent='signup';loginError('아직 가입하지 않은 계정이에요. 아래 동의를 확인하고 구글 회원가입 버튼을 다시 눌러 주세요.');}else loginError(err.message);loginBusy=false;await configureLogin();}
  finally{loginBusy=false;buttons.forEach(x=>x.disabled=false);}
 }
 async function enter(session){P.user=session.user;P.csrfToken=session.csrfToken;const state=await request('/api/state');if(state.needsSetup){setup();return}setState(state);await boot();}
 function setState(state){const calendar=window.ClassGyeolData,dates=state.data?.historyDates;if(Array.isArray(dates)&&dates.length===10){calendar.dates.splice(0,10,...dates);calendar.days.splice(0,10,...dates.map(d=>`${Number(d.slice(5,7))}/${Number(d.slice(8))}`));calendar.weekdays.splice(0,10,...dates.map(d=>['일','월','화','수','목','금','토'][new Date(d+'T12:00:00Z').getUTCDay()]));}P.data=C.copy(state.data);serverData=C.copy(state.data);lastLocal=C.copy(state.data);P.classroom=state.classroom;P.revision=state.revision;}
 function setup(message=''){document.body.classList.add('pilot-auth');app.innerHTML=`<main class="pilot-setup" id="main">${logo()}<div class="pilot-setup-card"><div class="pilot-eyebrow">한 반 운영 준비</div><h1>우리 반을 만들어 주세요.</h1><p>학생 이름과 번호를 등록하면 학생별 개인 접속 코드를 한 번 발급해 드려요.</p>${message?`<div class="pilot-error" role="alert">${e(message)}</div>`:''}<form id="pilot-class-form"><div class="pilot-fields"><div><label for="setup-class">학급 이름</label><input id="setup-class" name="className" maxlength="30" placeholder="예: 1학년 2반" required></div><div><label for="setup-year">학년도</label><input id="setup-year" name="academicYear" type="number" min="2020" max="2100" value="${new Date().getFullYear()}" required></div></div><label for="setup-roster">학생 명단 · 한 줄에 한 명</label><textarea id="setup-roster" name="roster" rows="9" placeholder="1 김○○&#10;2 이○○&#10;…" required></textarea><p class="pilot-muted">번호와 이름을 쓰거나, 이름만 차례대로 써 주세요. 1명부터 40명까지 등록할 수 있어요.</p><div class="pilot-actions"><button type="button" class="btn secondary" data-pilot="logout">로그아웃</button><button type="submit" class="btn primary">우리 반 만들기</button></div></form><p class="pilot-muted pilot-withdraw">클래스결을 더 사용하지 않는다면 <button type="button" class="pilot-withdraw-link" data-pilot="delete-account">교사 계정 탈퇴</button>로 계정정보를 삭제할 수 있어요.</p></div></main>`;document.querySelector('#pilot-class-form').onsubmit=async evt=>{evt.preventDefault();const f=new FormData(evt.target);const lines=String(f.get('roster')).trim().split(/\r?\n/).filter(x=>x.trim());const students=lines.map((line,i)=>{const m=line.trim().match(/^(\d{1,2})[\s.,:]+(.+)$/);return {seat:m?Number(m[1]):i+1,name:(m?m[2]:line).trim()}});if(!students.length||students.length>40||students.some(s=>s.seat<1||s.seat>40||!s.name)||new Set(students.map(s=>s.seat)).size!==students.length){showNotice('학생 번호는 1~40 사이의 서로 다른 번호로 입력해 주세요.');return}const button=evt.target.querySelector('[type=submit]');button.disabled=true;try{const result=await request('/api/classroom',{className:f.get('className'),academicYear:Number(f.get('academicYear')),students});setState(result);cards=result.accessCodes||[];await boot();showCards(cards);}catch(err){showNotice(err.message)}finally{button.disabled=false;}};}
 async function boot(){P.ready=true;document.body.classList.remove('pilot-auth');P.status='saved';if(!loaded){await new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='./app.js?v=20261123dialog2';s.onload=resolve;s.onerror=reject;document.body.append(s)});loaded=true;}else P.hooks?.applyState(P.data);sessionBar();}
 P.attach=hooks=>{P.hooks=hooks;sessionBar();};
 P.deleteCheckins=async function(studentId,ids){
  if(P.busy||P.queue.length)throw new Error('저장 중인 변경을 마친 뒤 다시 시도해 주세요.');
  P.busy=true;
  try{
   const {deleted}=await request('/api/teacher/checkins/delete',{studentId,ids});
   const fresh=await request('/api/state');
   P.revision=fresh.revision;serverData=C.copy(fresh.data);
   const local=P.hooks.getData();
   // Keep any unsaved teacher edits while refreshing student-owned records and their summaries.
   for(const key of ['students','checkins','notifications'])local[key]=fresh.data[key];
   // A relation judgement goes away with the conversation it was made about.
   const live=new Set(fresh.data.checkins.map(c=>c.id));local.relations=(local.relations||[]).filter(r=>live.has(r.checkinId));
   P.data=local;
   P.hooks.applyState(local);
   return deleted;
  }finally{P.busy=false;sessionBar();if(P.queue.length)drain();}
 };
 P.deleteReflections=async function(studentId,ids){
  if(P.busy||P.queue.length)throw new Error('저장 중인 변경을 마친 뒤 다시 시도해 주세요.');
  P.busy=true;
  try{
   const {deleted}=await request('/api/teacher/reflections/delete',{studentId,ids});
   const fresh=await request('/api/state');
   P.revision=fresh.revision;serverData=C.copy(fresh.data);
   const local=P.hooks.getData();
   // Keep unsaved teacher edits; only student-owned reflections and their notices are refreshed.
   local.records.reflections=fresh.data.records.reflections;local.notifications=fresh.data.notifications;
   P.data=local;
   P.hooks.applyState(local);
   return deleted;
  }finally{P.busy=false;sessionBar();if(P.queue.length)drain();}
 };
 function leave(){cards=[];P.queue.splice(0).forEach(x=>x.resolve({saved:false}));P.data=serverData=lastLocal=null;P.ready=false;window.ClassGyeolAI?.stopSpeaking();location.replace('/classgyeol/');}
 function eraseSection(status){
  const recovery=status.mode==='provider-time-travel'?`서버 복구 기능에는 삭제 후에도 최근 ${e(status.retentionDays||7)}일 동안 남아 있을 수 있어요.`:'이 반의 서버 백업 파일도 함께 지워요.';
  return `<section class="pilot-erase"><h3>기록 삭제</h3><p class="pilot-muted">전출한 학생은 위 명단에서 한 명씩 삭제해요. 학년을 마치면 학급 전체를 삭제해 주세요. 삭제한 기록은 이 화면에서 되돌릴 수 없어요. ${recovery}</p><div class="pilot-erase-actions"><button class="btn secondary pilot-danger-button" data-pilot="delete-classroom">학급 전체 삭제</button><button class="btn secondary pilot-danger-button" data-pilot="delete-account">교사 계정 탈퇴</button></div></section>`;
 }
 function sessionBar(){if(!P.user||!P.ready)return;let bar=document.querySelector('#pilot-session');if(!bar){bar=document.createElement('div');bar.id='pilot-session';document.body.prepend(bar)}const labels={loading:'불러오는 중',pending:'저장 대기 중',saving:'서버에 저장 중…',saved:'서버에 저장됨',error:'저장되지 않음',conflict:'기록 충돌 · 확인 필요'};bar.className='pilot-session '+P.status;bar.innerHTML=`<span class="pilot-account"><i aria-hidden="true"></i>${e(P.user.role==='teacher'?P.user.email:(P.user.name||'학생'))}</span><span class="pilot-save" role="status" aria-live="polite">${labels[P.status]||''}${P.backupError&&P.user.role==='teacher'?' · 백업 재시도 필요':''}${P.error?` · ${e(P.error)}`:''}</span><span class="pilot-session-actions">${P.queue.length?'<button data-pilot="retry">다시 저장</button>':''}<button data-pilot="refresh">새 기록 확인</button>${P.user.role==='teacher'?'<button data-pilot="manage">접속 코드 · 백업</button>':''}<button data-pilot="logout">로그아웃</button></span>`;}
 P.save=function(data){const local=C.copy(data),base=lastLocal;lastLocal=local;let tasks;if(P.user.role==='student')tasks=C.studentMutations(base,local,P.user.seat||local.students[0]?.id);else tasks=[{teacher:true,base,local}];if(!tasks.length)return Promise.resolve({saved:true});let resolve;const promise=new Promise(r=>resolve=r);P.queue.push({tasks,resolve});P.status='pending';P.error='';sessionBar();drain();return promise;};
 async function drain(){if(P.busy||!P.queue.length)return;P.busy=true;P.status='saving';P.error='';sessionBar();try{while(P.queue.length){const batch=P.queue[0];for(const task of batch.tasks){if(task.done)continue;if(task.teacher){let tries=0;while(true){const merged=C.mergeTeacher(task.base,task.local,serverData);if(merged.conflicts.length){const err=new Error('다른 화면에서 같은 기록을 수정했어요.');err.conflict=true;throw err}try{const saved=await request('/api/state',{revision:P.revision,data:merged.data});if(saved.backup){P.backupError=saved.backup.ok?'':saved.backup.error||'백업 재시도 필요';if(saved.backup.mode)P.backupMode=saved.backup.mode;}break}catch(err){if(err.status!==409||++tries>2)throw err;const fresh=await request('/api/state');P.revision=fresh.revision;serverData=C.copy(fresh.data);}}}else{const saved=await request(task.path,task.body);if(saved.backup){P.backupError=saved.backup.ok?'':saved.backup.error||'백업 재시도 필요';if(saved.backup.mode)P.backupMode=saved.backup.mode;}}task.done=true;}const fresh=await request('/api/state');P.revision=fresh.revision;serverData=C.copy(fresh.data);P.classroom=fresh.classroom;P.queue.shift();batch.resolve({saved:true});}P.status='saved';P.error='';}catch(err){P.status=err.conflict||err.status===409?'conflict':'error';P.error=err.conflict?'다른 화면에서 같은 기록을 수정했어요. 새 기록을 확인해 주세요.':err.message;P.queue[0]?.resolve({saved:false,error:err.message});}finally{P.busy=false;sessionBar();}}
 async function refresh(){if(P.busy){showNotice('저장을 마친 뒤 다시 확인해 주세요.');return}if(P.queue.length&&!confirm('아직 서버에 저장되지 않은 변경이 있어요. 이 화면의 변경을 내려놓고 서버 기록을 불러올까요?'))return;if(P.hooks?.isEditing?.()){showNotice('작성 중인 내용을 마치거나 창을 닫은 뒤 새 기록을 확인해 주세요.');return}try{const state=await request('/api/state');P.queue.splice(0).forEach(x=>x.resolve({saved:false}));setState(state);P.hooks?.applyState(P.data);P.status='saved';P.error='';sessionBar();showNotice('서버의 최신 기록을 불러왔어요.');}catch(err){showNotice(err.message)}}
 async function logout(){if(P.queue.length&&!confirm('아직 저장되지 않은 변경이 있어요. 로그아웃할까요?'))return;try{await request('/api/auth/logout',{});cards=[];P.queue.splice(0).forEach(x=>x.resolve({saved:false}));P.data=serverData=lastLocal=null;P.user=null;P.csrfToken=null;P.ready=false;window.ClassGyeolAI?.stopSpeaking();location.replace('/classgyeol/');}catch(err){showNotice(err.message)}}
 function showNotice(text){if(P.hooks?.toast)P.hooks.toast(text,6500);else{let box=document.querySelector('.pilot-setup .pilot-error');if(!box){box=document.createElement('div');box.className='pilot-error';box.setAttribute('role','alert');document.querySelector('.pilot-setup-card')?.prepend(box)}if(box)box.textContent=text;else loginError(text);}}
 function dialog(title,html){document.querySelector('#pilot-dialog')?.remove();const d=document.createElement('dialog');d.id='pilot-dialog';d.className='pilot-dialog';d.innerHTML=`<div class="pilot-dialog-head"><h2>${e(title)}</h2><button aria-label="닫기" data-pilot="close-dialog">×</button></div>${html}`;document.body.append(d);d.showModal();d.addEventListener('click',evt=>{if(evt.target===d)d.close()});return d;}
 function download(name,text,type='text/plain;charset=utf-8'){const url=URL.createObjectURL(new Blob([text],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
 function showCards(list){cards=list;dialog('학생 개인 접속 코드',`<p class="pilot-muted">전체 코드는 지금 한 번만 볼 수 있어요. 학생에게 각자의 카드만 나눠 주세요. 새 코드를 발급하면 이전 코드는 사용할 수 없어요.</p><div class="pilot-code-cards">${list.map(x=>`<article><small>${e(P.classroom?.name||'우리 반')} · ${x.seat}번</small><h3>${e(x.name)}</h3><strong>${e(x.accessCode)}</strong><p>${e(location.origin+'/classgyeol/')}</p></article>`).join('')}</div><div class="pilot-actions"><button class="btn secondary" data-pilot="download-cards">코드 목록 내려받기</button><button class="btn primary" data-pilot="print-cards">카드 인쇄</button></div>`);}
 function backupSection(backups,status){
  if(status.mode==='provider-time-travel')return `<section class="pilot-backups"><h3>서버 기록 복구 안내</h3><p class="pilot-muted">Cloudflare D1 기본 복구 · 최근 ${e(status.retentionDays||7)}일 · 데이터베이스 전체</p><p>${e(status.message||'최근 7일의 데이터베이스 전체를 서비스 관리자가 복구할 수 있어요. 저장할 때마다 별도 백업 파일을 만들지는 않아요.')}</p><p class="pilot-muted">복구는 서비스 관리자가 진행해요. 여러 반을 포함한 데이터베이스 전체가 대상이며, 다른 반 기록에도 영향을 줄 수 있어요. 이 화면에서는 반별 백업 파일 내려받기나 복원을 제공하지 않아요.</p></section>`;
  return `<section class="pilot-backups"><h3>서버 자동 백업</h3><p class="pilot-muted">한 해의 기록을 서버에 모아 볼 수 있어요. 저장할 때마다 자동 백업을 시도하며, 최근 20개와 최근 30일의 날짜별 마지막 백업을 보관해요.</p><p>${e(status.message||(status.ready?'기록 저장 시 자동 백업 사용 중':'자동 백업 설정을 확인해 주세요.'))}</p><button class="btn secondary" data-pilot="backup-create">지금 백업 만들기</button><div class="pilot-backup-list">${backups.length?backups.map(x=>`<div><span>${e(x.createdAt?new Date(x.createdAt).toLocaleString('ko-KR'):x.id)}${x.size?` · ${Math.ceil(x.size/1024)}KB`:''}</span><span><a href="/api/backups/${encodeURIComponent(x.id)}" class="btn secondary small" download>내려받기</a><button class="btn secondary small" data-pilot="backup-restore" data-id="${e(x.id)}">복원</button></span></div>`).join(''):'<p class="pilot-muted">아직 만들어진 백업이 없어요.</p>'}</div></section>`;
 }
 async function manage(){
  if(P.user.role!=='teacher')return;dialog('우리 반 접속과 보관',`<p class="pilot-muted">서버 상태를 확인하고 있어요…</p>`);
  try{const [fresh,b]=await Promise.all([request('/api/state'),request('/api/backups')]);P.classroom=fresh.classroom;const status=b.status||{};P.backupMode=status.mode||'on-save';dialog('우리 반 접속과 보관',`<section><h3>학생 개인 코드</h3><p class="pilot-muted">등록된 학생만 자신의 기록에 접속할 수 있어요. 코드를 잊은 학생에게 새로 발급해 주세요.</p><div class="pilot-roster">${(fresh.classroom.roster||[]).map(x=>`<div><span>${x.seat}번 <strong>${e(x.name)}</strong></span><span class="pilot-roster-actions"><button class="btn secondary small" data-pilot="rotate" data-id="${e(x.id)}">새 코드 발급</button><button class="btn secondary small pilot-danger-button" data-pilot="delete-student" data-id="${e(x.id)}" data-seat="${x.seat}" data-name="${e(x.name)}">학생 삭제</button></span></div>`).join('')}</div></section>${backupSection(b.backups||[],status)}${eraseSection(status)}`);}
  catch(err){dialog('우리 반 접속과 보관',`<p class="pilot-error">${e(err.message)}</p>`);}
 }
 document.addEventListener('click',async evt=>{const el=evt.target.closest('[data-pilot]');if(!el)return;const action=el.dataset.pilot;try{if(P.backupMode==='provider-time-travel'&&['backup-create','backup-restore'].includes(action))throw new Error('최근 7일의 데이터베이스 전체 복구는 서비스 관리자에게 요청해 주세요. 이 화면에서는 별도 백업 파일을 만들거나 반별로 복원할 수 없어요.');if(action==='logout')await logout();if(action==='refresh')await refresh();if(action==='retry'){if(P.status==='conflict'){showNotice('같은 기록이 바뀌었어요. 현재 창을 닫은 뒤 새 기록 확인을 눌러 주세요.');return}await drain()}if(action==='manage')await manage();if(action==='close-dialog')document.querySelector('#pilot-dialog')?.close();if(action==='download-cards')download('클래스결_학생접속코드.txt',cards.map(x=>`${x.seat}번 ${x.name}\t${x.accessCode}`).join('\n')+'\n'+location.origin+'/classgyeol/');if(action==='print-cards')window.print();if(action==='rotate'){if(!confirm('이 학생의 이전 접속 코드를 해제하고 새 코드를 만들까요?'))return;const result=await request('/api/student/code',{studentId:el.dataset.id});showCards([{...result.student,accessCode:result.accessCode}]);}
  if(action==='delete-student'){
   if(P.busy||P.queue.length)throw new Error('저장 중인 변경을 마친 뒤 다시 시도해 주세요.');
   if(P.hooks?.isEditing?.())throw new Error('작성 중인 내용을 마치거나 열어 둔 창을 닫은 뒤 다시 시도해 주세요.');
   const name=el.dataset.name||'';
   const typed=prompt(`${el.dataset.seat}번 ${name} 학생을 명단에서 지우고, 이 학생의 대화·행사 소감·관찰 기록·행발 초안을 모두 삭제합니다. 삭제한 기록은 되돌릴 수 없어요.\n\n계속하려면 학생 이름을 그대로 입력해 주세요.`);
   if(typed===null)return;
   if(typed.trim()!==name)throw new Error('입력한 이름이 달라 삭제하지 않았어요.');
   el.disabled=true;
   await request('/api/teacher/students/delete',{studentId:el.dataset.id,confirmName:typed.trim()});
   setState(await request('/api/state'));P.hooks?.applyState(P.data);P.status='saved';P.error='';sessionBar();
   await manage();showNotice(`${name} 학생과 이 학생의 기록을 삭제했어요.`);
  }
  if(action==='delete-classroom'){
   if(P.busy||P.queue.length)throw new Error('저장 중인 변경을 마친 뒤 다시 시도해 주세요.');
   const name=P.classroom?.name||'';
   const typed=prompt(`'${name}' 학급의 학생 명단과 접속 코드, 모든 대화·행사 소감·누가기록·행발 초안을 삭제합니다. 삭제한 기록은 되돌릴 수 없어요. 교사 계정은 남아 새 학급을 만들 수 있어요.\n\n계속하려면 학급 이름을 그대로 입력해 주세요.`);
   if(typed===null)return;
   if(typed.trim()!==name)throw new Error('입력한 학급 이름이 달라 삭제하지 않았어요.');
   el.disabled=true;
   await request('/api/teacher/classroom/delete',{confirmName:typed.trim()});
   leave();
  }
  if(action==='delete-account'){
   if(P.busy||P.queue.length)throw new Error('저장 중인 변경을 마친 뒤 다시 시도해 주세요.');
   const email=P.user?.email||'';
   const typed=prompt(`교사 계정(${email})과 이 계정의 학급, 학생 명단, 모든 기록을 삭제합니다. 삭제한 기록은 되돌릴 수 없어요.\n\n계속하려면 계정 이메일을 그대로 입력해 주세요.`);
   if(typed===null)return;
   if(typed.trim().toLowerCase()!==email.toLowerCase())throw new Error('입력한 이메일이 달라 삭제하지 않았어요.');
   el.disabled=true;
   await request('/api/teacher/account/delete',{confirmEmail:typed.trim()});
   leave();
  }
  if(action==='backup-create'){el.disabled=true;await request('/api/backups',{action:'create'});P.backupError='';sessionBar();await manage();showNotice('서버 백업을 만들었어요.')}if(action==='backup-restore'){if(P.queue.length)throw new Error('저장 중인 내용을 먼저 마쳐 주세요.');if(!confirm('학급 전체 기록(학생 이야기·행사 소감·교사 기록)을 선택한 백업 시점으로 되돌립니다. 이후 기록이 화면에서 사라지며, 복원 전 현재 기록은 백업합니다. 계속할까요?'))return;await request('/api/backups',{action:'restore',backupId:el.dataset.id,confirm:true,revision:(await request('/api/state')).revision});document.querySelector('#pilot-dialog')?.close();await refresh();}}catch(err){showNotice(err.message)}finally{el.disabled=false}});
 window.addEventListener('online',()=>{if(P.queue.length&&P.status!=='conflict')drain()});window.addEventListener('beforeunload',evt=>{if(P.queue.length){evt.preventDefault();evt.returnValue=''}});
 (async()=>{if(!/^https?:$/.test(location.protocol)){document.body.classList.add('pilot-auth');app.innerHTML=`<main class="pilot-setup">${logo()}<div class="pilot-setup-card"><h1>서버 주소로 접속해 주세요.</h1><p>로그인과 기록 보관을 위해 웹앱 서버가 필요해요. 파일을 직접 열면 학생 기록을 불러오지 않아요.</p></div></main>`;return}app.innerHTML='<main class="pilot-loading" id="main">우리 반 접속을 확인하고 있어요…</main>';try{const session=await request('/api/auth/session');if(session.authenticated)await enter(session);else landing();}catch(err){landing(err.message)}})();
})();
