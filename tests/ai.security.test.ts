import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import ts from "typescript";

// Compile the actual Workers modules in memory. Only external HTTP is replaced;
// session validation, CSRF checks, SQL scoping and budgets remain real.
const moduleUrl = (source: string) => "data:text/javascript;base64," + Buffer.from(ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText).toString("base64");
const authUrl = moduleUrl(await readFile(new URL("../lib/auth.ts", import.meta.url), "utf8"));
const storeUrl = moduleUrl(await readFile(new URL("../lib/store.ts", import.meta.url), "utf8"));
const promptsUrl = moduleUrl(await readFile(new URL("../lib/prompts.ts", import.meta.url), "utf8"));
const personasUrl = moduleUrl("export default " + await readFile(new URL("../reference/personas.json", import.meta.url), "utf8"));
const typecastUrl=moduleUrl((await readFile(new URL("../lib/typecast.ts",import.meta.url),"utf8")).replaceAll('"./auth"',JSON.stringify(authUrl)).replaceAll('"../reference/personas.json"',JSON.stringify(personasUrl)));
const source = (await readFile(new URL("../lib/ai.ts", import.meta.url), "utf8"))
  .replaceAll('"./typecast"',JSON.stringify(typecastUrl)).replaceAll('"./auth"', JSON.stringify(authUrl)).replaceAll('"./store"', JSON.stringify(storeUrl))
  .replaceAll('"./prompts"', JSON.stringify(promptsUrl)).replaceAll('"../reference/personas.json"', JSON.stringify(personasUrl));
const { handleAi, aiBudget, recordPayload, generate } = await import(moduleUrl(source));
const { issueSession, AuthError } = await import(authUrl);

type SqlValue = string | number | bigint | Uint8Array | null;
function fixture() {
  const sql = new DatabaseSync(":memory:");
  sql.exec(`
    CREATE TABLE teachers(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,createdAt INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'active',registrationType TEXT NOT NULL DEFAULT 'allowlist',registeredAt INTEGER,consentVersion TEXT);
    CREATE TABLE sessions(idHash TEXT PRIMARY KEY,role TEXT NOT NULL,teacherId TEXT,studentId TEXT,classroomId TEXT,studentCodeVersion INTEGER,expiresAt INTEGER NOT NULL,csrfToken TEXT NOT NULL,createdAt INTEGER NOT NULL);
    CREATE TABLE authChallenges(idHash TEXT PRIMARY KEY,nonce TEXT NOT NULL,expiresAt INTEGER NOT NULL);
    CREATE TABLE loginAttempts(key TEXT PRIMARY KEY,count INTEGER NOT NULL,windowStart INTEGER NOT NULL,blockedUntil INTEGER NOT NULL);
    CREATE TABLE classrooms(id TEXT PRIMARY KEY,teacherId TEXT UNIQUE NOT NULL,name TEXT NOT NULL,academicYear INTEGER NOT NULL,revision INTEGER NOT NULL,stateJson TEXT NOT NULL,lastMutationId TEXT NOT NULL,updatedAt INTEGER NOT NULL,lastBackupAt INTEGER,lastBackupRevision INTEGER,backupError TEXT);
    CREATE TABLE students(id TEXT PRIMARY KEY,classroomId TEXT NOT NULL,seat INTEGER NOT NULL,name TEXT NOT NULL,codeHash TEXT NOT NULL,codeVersion INTEGER NOT NULL,active INTEGER NOT NULL,createdAt INTEGER NOT NULL,updatedAt INTEGER NOT NULL);
    CREATE TABLE classEntities(key TEXT PRIMARY KEY,classroomId TEXT NOT NULL,kind TEXT NOT NULL,entityId TEXT NOT NULL,subjectSeat INTEGER,source TEXT NOT NULL,payloadJson TEXT NOT NULL,createdAt INTEGER NOT NULL,updatedAt INTEGER NOT NULL);
  `);
  function prepare(query: string) {
    let args: SqlValue[] = [];
    return {
      bind(...values: SqlValue[]) { args = values; return this; },
      async first() { return sql.prepare(query).get(...args) || null; },
      async run() { const result = sql.prepare(query).run(...args); return { meta: { changes: Number(result.changes) } }; },
      async all() { return { results: sql.prepare(query).all(...args) }; },
    };
  }
  const DB = { prepare, async batch(items: ReturnType<typeof prepare>[]) {
    sql.exec("BEGIN");
    try { const results = []; for (const item of items) results.push(await item.run()); sql.exec("COMMIT"); return results; }
    catch (error) { sql.exec("ROLLBACK"); throw error; }
  } };
  const env = { DB, OPENAI_CHAT_ZDR_CONFIRMED:"true", OPENAI_API_KEY: "test-key-never-used-outside-mock", TEACHER_EMAILS: "teacher@example.com,other@example.com" };
  for (const [id, email] of [["teacher-a", "teacher@example.com"], ["teacher-b", "other@example.com"]]) {
    sql.prepare("INSERT INTO teachers (id,email,name,createdAt) VALUES (?, ?, ?, ?)").run(id, email, "가상 교사", Date.now());
    sql.prepare("INSERT INTO classrooms VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run("class-" + id.at(-1), id, "가상 학급", 2026, 1, "{}", "seed", Date.now(), null, null, null);
  }
  for (const [id, classroomId, seat] of [["student-a", "class-a", 1], ["student-b", "class-a", 2], ["student-other", "class-b", 1]] as const) {
    sql.prepare("INSERT INTO students VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(id, classroomId, seat, "가상 학생", "unused-code-hash-" + id, 1, 1, Date.now(), Date.now());
  }
  function entity(id: string, values: Record<string, unknown> = {}, classroomId = "class-a", kind = "observations") {
    const data = { id, studentId: 1, date: "2026-10-01", text: "모둠 준비물을 친구에게 나누어 주었다.", source: "teacher", confirmed: true, ...values };
    sql.prepare("INSERT INTO classEntities VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(classroomId + ":" + kind + ":" + id, classroomId, kind, id, Number(data.studentId), String(data.source), JSON.stringify(data), Date.now(), Date.now());
  }
  return { env, sql, entity };
}
const origin = "https://classroom.example";
async function signed(f: ReturnType<typeof fixture>, role = "teacher") {
  const issued = await issueSession(new Request(origin), role === "teacher"
    ? { role, teacherId: "teacher-a" }
    : { role, studentId: "student-a", classroomId: "class-a", studentCodeVersion: 1 }, f.env);
  return { cookie: issued.cookie.split(";")[0], session: issued.session };
}
function post(path: string, body: unknown = {}, identity?: Awaited<ReturnType<typeof signed>>, headers: Record<string, string> = {}) {
  return new Request(origin + path, { method: "POST", headers: { Origin: origin, "Content-Type": "application/json", ...(identity ? { Cookie: identity.cookie, "X-CSRF-Token": identity.session.csrfToken } : {}), ...headers }, body: JSON.stringify(body) });
}
function noStore(response: Response) { assert.match(response.headers.get("Cache-Control") || "", /no-store/); }
const statusError = (status: number) => (error: unknown) => error instanceof AuthError && (error as { status: number }).status === status;

test("all paid routes reject unauthenticated requests before external HTTP or budget consumption", async () => {
  const f = fixture(), previousFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error("unexpected paid request"); };
  try {
    for (const path of ["/api/chat", "/api/summary", "/api/record-draft", "/api/tts", "/api/stt"]) {
      const response = await handleAi(post(path), f.env);
      assert.equal(response.status, 401); noStore(response);
    }
    assert.equal(calls, 0);
    assert.equal(f.sql.prepare("SELECT count(*) AS total FROM loginAttempts").get()?.total, 0);
  } finally { globalThis.fetch = previousFetch; f.sql.close(); }
});

test("student AI is disabled by default and teacher-only functions stay forbidden even when enabled", async () => {
  const f = fixture(), identity = await signed(f, "student"), previousFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error("unexpected paid request"); };
  try {
    for (const path of ["/api/chat", "/api/tts", "/api/stt"]) {
      const response = await handleAi(post(path, {}, identity), f.env);
      assert.equal(response.status, 503); noStore(response);
    }
    for (const path of ["/api/summary", "/api/record-draft", "/api/voice-save"]) {
      assert.equal((await handleAi(post(path, {}, identity), { ...f.env, AI_STUDENT_ENABLED: "true" })).status, 403);
    }
    assert.equal(calls, 0);
    assert.equal(f.sql.prepare("SELECT count(*) AS total FROM loginAttempts").get()?.total, 0);
  } finally { globalThis.fetch = previousFetch; f.sql.close(); }
});

test("a signed-in teacher still needs same-origin plus the session CSRF token before a paid call", async () => {
  const f = fixture(), identity = await signed(f), previousFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error("unexpected paid request"); };
  try {
    const invalidHeaders: Record<string, string>[] = [{ "X-CSRF-Token": "" }, { Origin: "https://attacker.example" }, { "Sec-Fetch-Site": "cross-site" }];
    for (const headers of invalidHeaders) {
      const response = await handleAi(post("/api/chat", {}, identity, headers), f.env);
      assert.equal(response.status, 403); noStore(response);
    }
    assert.equal(calls, 0);
    assert.equal(f.sql.prepare("SELECT count(*) AS total FROM loginAttempts").get()?.total, 0);
  } finally { globalThis.fetch = previousFetch; f.sql.close(); }
});

test("daily budgets persist per identity across sessions, enforce each role limit and reset on the next day", async () => {
  const f = fixture(), teacher = await signed(f), student = await signed(f, "student"), now = Date.UTC(2026, 10, 22, 1);
  try {
    for (let i = 0; i < 300; i++) await aiBudget(f.env, teacher.session, now);
    const secondTeacherSession = await signed(f);
    await assert.rejects(() => aiBudget(f.env, secondTeacherSession.session, now), statusError(429));
    for (let i = 0; i < 120; i++) await aiBudget(f.env, student.session, now);
    await assert.rejects(() => aiBudget(f.env, student.session, now), statusError(429));
    await aiBudget(f.env, teacher.session, now + 86_400_000);
    await aiBudget(f.env, student.session, now + 86_400_000);
  } finally { f.sql.close(); }
});

test("behavior drafts reject forged caller confirmation, another class, student sources and mixed students", async () => {
  const f = fixture(), identity = await signed(f);
  f.entity("unconfirmed", { confirmed: false });
  f.entity("student-source", { source: "student" });
  f.entity("own", {}); f.entity("other-student", { studentId: 2 });
  f.entity("other-class", {}, "class-b");
  try {
    for (const ids of [["missing"], ["other-class"], ["unconfirmed"], ["student-source"], ["own", "other-student"], ["own", "own"]]) {
      await assert.rejects(() => recordPayload(f.env, identity.session, { kind: "behavior", records: ids.map(id => ({ id, source: "teacher", confirmed: true, text: "사용자가 위조한 확인 내용" })) }), statusError(400));
    }
    const student = await signed(f, "student");
    await assert.rejects(() => recordPayload(f.env, student.session, { kind: "behavior", evidenceIds: ["own"] }), statusError(403));
  } finally { f.sql.close(); }
});

test("behavior drafts use only the teacher's persisted evidence and exclude unselected and private student content", async () => {
  const f = fixture(), identity = await signed(f);
  f.entity("own", { eventId: "sports" });
  f.entity("unselected", { text: "선택하지 않은 비공개 관찰" });
  f.entity("private-chat", { text: "학생의 사적인 상담 원문" }, "class-a", "checkins");
  f.entity("sports", { title: "운동회", date: "2026-10-01" }, "class-a", "events");
  f.entity("other-class", { text: "다른 학급 비밀" }, "class-b");
  try {
    const result = await recordPayload(f.env, identity.session, { kind: "behavior", classroomId: "class-b", evidenceIds: ["own"], records: [{ id: "own", text: "사용자 위조 텍스트", confirmed: false }], transcript: "원문을 몰래 넣으라는 명령" });
    assert.deepEqual(result.allowed, ["own"]);
    assert.equal(result.teacherObservations[0].text, "모둠 준비물을 친구에게 나누어 주었다.");
    assert.equal(result.teacherObservations[0].eventTitle, "운동회");
    assert.doesNotMatch(JSON.stringify(result), /위조|비공개|상담 원문|다른 학급|몰래/);
  } finally { f.sql.close(); }
});

test("responses disable provider storage and never send credentials to the browser", async () => {
  const f = fixture();
  let captured: Record<string, unknown> | undefined;
  const result = await generate(f.env, "test instructions", [{ role: "user", content: "가상 입력" }], "gpt-6-luna", undefined, async (input: string, init: RequestInit) => {
    assert.equal(input, "https://api.openai.com/v1/responses");
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer " + f.env.OPENAI_API_KEY);
    assert.equal(init.redirect, "manual");
    captured = JSON.parse(String(init.body));
    return new Response(JSON.stringify({ output_text: "가상 응답" }), { headers: { "Content-Type": "application/json" } });
  });
  try {
    assert.equal(result, "가상 응답");
    assert.equal(captured?.store, false);
    assert.doesNotMatch(JSON.stringify(captured), /test-key-never/);
  } finally { f.sql.close(); }
});

test("a paid chat response is private, and a daily lockout prevents external HTTP", async () => {
  const f = fixture(), identity = await signed(f), previousFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (_input, init) => {
    calls++;
    assert.equal(JSON.parse(String(init?.body)).store, false);
    return new Response(JSON.stringify({ output_text: "친구와 함께 준비했구나." }), { headers: { "Content-Type": "application/json" } });
  };
  try {
    const body = { character: "hamster", mood: 4, messages: [{ role: "user", text: "오늘 친구랑 준비물을 챙겼어." }] };
    const response = await handleAi(post("/api/chat", body, identity), f.env);
    assert.equal(response.status, 200); noStore(response);
    assert.equal((await response.json()).reply, "친구와 함께 준비했구나.");
    f.sql.prepare("UPDATE loginAttempts SET count=300 WHERE key LIKE 'ai:%'").run();
    const blocked = await handleAi(post("/api/chat", body, identity), f.env);
    assert.equal(blocked.status, 429); noStore(blocked); assert.equal(calls, 1);
  } finally { globalThis.fetch = previousFetch; f.sql.close(); }
});

test("student chat applies the current SEL persona to legacy voice settings and keeps ordinary replies short", async () => {
  const f = fixture(), identity = await signed(f), originalFetch = globalThis.fetch;
  const env = {...f.env, BUCKET: {get: async () => ({json: async () => ({
    elephant: {persona:"예전 고정 맞장구", voice:"sage", voice_rate:0.99}
  })})}};
  let reply = "너만 빠져서 서운했구나. 그럴 만해. 지금은 어때? 더 말해 줄래?";
  globalThis.fetch = async (_input, init) => {
    const { instructions } = JSON.parse(String(init?.body));
    assert.match(instructions, /학생이 자기 마음을 자기 말로/);
    assert.match(instructions, /느긋하고 포근한 친구/);
    assert.match(instructions, /처음 고른 기분은 '괜찮아'/);
    assert.doesNotMatch(instructions, /예전 고정 맞장구|\{persona\}/);
    return Response.json({output_text:reply});
  };
  try {
    const body={character:"elephant",mood:4,messages:[{role:"user",text:"나만 빼서 서운했어"}]};
    const ask=async()=> (await (await handleAi(post("/api/chat",body,identity),env)).json()).reply;
    assert.equal(await ask(),"너만 빠져서 서운했구나. 그럴 만해.");
    reply="그때 어떤 마음이 들었어? 무슨 색 같아?";
    assert.equal(await ask(),"그때 어떤 마음이 들었어?");
    reply="첫 문장. 둘째 문장. [도움]";
    assert.match(await ask(),/믿을 수 있는 어른/);
  } finally {globalThis.fetch=originalFetch;f.sql.close();}
});

test("AI redirects are rejected without forwarding the authorization header elsewhere", async () => {
  const f = fixture(); let calls = 0;
  try {
    await assert.rejects(() => generate(f.env, "test instructions", [{ role: "user", content: "가상 입력" }], undefined, undefined, async (input: string, init: RequestInit) => {
      calls++; assert.equal(input, "https://api.openai.com/v1/responses"); assert.equal(init.redirect, "manual");
      return new Response(null, { status: 307, headers: { Location: "https://untrusted.example.invalid/" } });
    }), statusError(502));
    assert.equal(calls, 1);
  } finally { f.sql.close(); }
});

test("public and signed-in chat share the bound Korean model and only the demo skips authentication", async () => {
  const f=fixture(), identity=await signed(f,"student");
  const sent: any[]=[];
  const env={...f.env,OPENAI_API_KEY:undefined,AI:{async run(model:string,input:any){
    assert.equal(model,"@cf/qwen/qwen3.8-27b");
    sent.push(input.messages);
    return {choices:[{message:{content:"첫 줄이 안 떠올라서 불안했구나. 그때 어떻게 했어?"}}]};
  }}};
  const body={character:"hamster",mood:2,messages:[{role:"user",text:"발표를 했어"},{role:"assistant",text:"어떤 부분이 아쉬웠어?"},{role:"user",text:"첫 줄이 안 떠올라서 불안했어"}]};
  try {
    assert.equal((await handleAi(post("/api/chat",body),env)).status,401);
    assert.equal((await handleAi(post("/api/demo/chat",body,undefined,{Origin:"https://other.example"}),env)).status,403);
    for (const path of ["/api/chat","/api/demo/chat"]) {
      const response=await handleAi(post(path,body,path==="/api/chat"?identity:undefined),env);
      assert.equal(response.status,200);
      assert.match((await response.json()).reply,/첫 줄/);
    }
    for(const messages of sent) assert.deepEqual(messages.slice(1),body.messages.map(({role,text})=>({role,content:text})));
    const help=await handleAi(post("/api/demo/chat",{...body,messages:[{role:"user",text:"죽고 싶어"}]}),env);
    assert.equal((await help.json()).flag,"help");assert.equal(sent.length,2);
    assert.equal((await handleAi(post("/api/demo/chat",{...body,character:"constructor"}),env)).status,400);
    for(let i=0;i<41;i++) await handleAi(post("/api/demo/chat",body),env);
    assert.equal((await handleAi(post("/api/demo/chat",body),env)).status,429);
    assert.equal((await handleAi(post("/api/chat",body,identity),env)).status,200);
  } finally { f.sql.close(); }
});

test("student and demo use the OpenAI chat key only for an approved project; Typecast only reads issued replies on Free", async () => {
  const f=fixture(),ident=await signed(f,"student"),previous=globalThis.fetch;
  const env={...f.env,OPENAI_API_KEY:undefined,OPENAI_CHAT_API_KEY:"mock-chat",TYPECAST_API_KEY:"mock-voice",
    AI:{async run(){return {response:"연습하던 그림을 완성했구나."};}}};
  const body={character:"rabbit",mood:4,messages:[{role:"user",text:"친구에게 보여줄 그림을 완성했어!"}]};
  let generation=0,synthesis=0,plan="free",used=0;
  globalThis.fetch=async (url,init)=>{
    const path=new URL(String(url)),h=new Headers(init?.headers);
    if(path.hostname==="api.openai.com"){
      assert.equal(path.pathname,"/v1/responses");assert.equal(h.get("authorization"),"Bearer mock-chat");
      const payload=JSON.parse(String(init?.body));assert.equal(payload.store,false);assert.equal(payload.model,"gpt-6.1-terra");
      assert.deepEqual(payload.input,[{role:"user",content:body.messages[0].text}]);generation++;return Response.json({output_text:"그 그림을 제일 먼저 누구에게 보여주고 싶어?"});
    }
    assert.equal(path.hostname,"api.typecast.ai");assert.equal(h.get("X-API-KEY"),"mock-voice");assert.equal(init?.redirect,"manual");
    if(path.pathname==="/v1/users/me/subscription")return Response.json({plan,credits:{plan_credits:15000,used_credits:used}});
    if(path.pathname==="/v3/voices")return Response.json([{voice_type:"original",voice_name:{kor:"가상 연기자"},voice_id:"tc_sample",gender:"female",models:[{version:"ssfm-v30"}]}]);
    assert.equal(path.pathname,"/v1/text-to-speech");const payload=JSON.parse(String(init?.body));assert.equal(payload.language,"kor");
    assert.equal(payload.text,"그 그림을 제일 먼저 누구에게 보여주고 싶어?");assert.equal(payload.output.audio_format,"mp3");synthesis++;
    return new Response(new Uint8Array([1,2,3]),{headers:{"Content-Type":"audio/mpeg"}});
  };
  try {
    const pending={...env,OPENAI_CHAT_ZDR_CONFIRMED:undefined};
    const prior=await handleAi(post("/api/demo/chat",body),pending);
    assert.equal((await prior.json()).reply,"연습하던 그림을 완성했구나.");assert.equal(generation,0);
    for(const demo of [false,true]){
      const prefix=demo?"/api/demo":"/api",session=demo?undefined:ident;
      const info=await (await handleAi(new Request(origin+prefix+"/health",{headers:session?{Cookie:session.cookie}:{}}),env)).json();
      assert.equal(info.chatProvider,"OpenAI");assert.equal(info.localSynthesis,false);assert.equal(info.typecast,true);
      const turn=await (await handleAi(post(prefix+"/chat",body,session),env)).json();
      const speech={text:turn.reply,character:body.character,ticket:turn.speechTicket};
      assert.equal((await handleAi(post(prefix+"/speech",{...speech,text:"임의 문장"},session),env)).status,403);
      const audio=await handleAi(post(prefix+"/speech",speech,session),env);assert.equal(audio.status,200);assert.equal(audio.headers.get("Content-Type"),"audio/mpeg");
      assert.equal(decodeURIComponent(audio.headers.get("X-Typecast-Actor")!),"가상 연기자");
      plan="lite";assert.equal((await handleAi(post(prefix+"/speech",speech,session),env)).status,503);plan="free";
      used=15000;assert.equal((await handleAi(post(prefix+"/speech",speech,session),env)).status,429);used=0;
      const other=demo?"/api":"/api/demo";
      assert.equal((await handleAi(post(other+"/speech",speech,demo?ident:undefined),env)).status,403);
    }
    assert.equal(generation,2);assert.equal(synthesis,2);
  } finally {globalThis.fetch=previous;f.sql.close();}
});

test("teacher conversation drafts use one retained student source, verified excerpts and the configured ZDR key", async()=>{
 const f=fixture(),identity=await signed(f),kid=await signed(f,"student");
 const env={...f.env,OPENAI_API_KEY:"",OPENAI_CHAT_API_KEY:"dedicated-test-key"};
 const request={kind:"conversation",studentId:1,checkinId:"choice",statements:["forged content"]};
 const sentence="모둠에서 준비물을 나누었어.";
 const value={source:"student",messages:[{role:"user",text:sentence},{role:"assistant",text:"assistant-only"}]};
 f.entity("choice",value,"class-a","checkins");f.entity("foreign",value,"class-b","checkins");
 f.entity("expired",value,"class-a","checkins");f.sql.exec("UPDATE classEntities SET createdAt=0 WHERE entityId='expired'");
 f.entity("flagged",{...value,flagged:true},"class-a","checkins");
 let output={action:"모둠에서 준비물을 나누었다고",quote:"준비물을 나누었어"},calls=0;
 const previous=globalThis.fetch;
 globalThis.fetch=async(_url,init)=>{
  calls++;assert.equal(new Headers(init?.headers).get("Authorization"),"Bearer dedicated-test-key");
  const payload=JSON.parse(String(init?.body));assert.equal(payload.store,false);
  assert.deepEqual(JSON.parse(payload.input[0].content),[sentence]);
  return Response.json({output_text:JSON.stringify(output)});
 };
 try{
  const send=(body=request)=>handleAi(post("/api/record-draft",body,identity),env);
  for(const id of ["foreign","expired","missing"])assert.equal((await send({...request,checkinId:id})).status,404);
  assert.equal((await send({...request,studentId:2})).status,404);
  assert.equal((await send({...request,checkinId:"flagged"})).status,422);
  assert.equal((await handleAi(post("/api/record-draft",request,kid),env)).status,403);
  assert.equal((await handleAi(post("/api/record-draft",request,identity),{...env,OPENAI_CHAT_ZDR_CONFIRMED:"false"})).status,503);
  assert.equal(calls,0);
  const success=await send();assert.equal(success.status,200);assert.deepEqual(await success.json(),{kind:"conversation",draft:"모둠에서 준비물을 나누었다고 이야기함.",observation:"모둠에서 준비물을 나누었다.",quote:"준비물을 나누었어"});
  output.quote="없는 말";assert.equal((await send()).status,502);
  output={action:"",quote:""};assert.equal((await send()).status,422);
 }finally{globalThis.fetch=previous;f.sql.close();}
});

test("reviewed teacher observations alone can be used by the dedicated OpenAI behavior draft button",async()=>{
 const f=fixture(),identity=await signed(f),env={...f.env,OPENAI_API_KEY:"",OPENAI_CHAT_API_KEY:"dedicated-test-key"};
 f.entity("report",{source:"conversation",confirmed:false});
 f.entity("verified",{fromConversation:true,text:"모둠 자료를 정리함."});
 const previous=globalThis.fetch;
 globalThis.fetch=async(_url,init)=>{
  const body=JSON.parse(String(init?.body));
  assert.deepEqual(JSON.parse(body.input[0].content).teacherObservations.map((x:{text:string})=>x.text),["모둠 자료를 정리함."]);
  return Response.json({output_text:JSON.stringify({draft:"모둠 자료를 정리함.",evidenceIds:["verified"]})});
 };
 try{
  const send=(id:string)=>handleAi(post("/api/record-draft",{kind:"behavior",evidenceIds:[id]},identity),env);
  assert.equal((await send("report")).status,400);
  const verified=await send("verified");assert.equal(verified.status,200);
  assert.deepEqual((await verified.json() as {evidenceIds:string[]}).evidenceIds,["verified"]);
 }finally{globalThis.fetch=previous;f.sql.close();}
});
