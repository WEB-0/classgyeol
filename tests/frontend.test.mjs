import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const src=name=>readFileSync(new URL('../public/classgyeol/'+name,import.meta.url),'utf8');
const coreContext=vm.createContext({});vm.runInContext(src('pilot-core.js'),coreContext);const C=coreContext.ClassGyeolPilotCore;
const plain=x=>JSON.parse(JSON.stringify(x));
const base=()=>({version:2,className:'우리 반',teacher:'교사',students:[{id:7,name:'내 학생',history:Array(10).fill(null)}],notes:[],checkins:[],reviewed:[],acknowledged:[],notifications:[],records:{events:[],reflections:[],observations:[],behaviorDrafts:[],monthlyTarget:2}});
test('teacher requests exclude every student-origin and private runtime field',()=>{const d=base();d.checkins=[{id:'original',messages:['private']}];d.notifications=[{id:'notice'}];d.records.reflections=[{id:'student-quote',text:'private'}];const payload=plain(C.teacherData(d));assert.deepEqual(Object.keys(payload).sort(),['acknowledged','className','notes','records','reviewed','teacher']);assert.equal(payload.students,undefined);assert.equal(payload.checkins,undefined);assert.equal(payload.records.reflections,undefined);assert.equal(payload.notifications,undefined);});
test('student append payload derives own changes only and strips teacher fields',()=>{const b=base(),d=base();d.checkins=[{id:'own',studentId:7,mood:3,topic:'hamster',date:'forged',flagged:false,messages:[{role:'meta',text:'meta'},{role:'user',text:'내 이야기'}]},{id:'other',studentId:8,mood:1,topic:'cat',messages:[]}];d.records.reflections=[{id:'r-own',studentId:7,eventId:'event-1',text:'내 소감',source:'teacher'},{id:'r-other',studentId:8,eventId:'event-1',text:'타인 소감'}];d.notes=[{id:'forged',text:'교사 수정'}];const requests=plain(C.studentMutations(b,d,7));assert.equal(requests.length,2);assert.deepEqual(requests[0],{path:'/api/student/checkin',body:{clientId:'own',mood:3,topic:'hamster',messages:[{role:'user',text:'내 이야기'}]}});assert.deepEqual(requests[1],{path:'/api/student/reflection',body:{clientId:'r-own',eventId:'event-1',text:'내 소감'}});assert.deepEqual(plain(C.studentMutations(d,d,7)),[]);});
test('teacher merges concurrent independent edits while preserving student changes',()=>{const b=base(),l=base(),r=base();l.records.events=[{id:'local-event',title:'운동회'}];r.notes=[{id:'remote-note',text:'직접 관찰'}];r.checkins=[{id:'new-checkin',studentId:7}];const merged=plain(C.mergeTeacher(b,l,r));assert.deepEqual(merged.conflicts,[]);assert.equal(merged.data.records.events[0].title,'운동회');assert.equal(merged.data.notes[0].text,'직접 관찰');assert.equal(merged.data.checkins,undefined);});
test('same teacher record edited in two screens reports conflict',()=>{const b=base();b.notes=[{id:'n1',text:'원문'}];const l=structuredClone(b),r=structuredClone(b);l.notes[0].text='화면 하나';r.notes[0].text='화면 둘';const merged=plain(C.mergeTeacher(b,l,r));assert.ok(merged.conflicts.includes('notes.n1.text'));assert.equal(merged.data.notes[0].text,'화면 둘');});
function node(){return {innerHTML:'',textContent:'',dataset:{},style:{},classList:{add(){},remove(){},contains(){return false}},append(){},appendChild(){},prepend(){},after(){},remove(){},setAttribute(){},querySelector(){return null},querySelectorAll(){return []},addEventListener(){},contains(){return false},focus(){}};}
function browser(role='student',seed) {const nodes=new Map([['#app',node()],['#overlay-root',node()],['#toast',node()]]),listeners={};const document={title:'',body:node(),documentElement:node(),activeElement:null,createElement:node,querySelector:s=>nodes.get(s)||null,querySelectorAll:()=>[],addEventListener:(type,fn)=>(listeners[type]??=[]).push(fn)};const data=base();seed?.(data);const context={document,console,Intl,Date,URL,Blob,setTimeout:()=>1,clearTimeout(){},requestAnimationFrame(){},matchMedia:()=>({matches:true}),location:{hash:'#/settings',protocol:'https:'},history:{replaceState(){}},localStorage:{getItem:key=>{assert.equal(key,'classgyeol-voice');return null},setItem:key=>assert.equal(key,'classgyeol-voice')},crypto:{randomUUID:()=> 'new-id'},innerWidth:1200,innerHeight:900};context.window=context;context.addEventListener=()=>{};context.scrollTo=()=>{};context.ClassGyeolPilot={ready:true,data,user:{role,seat:7,email:role==='teacher'?'teacher@example.invalid':undefined},classroom:{academicYear:2026},status:'saved',save:async()=>({saved:true}),attach(hooks){context.hooks=hooks}};context.ClassGyeolCharacters={sync(){}};context.ClassGyeolAI={state:{live:false,error:''},init:async()=>({}),stopSpeaking(){},cancelRecording(){}};context.ClassGyeolIcons={icon:()=>'',brand:'클래스결',mood:()=>'',moodColors:['','#1','#2','#3','#4','#5'],moodLabels:['','힘듦','조금 힘듦','보통','좋음','아주 좋음'],animal:()=>''};vm.createContext(context);vm.runInContext(src('data.js'),context);vm.runInContext(src('records.js'),context);vm.runInContext(src('relations.js'),context);vm.runInContext(src('app.js'),context);return {context,nodes,listeners};}
test('student hash cannot open teacher screen or roster selector',()=>{const {nodes,context,listeners}=browser();const html=nodes.get('#app').innerHTML;assert.match(html,/student-shell/);assert.doesNotMatch(html,/우리 반 설정|demo-student|선생님 화면|학생 화면 체험/);const forged={dataset:{action:'nav',view:'settings'},disabled:false};for(const fn of listeners.click)fn({target:{classList:{contains:()=>false},closest:s=>s==='[data-action]'?forged:null}});assert.match(nodes.get('#app').innerHTML,/student-shell/);assert.equal(context.ClassGyeolPilot.data.students.length,1);});
test('new teacher renders server roster count and no seeded history',()=>{const {nodes}=browser('teacher');const html=nodes.get('#app').innerHTML;assert.match(html,/우리 반 설정/);assert.match(html,/1명/);assert.doesNotMatch(html,/가상 학생|체험용 데이터|30명|10월 19일/);});
test('entry page loads authenticated bootstrap instead of app directly',()=>{const html=src('index.html');assert.match(html,/pilot\.js/);assert.doesNotMatch(html,/<script[^>]+src="\.\/app\.js/);assert.doesNotMatch(src('data.js'),/김하준|const roster=/);assert.doesNotMatch(src('pilot.js'),/localStorage|sessionStorage/);});

function clickAction(browser,action,extra={}){const el={dataset:{action,...extra},disabled:false};for(const fn of browser.listeners.click)fn({target:{classList:{contains:()=>false},closest:s=>s==='[data-action]'?el:null}});}
test('teacher can open every empty production view without seeded records',()=>{const b=browser('teacher');for(const view of ['home','calendar','ledger','behavior','heatmap','relations','students','notes','settings']){assert.doesNotThrow(()=>clickAction(b,'nav',{view}));assert.doesNotMatch(b.nodes.get('#app').innerHTML,/김하준|가상 학생|체험용 데이터/);}});
const relationClass=d=>{const blank=()=>Array(10).fill(null);d.students=[{id:1,name:'김도담',history:blank()},{id:2,name:'이마루',history:blank()},{id:3,name:'박가온',history:blank()}];d.relations=[];d.checkins=[{id:'s-1-a',studentId:1,mood:4,topic:'hamster',date:'2026-12-04T03:00:00Z',messages:[{role:'user',text:'마루랑 같이 축구했어.'}]},{id:'s-2-b',studentId:2,mood:2,topic:'cat',date:'2026-12-03T03:00:00Z',messages:[{role:'user',text:'도담이가 나를 놀렸어.'}]},{id:'s-2-c',studentId:2,mood:2,topic:'cat',date:'2026-12-04T04:00:00Z',messages:[{role:'user',text:'도담이가 또 내 지우개를 뺏었어.'}]}];};
test('relation map draws only the stories the teacher confirmed and saves each judgement',()=>{
 const b=browser('teacher',relationClass),saved=[],html=()=>b.nodes.get('#app').innerHTML,judged=()=>plain(b.context.ClassGyeolPilot.data.relations).map(({updatedAt,...x})=>x);
 b.context.ClassGyeolPilot.save=async data=>{saved.push(plain(data.relations));return {saved:true}};
 clickAction(b,'nav',{view:'relations'});
 assert.match(html(),/확인 전 3</);assert.match(html(),/확인 전 이야기 3건이 있어요/);assert.match(html(),/한 학생의 말만 담긴 것이라/);
 assert.doesNotMatch(html(),/class="rel-edge /);assert.doesNotMatch(html(),/놀렸어|축구했어/);
 clickAction(b,'relation-filter',{filter:'pending'});
 assert.match(html(),/마루랑 같이 축구했어\./);assert.match(html(),/도담이가 나를 놀렸어\./);
 assert.match(html(),/class="rel-act suggest" data-action="relation-set" data-rel="s-1-a:2" data-type="positive"/);
 assert.match(html(),/class="rel-act suggest" data-action="relation-set" data-rel="s-2-b:1" data-type="conflict"/);
 // Unreviewed stories are drawn in their own tab as one dotted line per direction, never as a relation.
 assert.equal(html().match(/class="rel-edge pending /g).length,2);assert.doesNotMatch(html(),/class="rel-edge (positive|conflict)/);
 clickAction(b,'relation-set',{rel:'s-2-b:1',type:'conflict'});clickAction(b,'relation-set',{rel:'s-2-c:1',type:'conflict'});
 assert.deepEqual(judged(),[{id:'s-2-b:1',checkinId:'s-2-b',studentId:2,target:1,type:'conflict'},{id:'s-2-c:1',checkinId:'s-2-c',studentId:2,target:1,type:'conflict'}]);
 assert.equal(saved.length,2);assert.match(html(),/확인 전 1</);
 clickAction(b,'relation-filter',{filter:'all'});
 assert.equal(html().match(/class="rel-edge conflict /g).length,1);assert.match(html(),/갈등 2회/);assert.doesNotMatch(html(),/축구했어/);
 clickAction(b,'relation-set',{rel:'s-1-a:2',type:'hidden'});
 assert.match(html(),/뺀 이야기 1</);assert.doesNotMatch(html(),/축구했어/);
 clickAction(b,'relation-filter',{filter:'hidden'});assert.match(html(),/축구했어/);assert.match(html(),/다시 확인하기/);
 clickAction(b,'relation-set',{rel:'s-1-a:2',type:''});
 assert.deepEqual(judged().map(x=>x.id),['s-2-b:1','s-2-c:1']);assert.match(html(),/모든 이야기/);assert.doesNotMatch(html(),/뺀 이야기/);
 // A judgement about a conversation the teacher erased no longer appears anywhere.
 b.context.hooks.applyState({...b.context.ClassGyeolPilot.data,checkins:b.context.ClassGyeolPilot.data.checkins.filter(c=>c.id!=='s-2-c')});
 assert.equal(html().match(/class="rel-edge conflict /g).length,1);assert.match(html(),/갈등 1회/);assert.doesNotMatch(html(),/지우개를 뺏었어/);
 clickAction(b,'relation-set',{rel:'unknown:9',type:'positive'});assert.equal(saved.length,4);
});
test('a student can neither open the relation map nor record a judgement',()=>{
 const b=browser('student',d=>{d.checkins=[{id:'s-7-a',studentId:7,mood:4,topic:'hamster',date:'2026-12-04T03:00:00Z',messages:[{role:'user',text:'도담이랑 놀았어.'}]}];});
 clickAction(b,'nav',{view:'relations'});clickAction(b,'relation-set',{rel:'s-7-a:1',type:'conflict'});
 assert.match(b.nodes.get('#app').innerHTML,/student-shell/);assert.doesNotMatch(b.nodes.get('#app').innerHTML,/관계결|확인 전/);assert.equal(b.context.ClassGyeolPilot.data.relations,undefined);
});
test('relation judgements from two screens merge and a withdrawn one is not resurrected',()=>{
 const one={id:'c1:2',checkinId:'c1',studentId:1,target:2,type:'positive'},two={id:'c2:3',checkinId:'c2',studentId:2,target:3,type:'conflict'};
 const b=base();b.relations=[one];const l=structuredClone(b),r=structuredClone(b);l.relations=[];r.relations.push(two);
 const merged=C.mergeTeacher(b,l,r);assert.deepEqual(plain(merged.conflicts),[]);assert.deepEqual(plain(merged.data.relations),[two]);
 assert.deepEqual(plain(C.teacherData(r)).relations,[one,two]);
 const changed=structuredClone(b),other=structuredClone(b);changed.relations[0].type='conflict';other.relations[0].type='hidden';
 assert.deepEqual(plain(C.mergeTeacher(b,changed,other).conflicts),['relations.c1:2.type']);
});
test('offline student records text without simulated AI replies',()=>{const b=browser();clickAction(b,'mood',{mood:'3'});clickAction(b,'start-chat');clickAction(b,'quick-reply',{text:'오늘 친구랑 놀았어'});assert.match(b.nodes.get('#app').innerHTML,/오늘 친구랑 놀았어/);assert.doesNotMatch(b.nodes.get('#app').innerHTML,/오, 그 순간이|그다음에는 어떻게|예시 응답/);clickAction(b,'finish-chat');assert.equal(b.context.ClassGyeolPilot.data.checkins.length,1);assert.match(b.nodes.get('#app').innerHTML,/네 이야기를 들려줘서 고마워/);});
test('crisis expression immediately records help notice without finish click',()=>{const b=browser();let saves=0;b.context.ClassGyeolPilot.save=async()=>{saves++;return {saved:true}};clickAction(b,'mood',{mood:'1'});clickAction(b,'start-chat');clickAction(b,'quick-reply',{text:'나를 계속 때려서 무서워'});assert.equal(saves,1);assert.equal(b.context.ClassGyeolPilot.data.checkins[0].flagged,true);assert.equal(b.context.ClassGyeolPilot.data.notifications.length,1);assert.match(b.nodes.get('#app').innerHTML,/가까운 선생님이나 믿을 수 있는 어른/);});
async function bootstrap(protocol='https:') {const selectors=['#app','#overlay-root','#toast','#pilot-student-login','#google-status','#google-signin'];const nodes=new Map(selectors.map(s=>[s,node()])),calls=[],scripts=[];const body=node();body.prepend=()=>{};body.append=s=>scripts.push(s);const context={document:{body,head:{append:s=>scripts.push(s)},querySelector:s=>nodes.get(s)||null,querySelectorAll:()=>[],createElement:node,addEventListener(){}},location:{protocol,origin:'https://classroom.example.invalid'},fetch:async path=>{calls.push(path);return {ok:true,json:async()=>path==='/api/auth/session'?{authenticated:false,user:null,csrfToken:null}:{googleReady:false,teacherConfigured:true,csrfToken:'challenge',nonce:'nonce'}}},console,Date,Intl,setTimeout,clearTimeout,URL,Blob,confirm:()=>false};context.window=context;context.addEventListener=()=>{};vm.createContext(context);vm.runInContext(src('pilot-core.js'),context);vm.runInContext(src('pilot.js'),context);await new Promise(resolve=>setImmediate(resolve));return {context,nodes,calls,scripts};}
test('unauthenticated boot shows setup status and never requests class data or loads app',async()=>{const b=await bootstrap();assert.match(b.nodes.get('#app').innerHTML,/우리 반에 들어가기/);assert.match(b.nodes.get('#google-status').innerHTML,/구글 로그인 연결 준비 중/);assert.deepEqual(b.calls,['/api/auth/session','/api/auth/config']);assert.equal(b.scripts.length,0);assert.equal(b.context.ClassGyeolPilot.ready,false);});
test('opening HTML file never reads local records or fabricates roster',async()=>{const b=await bootstrap('file:');assert.equal(b.calls.length,0);assert.match(b.nodes.get('#app').innerHTML,/서버 주소로 접속해 주세요/);assert.equal(b.context.ClassGyeolPilot.data,null);});
async function accountLoginBrowser({signupEnabled=true,googleReady=true,signupRequired=false}={}){
 const selectors=['#app','#overlay-root','#toast','#pilot-student-login','#google-status','#google-signin','#teacher-auth-options','#teacher-access-hint','#pilot-class-form'];
 const nodes=new Map(selectors.map(s=>[s,node()])),consent={...node(),checked:false,id:'teacher-account-consent'},listeners={},requests=[],initializations=[],googleButtons=[],errors=[];let configCount=0;
 nodes.get('#teacher-auth-options')._html='';Object.defineProperty(nodes.get('#teacher-auth-options'),'innerHTML',{get(){return this._html},set(value){this._html=value;consent.checked=false}});
 const document={body:node(),head:{append(){}},querySelector(selector){if(selector==='#teacher-account-consent')return nodes.get('#teacher-auth-options').innerHTML.includes('id="teacher-account-consent"')?consent:null;if(selector==='.pilot-login h2')return {after:el=>errors.push(el.textContent)};return nodes.get(selector)||null;},querySelectorAll:()=>[],createElement:node,addEventListener(type,fn){(listeners[type]??=[]).push(fn)}};
 const context={document,location:{protocol:'https:',origin:'https://classroom.example.invalid'},Date,Intl,URL,Blob,console,setTimeout,clearTimeout,confirm:()=>false,google:{accounts:{id:{initialize:options=>initializations.push(options),renderButton:(container,options)=>googleButtons.push(options)}}},fetch:async(path,options={})=>{const body=options.body?JSON.parse(options.body):undefined;requests.push({path,body});let data,ok=true,status=200;if(path==='/api/auth/session')data={authenticated:false,user:null,csrfToken:null};else if(path==='/api/auth/config'){configCount++;data={signupEnabled,googleReady,teacherConfigured:true,googleClientId:'example.apps.googleusercontent.com',consentVersion:'2026-11-22',csrfToken:'challenge-'+configCount,nonce:'nonce-'+configCount};}else if(path==='/api/auth/google'){if(signupRequired&&body.intent==='login'){ok=false;status=409;data={error:'가입이 필요합니다.',code:'SIGNUP_REQUIRED'};}else data={authenticated:true,user:{role:'teacher',name:'새 교사',email:'new@example.invalid'},csrfToken:'session-csrf'};}else if(path==='/api/state')data={needsSetup:true,classroom:null,revision:0,data:null};else throw new Error('unexpected request '+path);return {ok,status,json:async()=>data}}};
 context.window=context;context.addEventListener=()=>{};vm.createContext(context);vm.runInContext(src('pilot-core.js'),context);vm.runInContext(src('pilot.js'),context);
 const flush=()=>new Promise(resolve=>setImmediate(resolve));await flush();
 const select=async intent=>{const tab={dataset:{teacherIntent:intent}};for(const fn of listeners.click||[])await fn({target:{closest:selector=>selector==='[data-teacher-intent]'?tab:null}});await flush();};
 const agree=async checked=>{consent.checked=checked;for(const fn of listeners.change||[])await fn({target:consent});await flush();};
 return {context,nodes,consent,listeners,requests,initializations,googleButtons,errors,select,agree,flush};
}
test('open teacher signup requires explicit account consent and sends its server version',async()=>{const b=await accountLoginBrowser();assert.match(b.nodes.get('#teacher-auth-options').innerHTML,/회원가입/);assert.equal(b.googleButtons.at(-1).text,'signin_with');const previous=b.initializations.at(-1);await b.select('signup');assert.equal(b.requests.filter(x=>x.path==='/api/auth/config').length,2);assert.equal(b.consent.checked,false);assert.match(b.nodes.get('#teacher-auth-options').innerHTML,/교사용 계정을 만들고 이름·이메일을 계정정보로 저장하는 데 동의합니다/);assert.match(b.nodes.get('#google-status').textContent,/동의한 뒤/);await previous.callback({credential:'old-login-credential'});assert.equal(b.requests.filter(x=>x.path==='/api/auth/google').length,0);await b.agree(true);assert.equal(b.googleButtons.at(-1).text,'signup_with');await b.initializations.at(-1).callback({credential:'fresh-signup-credential'});const post=b.requests.find(x=>x.path==='/api/auth/google');assert.deepEqual(post.body,{credential:'fresh-signup-credential',intent:'signup',acceptAccountCreation:true,consentVersion:'2026-11-22',csrfToken:'challenge-2'});assert.match(b.nodes.get('#app').innerHTML,/우리 반을 만들어 주세요/);});
test('signup callback refuses revoked consent even after Google button was rendered',async()=>{const b=await accountLoginBrowser();await b.select('signup');await b.agree(true);const callback=b.initializations.at(-1).callback;b.consent.checked=false;await callback({credential:'consent-no-longer-checked'});assert.equal(b.requests.filter(x=>x.path==='/api/auth/google').length,0);assert.equal(b.requests.filter(x=>x.path==='/api/auth/config').length,3);assert.equal(b.consent.checked,false);});
test('signup-required login gets a fresh challenge and never resubmits the first Google credential',async()=>{const b=await accountLoginBrowser({signupRequired:true});const loginCallback=b.initializations.at(-1).callback;await loginCallback({credential:'first-login-credential'});assert.equal(b.requests.filter(x=>x.path==='/api/auth/google').length,1);assert.equal(b.requests.filter(x=>x.path==='/api/auth/config').length,2);assert.match(b.nodes.get('#teacher-auth-options').innerHTML,/teacher-account-consent/);assert.equal(b.consent.checked,false);assert.ok(b.errors.some(x=>/구글 회원가입 버튼을 다시/.test(x)));await loginCallback({credential:'first-login-credential'});assert.equal(b.requests.filter(x=>x.path==='/api/auth/google').length,1);await b.agree(true);assert.equal(b.initializations.at(-1).nonce,'nonce-2');await b.initializations.at(-1).callback({credential:'second-signup-credential'});const posts=b.requests.filter(x=>x.path==='/api/auth/google');assert.equal(posts.length,2);assert.equal(posts[0].body.intent,'login');assert.equal(posts[0].body.acceptAccountCreation,undefined);assert.equal(posts[1].body.credential,'second-signup-credential');assert.equal(posts[1].body.csrfToken,'challenge-2');});
test('closed teacher mode offers invite-only login and no enrollment or hardcoded owner email',async()=>{const b=await accountLoginBrowser({signupEnabled:false});assert.equal(b.nodes.get('#teacher-auth-options').innerHTML,'');assert.match(b.nodes.get('#teacher-access-hint').textContent,/초대받은 교사/);assert.doesNotMatch(b.nodes.get('#app').innerHTML,/claude@snu\.ac\.kr/);await b.select('signup');assert.equal(b.requests.filter(x=>x.path==='/api/auth/config').length,1);assert.equal(b.googleButtons.at(-1).text,'signin_with');await b.initializations.at(-1).callback({credential:'existing-account'});const body=b.requests.find(x=>x.path==='/api/auth/google').body;assert.equal(body.intent,'login');assert.equal(body.acceptAccountCreation,undefined);});
test('unconfigured Google login stays clearly unavailable in open signup mode',async()=>{const b=await accountLoginBrowser({googleReady:false});assert.match(b.nodes.get('#google-status').innerHTML,/구글 로그인 연결 준비 중/);assert.equal(b.initializations.length,0);await b.select('signup');assert.equal(b.initializations.length,0);assert.equal(b.requests.filter(x=>x.path==='/api/auth/google').length,0);assert.equal(b.context.ClassGyeolPilot.ready,false);});
async function backupBrowser(mode='provider-time-travel'){
 const nodes=new Map(['#app','#overlay-root','#toast'].map(key=>[key,node()])),listeners={},requests=[],notices=[];let data=base(),revision=1;
 const create=()=>({...node(),showModal(){},close(){}}),body=create();body.append=el=>{if(el.id)nodes.set('#'+el.id,el);if(el.src)setImmediate(()=>el.onload?.());};body.prepend=el=>{if(el.id)nodes.set('#'+el.id,el);};
 const classroom={id:'class-1',name:'우리 반',academicYear:2026,roster:[{id:'student-db-7',seat:7,name:'내 학생',active:true}]};
 const context={document:{body,head:{append(){}},querySelector:s=>nodes.get(s)||null,querySelectorAll:()=>[],createElement:create,addEventListener(type,fn){(listeners[type]??=[]).push(fn)}},location:{protocol:'https:',origin:'https://classroom.example.invalid'},Date,Intl,URL,Blob,console,setTimeout,clearTimeout,confirm:()=>false,fetch:async(path,options={})=>{const payload=options.body?JSON.parse(options.body):undefined;requests.push({path,body:payload});let value;if(path==='/api/auth/session')value={authenticated:true,user:{role:'teacher',email:'teacher@example.invalid'},csrfToken:'csrf'};else if(path==='/api/state'&&payload){data={...data,...payload.data,records:{...data.records,...payload.data.records}};revision++;value={saved:true,revision,backup:mode==='provider-time-travel'?{ok:true,mode,snapshotCreated:false,retentionDays:7}:{ok:true,mode:'on-save'}};}else if(path==='/api/state')value={classroom,revision,data};else if(path==='/api/backups'&&payload)value={created:true};else if(path==='/api/backups')value={backups:[{id:'snapshot-example',createdAt:Date.now(),size:2048}],status:{ready:true,mode,retentionDays:mode==='provider-time-travel'?7:30,message:mode==='provider-time-travel'?'서버 기록은 D1에 저장되며, 최근 7일의 데이터베이스 전체를 관리자가 복구할 수 있어요. 저장할 때마다 별도 백업 파일을 만들거나 교사가 반별로 복원하는 방식은 아니에요.':'현재 기록이 저장될 때 자동으로 백업되었어요.'}};else throw new Error('unexpected request '+path);return {ok:true,status:200,json:async()=>value}}};
 context.window=context;context.addEventListener=()=>{};vm.createContext(context);vm.runInContext(src('pilot-core.js'),context);vm.runInContext(src('pilot.js'),context);const flush=()=>new Promise(resolve=>setImmediate(resolve));await flush();await flush();context.ClassGyeolPilot.hooks={toast:message=>notices.push(message)};
 const click=async(action,extra={})=>{const el={dataset:{pilot:action,...extra},disabled:false};for(const fn of listeners.click||[])await fn({target:{closest:selector=>selector==='[data-pilot]'?el:null}});await flush();};
 return {context,nodes,requests,notices,click};
}
test('D1 recovery explains whole-database admin scope and hides all teacher snapshot controls',async()=>{const b=await backupBrowser();await b.click('manage');const html=b.nodes.get('#pilot-dialog').innerHTML;assert.match(html,/최근 7일/);assert.match(html,/데이터베이스 전체/);assert.match(html,/서비스 관리자/);assert.match(html,/다른 반 기록에도 영향/);assert.doesNotMatch(html,/data-pilot="backup-create"|data-pilot="backup-restore"|href="\/api\/backups\//);assert.doesNotMatch(html,/최근 20개|최근 30일|지금 백업 만들기/);await b.click('backup-create');await b.click('backup-restore',{id:'snapshot-example'});assert.equal(b.requests.filter(x=>x.path==='/api/backups'&&x.body).length,0);assert.ok(b.notices.some(x=>/데이터베이스 전체 복구/.test(x)));});
test('D1 native recovery save is successful without claiming a new R2 snapshot',async()=>{const b=await backupBrowser();const changed=plain(b.context.ClassGyeolPilot.data);changed.teacher='수정한 교사';const result=await b.context.ClassGyeolPilot.save(changed);assert.equal(result.saved,true);assert.equal(b.context.ClassGyeolPilot.status,'saved');assert.equal(b.context.ClassGyeolPilot.backupMode,'provider-time-travel');assert.equal(b.context.ClassGyeolPilot.backupError,'');assert.match(b.nodes.get('#pilot-session').innerHTML,/서버에 저장됨/);assert.doesNotMatch(b.nodes.get('#pilot-session').innerHTML,/백업 재시도 필요|백업을 만들/);assert.equal(b.requests.filter(x=>x.path==='/api/state'&&x.body).length,1);assert.equal(b.requests.filter(x=>x.path==='/api/backups'&&x.body).length,0);});
test('R2 mode keeps class snapshot creation download and restore controls',async()=>{const b=await backupBrowser('on-save');await b.click('manage');let html=b.nodes.get('#pilot-dialog').innerHTML;assert.match(html,/data-pilot="backup-create"/);assert.match(html,/href="\/api\/backups\/snapshot-example"/);assert.match(html,/data-pilot="backup-restore"/);assert.match(html,/최근 20개와 최근 30일/);await b.click('backup-create');const posts=b.requests.filter(x=>x.path==='/api/backups'&&x.body);assert.deepEqual(posts.map(x=>x.body),[{action:'create'}]);assert.ok(b.notices.includes('서버 백업을 만들었어요.'));});
async function eraseBrowser(mode){
 const b=await backupBrowser(mode),original=b.context.fetch,erased=[],state={answer:null,left:'',applied:0};
 b.context.prompt=()=>state.answer;b.context.location.replace=path=>{state.left=path};
 b.context.ClassGyeolPilot.hooks={toast:message=>b.notices.push(message),applyState(){state.applied++}};
 b.context.fetch=async(path,options={})=>{if(/^\/api\/teacher\/(students|classroom|account)\/delete$/.test(path)){erased.push({path,body:JSON.parse(options.body)});return {ok:true,status:200,json:async()=>({deleted:true})};}return original(path,options);};
 return {...b,erased,state};
}
test('teacher erases a student or the class only after typing its exact name',async()=>{
 const b=await eraseBrowser(),target={id:'student-db-7',seat:'7',name:'내 학생'};
 await b.click('manage');const html=b.nodes.get('#pilot-dialog').innerHTML;
 assert.match(html,/data-pilot="delete-student" data-id="student-db-7" data-seat="7" data-name="내 학생"/);assert.match(html,/data-pilot="delete-classroom"/);assert.match(html,/data-pilot="delete-account"/);assert.match(html,/최근 7일 동안 남아/);
 await b.click('delete-student',target);
 b.state.answer='다른 학생';await b.click('delete-student',target);
 b.state.answer='다른 반';await b.click('delete-classroom');
 b.state.answer='other@example.invalid';await b.click('delete-account');
 assert.deepEqual(b.erased,[]);assert.equal(b.state.left,'');assert.equal(b.state.applied,0);
 assert.ok(b.notices.some(x=>/이름이 달라 삭제하지 않았어요/.test(x)));assert.ok(b.notices.some(x=>/이메일이 달라 삭제하지 않았어요/.test(x)));
 b.state.answer=' 내 학생 ';await b.click('delete-student',target);
 assert.deepEqual(b.erased,[{path:'/api/teacher/students/delete',body:{studentId:'student-db-7',confirmName:'내 학생'}}]);
 assert.equal(b.state.applied,1);assert.ok(b.notices.some(x=>/내 학생 학생과 이 학생의 기록을 삭제했어요/.test(x)));assert.equal(b.state.left,'');
 b.state.answer='우리 반';await b.click('delete-classroom');
 assert.deepEqual(b.erased.at(-1),{path:'/api/teacher/classroom/delete',body:{confirmName:'우리 반'}});assert.equal(b.state.left,'/classgyeol/');
});
test('teacher withdrawal sends the typed account email and leaves the class screen',async()=>{
 const b=await eraseBrowser('on-save');await b.click('manage');
 assert.match(b.nodes.get('#pilot-dialog').innerHTML,/서버 백업 파일도 함께 지워요/);
 b.state.answer='Teacher@Example.invalid';await b.click('delete-account');
 assert.deepEqual(b.erased,[{path:'/api/teacher/account/delete',body:{confirmEmail:'Teacher@Example.invalid'}}]);assert.equal(b.state.left,'/classgyeol/');
});
test('record pages avoid promising per-save snapshots before backup mode is known',()=>{const b=browser('teacher');clickAction(b,'nav',{view:'calendar'});const html=b.nodes.get('#app').innerHTML;assert.match(html,/보관·복구 안내/);assert.doesNotMatch(html,/바뀔 때마다 자동 백업/);});

test('a student can have a guided conversation and ask the friend to simply listen', () => {
  const b=browser();
  const {topics,guidedReply}=b.context.ClassGyeolData;
  for (const friend of topics) {
    assert.equal(guidedReply(friend,[{text:'오늘 이야기하고 싶은 일이 있어'}]),friend.followup);
  }
  clickAction(b,'mood',{mood:'3'});
  clickAction(b,'start-chat');
  for (const text of ['오늘 친구랑 이야기했어','같이 놀고 싶었어','조금 더 이야기할래']) {
    clickAction(b,'quick-reply',{text});
  }
  assert.match(b.nodes.get('#app').innerHTML,/data-text="그냥 들어 줘"/);
  clickAction(b,'quick-reply',{text:'그냥 들어 줘'});
  clickAction(b,'quick-reply',{text:'나도 먼저 말을 걸어 봤어'});
  clickAction(b,'finish-chat');
  const messages=b.context.ClassGyeolPilot.data.checkins.at(-1).messages;
  assert.equal(messages.at(-1).role,'assistant');
  assert.doesNotMatch(messages.at(-1).text,/\?/);
  assert.ok(messages.some(m=>m.role==='assistant'&&m.text===topics[0].followup));
  assert.equal(messages.filter(m=>m.role==='user').length,5);
});

test('opening a student shows even past days, with separate selectable conversations in Korea time',()=>{
 const b=browser('teacher'),d=b.context.ClassGyeolPilot.data;
 const row=(id,date,seat=7)=>({id,studentId:seat,date,topic:'bear',mood:3,messages:[{role:'user',text:id},{role:'assistant',text:'친구의 답'}]});
 d.checkins.push(row('older','2026-12-02T14:59:00Z'),row('early','2026-12-02T15:05:00Z'),row('later','2026-12-03T09:00:00Z'),row('other','2026-12-03T01:00:00Z',1));
 clickAction(b,'detail',{id:7});
 const html=b.nodes.get('#overlay-root').innerHTML;
 assert.match(html,/날짜별 대화 기록/);
 assert.match(html,/12월 3일 <small>2건/);
 assert.match(html,/12월 2일 <small>1건/);
 assert.ok(html.indexOf('value="later"')<html.indexOf('value="early"')&&html.indexOf('value="early"')<html.indexOf('value="older"'));
 assert.doesNotMatch(html,/value="other"/);
 assert.match(html,/data-action="delete-checkins" data-id="7" disabled/);
});

test('checkbox selection deletes only confirmed conversations and cancel leaves them visible',async()=>{
 const b=browser('teacher'),pilot=b.context.ClassGyeolPilot;
 const entry=id=>({id,studentId:7,date:'2026-12-04T03:00:00Z',topic:'bear',mood:3,messages:[{role:'user',text:id}]});
 pilot.data.checkins=[entry('remove-this'),entry('keep-this')];
 const calls=[],selection=[{value:'remove-this'}],button={dataset:{action:'delete-checkins',id:'7'},disabled:true,closest:()=>section};
 const section={querySelectorAll:()=>selection,querySelector:()=>button};
 clickAction(b,'detail',{id:7});
 const checkbox={dataset:{},matches:selector=>selector==='[data-checkin-select]',closest:()=>section};
 for(const fn of b.listeners.change)fn({target:checkbox});
 assert.equal(button.disabled,false);assert.match(button.textContent,/1건/);
 const press=()=>b.listeners.click.forEach(fn=>fn({target:{classList:{contains:()=>false},closest:s=>s==='[data-action]'?button:null}}));
 pilot.deleteCheckins=async(seat,ids)=>{calls.push([seat,plain(ids)]);pilot.data.checkins=pilot.data.checkins.filter(c=>!ids.includes(c.id));return 1;};
 b.context.confirm=()=>false;press();assert.equal(calls.length,0);
 b.context.confirm=()=>true;press();await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(calls,[[7,['remove-this']]]);
 assert.doesNotMatch(b.nodes.get('#overlay-root').innerHTML,/remove-this/);
 assert.match(b.nodes.get('#overlay-root').innerHTML,/keep-this/);
});
