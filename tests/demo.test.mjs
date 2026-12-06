import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

const project = fileURLToPath(new URL('..', import.meta.url));
const publicRoot = resolve(project, 'public');
const read = path => readFileSync(resolve(project, path), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const run = (path, context) => vm.runInContext(read('public/classgyeol/' + path), context, { filename: path });

function element() {
  return { innerHTML: '', textContent: '', dataset: {}, style: {}, hidden: false, classList: { add() {}, remove() {}, contains() { return false; } },
    append() {}, prepend() {}, after() {}, remove() {}, setAttribute() {}, addEventListener() {}, contains() { return false; }, querySelector() { return null; }, querySelectorAll() { return []; }, focus() {} };
}
function demoBrowser(path = '/classgyeol/demo/') {
  const nodes = new Map(['#demo-frame', '#demo-status', '#demo-loading', '#demo-student', '#demo-student-label'].map(key => [key, element()]));
  const listeners = {}, requests = [];
  const context = { location: new URL('https://classroom.example' + path), Date, Intl, URL, console,
    setTimeout: () => 1, clearTimeout() {}, confirm: () => false,
    fetch: (...args) => { requests.push(args); throw new Error('demo must not request a server'); },
    document: { querySelector: selector => nodes.get(selector) || null, querySelectorAll: () => [], addEventListener(type, fn) { (listeners[type] ??= []).push(fn); } } };
  for (const property of ['localStorage', 'sessionStorage', 'indexedDB']) Object.defineProperty(context, property, { get() { throw new Error('demo must not persist personal content'); } });
  context.window = context;
  vm.createContext(context); run('demo/demo.js', context);
  return { context, nodes, listeners, requests, demo: context.ClassGyeolDemo };
}

function scriptPaths(path) {
  const absolute = resolve(publicRoot, path);
  return [...readFileSync(absolute, 'utf8').matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)].map(([, source]) => {
    assert.doesNotMatch(source, /^(?:https?:|\/\/|data:|javascript:)/i, 'demo scripts must be local static files');
    const clean = source.split(/[?#]/)[0];
    const local = clean.startsWith('/') ? resolve(publicRoot, '.' + clean) : resolve(dirname(absolute), clean);
    assert.ok(local.startsWith(publicRoot + '/'), 'demo scripts must stay inside public assets');
    assert.ok(existsSync(local), 'missing static script: ' + source);
    return local;
  });
}

test('the public demo loads static UI assets and excludes production login and AI clients', () => {
  const browser = demoBrowser(), frame = browser.nodes.get('#demo-frame').srcdoc;
  const paths = scriptPaths('classgyeol/demo/index.html');
  const base = new URL(/<base\s+href="([^"]+)"/.exec(frame)[1]);
  for (const [, source] of frame.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)) {
    const resource = new URL(source, base);
    assert.equal(resource.origin, 'https://classroom.example');
    assert.ok(resource.pathname.startsWith('/classgyeol/'));
    assert.ok(!resource.pathname.startsWith('/api/'));
    const local = resolve(publicRoot, '.' + resource.pathname);
    assert.ok(existsSync(local)); paths.push(local);
  }
  assert.ok(paths.some(path => path.endsWith('/demo/demo.js')));
  assert.ok(paths.some(path => path.endsWith('/demo/frame.js')));
  assert.ok(paths.some(path => path.endsWith('/classgyeol/app.js')));
  assert.ok(!paths.some(path => /\/(?:pilot|ai)\.js$/.test(path)));
  const html = read('public/classgyeol/demo/index.html');
  assert.match(html, /(?:가상|예시)/);
  assert.match(html, /(?:시연|체험)/);
  assert.doesNotMatch(html, /accounts\.google\.com|gsi\/client|accessToken|credential/);
  const localOnly = read('public/classgyeol/demo/demo.js') + read('public/classgyeol/demo/frame.js');
  assert.doesNotMatch(localOnly, /\b(?:localStorage|sessionStorage|indexedDB)\b/);
  assert.doesNotMatch(localOnly, /document\.cookie|Authorization\s*:/i);
  assert.equal(browser.requests.length, 0);
});

test('fictional state stays in the current window and reload or reset discards changes', () => {
  const first = demoBrowser(), initial = plain(first.demo.project());
  assert.equal(initial.students.length, 8);
  assert.match(initial.className, /시연/); assert.match(initial.teacher, /시연/);
  assert.ok(initial.checkins.every(entry => entry.id.startsWith('demo-') && entry.source === 'demo'));
  assert.ok(initial.records.observations.every(entry => entry.id.startsWith('demo-')));
  const changed = first.demo.project(); changed.className = '이 창에서만 바꾼 예시';
  changed.records.observations[0].text = '메모리 안의 가상 변경';
  first.demo.apply(changed);
  assert.equal(first.demo.project().className, '이 창에서만 바꾼 예시');
  const second = demoBrowser(); assert.equal(second.demo.project().className, initial.className);
  assert.equal(second.demo.project().records.observations[0].text, initial.records.observations[0].text);
  assert.deepEqual(plain(first.demo.reset()), initial);
  assert.equal(first.requests.length + second.requests.length, 0);
});

test('demo student projection and append cannot modify another fictional student or teacher records', () => {
  const browser = demoBrowser(), all = plain(browser.demo.project()), own = browser.demo.project('student', 1);
  assert.equal(own.students.length, 1); assert.equal(own.students[0].id, 1);
  assert.ok(own.checkins.every(entry => entry.studentId === 1));
  assert.ok(own.records.reflections.every(entry => entry.studentId === 1));
  assert.equal(own.notes.length, 0); assert.equal(own.records.observations.length, 0); assert.equal(own.records.behaviorDrafts.length, 0);
  own.className = '학생의 교사 설정 위조'; own.notes = [{ id: 'forged-note' }];
  own.checkins.push({ id: 'own-new', studentId: 1, messages: [{ role: 'user', text: '가상 새 이야기' }] }, { id: 'foreign-new', studentId: 2 });
  own.records.reflections.push({ id: 'own-reflection', studentId: 1, eventId: 'demo-sports', text: '가상 새 소감' }, { id: 'foreign-reflection', studentId: 2 });
  browser.demo.apply(own, 'student', 1);
  const after = plain(browser.demo.project());
  assert.equal(after.className, all.className); assert.deepEqual(after.notes, all.notes);
  assert.ok(after.checkins.some(entry => entry.id === 'own-new'));
  assert.ok(after.records.reflections.some(entry => entry.id === 'own-reflection'));
  assert.ok(!after.checkins.some(entry => entry.id === 'foreign-new'));
  assert.ok(!after.records.reflections.some(entry => entry.id === 'foreign-reflection'));
  browser.demo.choose('student', 'checkin', 2);
  assert.equal(browser.nodes.get('#demo-frame').dataset.role, 'student');
  assert.equal(browser.nodes.get('#demo-frame').dataset.seat, '2');
  browser.demo.choose('teacher', 'behavior');
  assert.equal(browser.nodes.get('#demo-frame').dataset.role, 'teacher');
  assert.equal(browser.nodes.get('#demo-frame').dataset.view, 'behavior');
  assert.equal(browser.requests.length, 0);
});

test('demo adapter does not initialize on a production page even when demo=true is supplied', () => {
  const production = demoBrowser('/classgyeol/?demo=true');
  assert.equal(production.demo, undefined);
  assert.equal(production.nodes.get('#demo-frame').srcdoc, undefined);
  assert.equal(production.requests.length, 0);
});

test('the frame isolates production networking, keeps offline examples and only sends chat to the demo endpoint', async () => {
  const parent = demoBrowser(), nodes = new Map(['#app', '#overlay-root', '#toast'].map(key => [key, element()]));
  const requests = [], listeners = {};
  const context = { Date, Intl, URL, console, navigator: {}, NodeFilter: { SHOW_TEXT: 4 }, history: { replaceState() {} },
    setTimeout: callback => { queueMicrotask(callback); return 1; }, clearTimeout() {},
    fetch: (...args) => { requests.push(args); throw new Error('original network must never be reached'); },
    MutationObserver: class { observe() {} },
    document: { querySelector: selector => nodes.get(selector) || null, querySelectorAll: () => [], body: element(), createElement: element,
      createTreeWalker: () => ({ nextNode: () => null }), addEventListener(type, fn) { (listeners[type] ??= []).push(fn); } },
    addEventListener(type, fn) { (listeners[type] ??= []).push(fn); },
    parent: parent.context, frameElement: { dataset: { role: 'student', seat: '1', view: 'checkin' } } };
  context.window = context;
  vm.createContext(context); run('data.js', context); run('demo/frame.js', context);
  assert.equal(context.ClassGyeolPilot.user.role, 'student');
  assert.equal(context.ClassGyeolPilot.csrfToken, null);
  assert.equal(context.ClassGyeolPilot.data.students.length, 1);
  await assert.rejects(context.fetch('/api/state'), /서버에 연결하지/);
  await assert.rejects(context.fetch('https://classroom.example/api/chat'), /서버에 연결하지/);
  assert.throws(() => new context.XMLHttpRequest().open('POST', '/api/auth/google'), /서버에 연결하지/);
  assert.throws(() => new context.WebSocket('wss://classroom.example/'), /서버에 연결하지/);
  assert.throws(() => new context.EventSource('/api/state'), /서버에 연결하지/);
  assert.equal(context.navigator.sendBeacon('/api/student/checkin', 'private'), false);
  const response = await context.ClassGyeolAI.chat({ messages: [{ role: 'user', text: '가상 친구랑 놀아서 좋았어' }] });
  assert.equal(typeof response.reply, 'string'); assert.ok(response.reply.length > 0);
  await assert.rejects(context.ClassGyeolAI.recordDraft({kind:'behavior'}),/교사 시연/);
  const next = context.ClassGyeolPilot.data;
  next.checkins.push({ id: 'memory-only-checkin', studentId: 1, messages: [{ role: 'user', text: '시연용 새 이야기' }] });
  assert.equal((await context.ClassGyeolPilot.save(next)).saved, true);
  assert.ok(parent.demo.project().checkins.some(entry => entry.id === 'memory-only-checkin'));
  assert.equal(requests.length + parent.requests.length, 0);
  parent.context.AbortSignal=AbortSignal;
  parent.context.fetch=async (path,options)=>{
    assert.equal(options.credentials,'omit');
    if(path==='/api/demo/health')return Response.json({ai:true});
    assert.equal(path,'/api/demo/chat');
    const payload=JSON.parse(options.body);
    assert.deepEqual(Object.keys(payload).sort(),['character','messages','mood']);
    assert.deepEqual(payload.messages,[{role:'user',text:'달리기를 했어'}]);
    return Response.json({reply:'달릴 때 뭐가 제일 기억에 남아?'});
  };
  await context.ClassGyeolAI.init();
  assert.equal(context.ClassGyeolAI.state.prepared,false);
  const live=await context.ClassGyeolAI.chat({character:'rabbit',mood:4,student:'omit',messages:[{role:'user',text:'달리기를 했어',seat:3}]});
  assert.match(live.reply,/달릴 때/);
});

test('frame labeling waits for a real DOM target and preserves typed draft text', () => {
  const parent = demoBrowser(), nodes = new Map(), listeners = {}, observed = [];
  let mutationCallback;
  const document = { readyState: 'loading', body: null, documentElement: null,
    querySelector: selector => nodes.get(selector) || null,
    createTreeWalker(root) { let index = 0; return { nextNode: () => root.textNodes[index++] || null }; },
    addEventListener(type, fn) { (listeners[type] ??= []).push(fn); } };
  const context = { document, Date, Intl, URL, console, navigator: {}, NodeFilter: { SHOW_TEXT: 4 }, history: { replaceState() {} },
    setTimeout: () => 1, clearTimeout() {}, parent: parent.context, frameElement: { dataset: { role: 'teacher', seat: '1', view: 'home' } },
    addEventListener(type, fn) { (listeners[type] ??= []).push(fn); },
    MutationObserver: class {
      constructor(callback) { mutationCallback = callback; }
      observe(target) { assert.equal(target?.nodeType, 1, 'observe must receive a real element, never missing #app'); observed.push(target); }
    } };
  context.window = context; vm.createContext(context); run('data.js', context);
  assert.doesNotThrow(() => run('demo/frame.js', context));
  assert.equal(observed.length, 0, 'no observer attaches before DOM is available');
  const textarea = { tagName: 'TEXTAREA', value: '내 초안: 서버에 저장됨', closest: () => textarea };
  const label = { nodeValue: '우리 반 전용 · 서버 보관', isConnected: true, parentElement: { closest: () => null } };
  const draft = { nodeValue: textarea.value, isConnected: true, parentElement: textarea };
  const disconnected = { nodeValue: '서버에 저장됨', isConnected: false, parentElement: { closest: () => null } };
  const root = { ...element(), nodeType: 1, textNodes: [label, draft, disconnected] };
  document.body = { ...element(), nodeType: 1 }; document.documentElement = document.body;
  document.readyState = 'interactive'; nodes.set('#app', root);
  for (const callback of listeners.DOMContentLoaded || []) callback();
  assert.equal(observed.length, 1); assert.equal(observed[0], document.body);
  assert.equal(label.nodeValue, '가상 학생 · 시연용 기록');
  assert.equal(draft.nodeValue, '내 초안: 서버에 저장됨'); assert.equal(textarea.value, '내 초안: 서버에 저장됨');
  assert.equal(disconnected.nodeValue, '서버에 저장됨');
  mutationCallback();
  for (const callback of listeners.load || []) callback();
  assert.equal(observed.length, 1, 'load fallback does not attach a duplicate observer');
  assert.equal(draft.nodeValue, '내 초안: 서버에 저장됨');
});

test('production authentication ignores demo query parameters and forged browser role markers', async () => {
  const source = read('lib/auth.ts');
  assert.doesNotMatch(source, /\b(?:DEMO_AUTH|DEMO_MODE|isDemo|demoMode)\b|\/classgyeol\/demo/);
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  const auth = await import('data:text/javascript;base64,' + Buffer.from(compiled).toString('base64'));
  const allowed = [...auth.teacherEmails({ TEACHER_EMAILS: 'teacher@example.com' })];
  assert.deepEqual(allowed, ['teacher@example.com']);
  assert.equal(auth.teacherEmails({}).size, 0);
  let touchedDatabase = false;
  const env = { DB: { prepare() { touchedDatabase = true; throw new Error('a demo marker must not authorize a session'); } }, TEACHER_EMAILS: 'teacher@example.com' };
  const response = await auth.sessionResponse(new Request('https://classroom.example/api/auth/session?demo=true&role=teacher', {
    headers: { Cookie: 'demo=true; role=teacher; teacherId=teacher%40example.com', 'X-Demo-Role': 'teacher' },
  }), env);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('Cache-Control'), /no-store/);
  assert.deepEqual(await response.json(), { authenticated: false, user: null, csrfToken: null });
  assert.equal(touchedDatabase, false);
});

test('the demo permits local form events and forbids native network submissions', () => {
  const page = read('public/classgyeol/demo/index.html');
  assert.match(page, /sandbox="[^"]*\ballow-forms\b/);
  const frame = demoBrowser().nodes.get('#demo-frame').srcdoc;
  assert.match(frame, /http-equiv="Content-Security-Policy" content="form-action 'none'"/);
});

test('demo checkin deletion updates the selected student and never sends a server request',()=>{
 const b=demoBrowser('/classgyeol/demo/#teacher');
 const before=b.demo.project(), own=before.checkins.filter(x=>x.studentId===1);
 assert.ok(own.length>1);
 assert.equal(b.demo.deleteCheckins(1,[own.at(-1).id]),1);
 let state=b.demo.project();
 assert.equal(state.checkins.length,before.checkins.length-1);
 assert.ok(state.checkins.some(x=>x.id===own[0].id));
 assert.equal(state.students[0].quote,own[0].messages[0].text);
 assert.deepEqual(plain(state.records),plain(before.records));
 b.demo.choose('student','checkin',1);
 assert.throws(()=>b.demo.deleteCheckins(1,[own[0].id]),/담임/);
 assert.equal(b.requests.length,0);
});

test('teacher demo drafts resolve selected fictional sources and use only the demo API',async()=>{
 const {context,demo}=demoBrowser('/classgyeol/demo/#teacher');
 context.AbortSignal=AbortSignal;
 const calls=[];
 context.fetch=async(path,options)=>{
  assert.equal(path,'/api/demo/record-draft');assert.equal(options.credentials,'omit');
  calls.push(JSON.parse(options.body));return Response.json({draft:'결과'});
 };
 await demo.recordDraft({kind:'conversation',studentId:1,checkinId:'demo-checkin-1',statements:['forged']});
 assert.deepEqual(calls[0],{kind:'conversation',statements:['친구가 준비물을 안 가져와서 내 것을 같이 썼어요.']});
 await assert.rejects(demo.recordDraft({kind:'conversation',studentId:2,checkinId:'demo-checkin-1'}),/골라/);
 await demo.recordDraft({kind:'behavior',evidenceIds:['demo-o-1-0']});
 assert.equal(calls[1].records[0].id,'demo-o-1-0');
 assert.equal(calls.length,2);
});
