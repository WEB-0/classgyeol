/** Class-scoped durable records. Only route handlers supply authenticated actors. */
export interface StoreEnv { DB?: D1Database; BUCKET?: R2Bucket; BACKUP_MODE?: string; BACKUP_RETENTION_DAYS?: string; [key: string]: unknown; }
export interface Actor { role: string; teacherId?: string|null; studentId?: string|null; classroomId?: string|null; studentCodeVersion?:number|null; user?: {name?: string;email?: string}; }
export interface ClassroomRow { id:string;teacherId:string;name:string;academicYear:number;revision:number;stateJson:string;lastMutationId:string;updatedAt:number;lastBackupAt:number|null;lastBackupRevision?:number|null;backupError:string|null; }
export interface StudentRow { id:string;classroomId:string;seat:number;name:string;codeHash:string;codeVersion:number;active:number;createdAt:number;updatedAt:number; }
export type JsonObject = Record<string, any>;
export class StoreError extends Error { constructor(public status:number,message:string,public details?:JsonObject){super(message);} }
export const json = (value:unknown,status=200,headers:HeadersInit={}) => new Response(JSON.stringify(value),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff",...headers}});
export function errorResponse(error:unknown){const e=error as {status?:number;message?:string;details?:JsonObject};const status=Number.isInteger(e?.status)&&Number(e.status)>=400&&Number(e.status)<=599?Number(e.status):500;return json({error:status===500?"서버에서 처리하지 못했어요.":e.message,...e.details},status);}
export function dbOf(env:StoreEnv){if(!env.DB)throw new StoreError(503,"기록 저장소가 아직 연결되지 않았어요.");return env.DB;}
export async function readBody(request:Request,maxBytes=8*1024*1024):Promise<JsonObject>{if(!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json"))throw new StoreError(415,"JSON 형식으로 보내 주세요.");if(Number(request.headers.get("Content-Length")||0)>maxBytes)throw new StoreError(413,"보낼 기록이 너무 커요.");const reader=request.body?.getReader();if(!reader)throw new StoreError(400,"보낼 기록을 확인해 주세요.");const chunks:Uint8Array[]=[],decoder=new TextDecoder();let length=0,raw="";try{for(;;){const part=await reader.read();if(part.done)break;length+=part.value.byteLength;if(length>maxBytes){await reader.cancel();throw new StoreError(413,"보낼 기록이 너무 커요.");}raw+=decoder.decode(part.value,{stream:true});}raw+=decoder.decode();}finally{reader.releaseLock();}let value;try{value=JSON.parse(raw);}catch{throw new StoreError(400,"요청 형식을 확인해 주세요.");}if(!value||typeof value!=="object"||Array.isArray(value))throw new StoreError(400,"요청 형식을 확인해 주세요.");return value;}
export function kstDay(time:number|string|Date=Date.now()){const parts=new Intl.DateTimeFormat("en-US",{timeZone:"Asia/Seoul",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(time));const part=(type:string)=>parts.find(p=>p.type===type)!.value;return `${part("year")}-${part("month")}-${part("day")}`;}
export const todayKST=()=>kstDay();
export function recentSchoolDates(){const result:string[]=[],day=new Date(todayKST()+"T00:00:00Z");while(result.length<10){if(result.length===0||![0,6].includes(day.getUTCDay()))result.unshift(day.toISOString().slice(0,10));day.setUTCDate(day.getUTCDate()-1);}return result;}
export function validDate(v:unknown):v is string {return typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v+"T00:00:00Z"))&&new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;}
export function stringField(v:unknown,max:number,required=true){if(typeof v!=="string"||v.length>max||required&&!v.trim())throw new StoreError(400,"기록의 글자 수나 형식을 확인해 주세요.");return v.trim();}
export function recordId(v:unknown){const s=stringField(v,80);if(!/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/.test(s))throw new StoreError(400,"기록 번호를 확인해 주세요.");return s;}
export async function sha256(value:string|ArrayBuffer){const bytes=typeof value==="string"?new TextEncoder().encode(value):value;return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))).map(x=>x.toString(16).padStart(2,"0")).join("");}
export function accessCode(){const alphabet="0123456789ABCDEFGHJKMNPQRSTVWXYZ",bytes=crypto.getRandomValues(new Uint8Array(12));return Array.from(bytes,b=>alphabet[b&31]).join("");}
export const normalizedAccessCode=(v:string)=>v.toUpperCase().replace(/[-\s]/g,"");
export async function ownedClass(env:StoreEnv,actor:Actor){const db=dbOf(env);if(actor.role!=="teacher"||!actor.teacherId)throw new StoreError(403,"교사만 볼 수 있는 기록이에요.");return await db.prepare("SELECT * FROM classrooms WHERE teacherId = ?").bind(actor.teacherId).first<ClassroomRow>();}
export async function studentIdentity(env:StoreEnv,actor:Actor){if(actor.role!=="student"||!actor.studentId||!actor.classroomId)throw new StoreError(403,"학생 접속을 확인해 주세요.");const student=await dbOf(env).prepare("SELECT * FROM students WHERE id = ? AND classroomId = ? AND active = 1").bind(actor.studentId,actor.classroomId).first<StudentRow>();if(!student||actor.studentCodeVersion!=null&&actor.studentCodeVersion!==student.codeVersion)throw new StoreError(401,"학생 접속이 만료되었어요. 다시 접속해 주세요.");return student;}
export async function rosterOf(env:StoreEnv,id:string){return (await dbOf(env).prepare("SELECT * FROM students WHERE classroomId = ? ORDER BY seat").bind(id).all<StudentRow>()).results||[];}
export function emptyState(className:string,teacher:string):JsonObject{return {version:2,className,teacher,students:[],notes:[],checkins:[],relations:[],reviewed:[],acknowledged:[],notifications:[],records:{version:1,events:[],reflections:[],observations:[],behaviorDrafts:[],monthlyTarget:2}};}
const ENTITY_PATHS:Record<string,string>={notes:"notes",checkins:"checkins",events:"events",reflections:"reflections",observations:"observations",behaviorDrafts:"behaviorDrafts"};
export async function materialize(env:StoreEnv,row:ClassroomRow){
 const settings=JSON.parse(row.stateJson),state={...emptyState(row.name,settings.teacher||"선생님"),...settings,className:row.name};
 const roster=await rosterOf(env,row.id);const entities=(await dbOf(env).prepare("SELECT kind,payloadJson FROM classEntities WHERE classroomId = ? AND (kind != 'checkins' OR createdAt >= ?) ORDER BY createdAt, entityId").bind(row.id,checkinCutoff()).all<{kind:string;payloadJson:string}>()).results||[];
 for(const item of entities){const value=JSON.parse(item.payloadJson);if(item.kind==="notes"||item.kind==="checkins"||item.kind==="relations")state[item.kind].push(value);else if(ENTITY_PATHS[item.kind])state.records[item.kind].push(value);}
 // A relation judgement is shown only while the conversation it came from still exists.
 const chats=new Set(state.checkins.map((c:JsonObject)=>c.id));state.relations=state.relations.filter((r:JsonObject)=>chats.has(r.checkinId));
 state.notifications=[...state.checkins,...state.records.reflections].filter((x:JsonObject)=>x.flagged).map((x:JsonObject)=>({id:x.id,studentId:x.studentId}));
 state.historyDates=recentSchoolDates();
 state.students=roster.filter(x=>x.active).map(s=>{const list=state.checkins.filter((c:JsonObject)=>c.studentId===s.seat).sort((a:JsonObject,b:JsonObject)=>a.date.localeCompare(b.date)),last=list.at(-1),byDate=new Map(list.map((c:JsonObject)=>[c.recordDate||kstDay(c.date),c.mood]));const history=state.historyDates.map((date:string)=>byDate.get(date)??null);return {id:s.seat,name:s.name,history,topic:last?.topic||"hamster",emotion:last?.emotion||"",summary:last?.summary||"",quote:last?.messages?.filter((m:JsonObject)=>m.role==="user").at(-1)?.text||""};});
 return {state,roster};
}
export async function getState(env:StoreEnv,actor:Actor){
 let row:ClassroomRow|null;
 if(actor.role==="teacher")row=await ownedClass(env,actor);else {const s=await studentIdentity(env,actor);row=await dbOf(env).prepare("SELECT * FROM classrooms WHERE id = ?").bind(s.classroomId).first<ClassroomRow>();}
 if(!row)return {needsSetup:true,classroom:null,revision:0,data:null};
 const {state,roster}=await materialize(env,row);
 if(actor.role==="teacher")return {needsSetup:false,classroom:{id:row.id,name:row.name,academicYear:row.academicYear,roster:roster.map(s=>({id:s.id,seat:s.seat,name:s.name,active:!!s.active}))},revision:row.revision,data:state};
 const s=roster.find(x=>x.id===actor.studentId);if(!s)throw new StoreError(401,"학생 접속을 다시 확인해 주세요.");
 const data=emptyState(row.name,"");data.historyDates=state.historyDates;data.students=state.students.filter((x:JsonObject)=>x.id===s.seat);data.checkins=state.checkins.filter((x:JsonObject)=>x.studentId===s.seat);data.records.events=state.records.events;data.records.reflections=state.records.reflections.filter((x:JsonObject)=>x.studentId===s.seat);
 return {needsSetup:false,classroom:{id:row.id,name:row.name,academicYear:row.academicYear},revision:row.revision,data};
}
function uniqueRecords(value:unknown,max=20000){if(!Array.isArray(value)||value.length>max)throw new StoreError(400,"기록 목록을 확인해 주세요.");const seen=new Set<string>();return value.map((x:unknown)=>{if(!x||typeof x!=="object"||Array.isArray(x))throw new StoreError(400,"기록 형식을 확인해 주세요.");const item=x as JsonObject;const id=recordId(item.id);if(seen.has(id))throw new StoreError(400,"중복된 기록 번호가 있어요.");seen.add(id);return item;});}
const stamp=(v:unknown)=>typeof v==="string"&&v.length<=40&&!Number.isNaN(Date.parse(v))?v:new Date().toISOString();
function fieldDate(v:unknown,past=false){if(!validDate(v)||past&&v>todayKST())throw new StoreError(400,"실제 날짜를 확인해 주세요.");return v;}
const SENSITIVE=/자살|자해|죽고\s*싶|극단적\s*선택|가정\s*폭력|성\s*(?:폭력|추행|학대|폭행)|아동\s*학대|정신건강의학과|정신과\s*(?:진료|치료|상담)|정신\s*질환|우울증|조현병|공황장애|ADHD|자폐(?:증|스펙트럼)?|진단(?:명|서|을\s*받|받)|약물\s*치료|상담\s*(?:기록|내용)|심리\s*상담|부모(?:님)?(?:의|이|가)\s*(?:이혼|별거|소득|질병)|기초\s*생활\s*수급|한부모|가정\s*형편|가족\s*(?:소득|병력)/i;
export function academicRange(year:number,term:string){return term==="first"?[`${year}-03-01`,`${year}-08-31`]:term==="second"?[`${year}-09-01`,`${year+1}-02-${new Date(Date.UTC(year+1,2,0)).getUTCDate()}`]:[`${year}-03-01`,`${year+1}-02-${new Date(Date.UTC(year+1,2,0)).getUTCDate()}`];}
function draftEligible(draft:JsonObject,records:JsonObject){const [from,to]=academicRange(draft.year,draft.term),selected=(draft.evidenceIds||[]).map((id:string)=>records.observations.find((o:JsonObject)=>o.id===id));return selected.length>0&&!SENSITIVE.test(draft.text)&&selected.every((o:JsonObject)=>o&&o.studentId===draft.studentId&&o.source==="teacher"&&o.confirmed&&validDate(o.date)&&o.date>=from&&o.date<=to&&!SENSITIVE.test(o.text+" "+(records.events.find((e:JsonObject)=>e.id===o.eventId)?.title||"")))&&evidenceFingerprint(selected,records.events)===draft.evidenceFingerprint;}
export function validateTeacherChanges(input:JsonObject,current:JsonObject,roster:StudentRow[]){
 const out:JsonObject={...current};const seats=new Set(roster.filter(s=>s.active).map(s=>s.seat));const sid=(v:unknown)=>{if(!Number.isInteger(v)||!seats.has(v as number))throw new StoreError(400,"학급에 없는 학생 번호예요.");return v as number;};
 if(input.className!==undefined)out.className=stringField(input.className,60);
 if(input.teacher!==undefined)out.teacher=stringField(input.teacher,60);
 if(input.reviewed!==undefined){if(!Array.isArray(input.reviewed))throw new StoreError(400,"확인한 학생 목록을 확인해 주세요.");out.reviewed=[...new Set(input.reviewed.map(sid))];}
 if(input.acknowledged!==undefined){if(!Array.isArray(input.acknowledged)||input.acknowledged.length>30000)throw new StoreError(400,"알림 확인 목록을 확인해 주세요.");out.acknowledged=[...new Set(input.acknowledged.map(recordId))];}
 if(input.notes!==undefined)out.notes=uniqueRecords(input.notes).map(x=>({id:recordId(x.id),studentId:sid(x.studentId),text:stringField(x.text,1200),followup:!!x.followup,question:x.followup?stringField(x.question,200):"",used:!!x.used,observedOn:fieldDate(x.observedOn||x.date,true),date:fieldDate(x.observedOn||x.date,true),kind:"observation"}));
 if(input.relations!==undefined){
  if(!Array.isArray(input.relations)||input.relations.length>5000)throw new StoreError(400,"확인한 관계 이야기 목록을 확인해 주세요.");
  const chats=new Map<string,JsonObject>((current.checkins||[]).map((c:JsonObject)=>[c.id,c])),kept=new Map<string,JsonObject>();
  for(const x of input.relations){
   if(!x||typeof x!=="object"||Array.isArray(x))throw new StoreError(400,"기록 형식을 확인해 주세요.");
   const checkinId=recordId(x.checkinId),chat=chats.get(checkinId);
   if(!Number.isInteger(x.target)||!["positive","conflict","hidden"].includes(x.type))throw new StoreError(400,"관계 이야기의 학생과 종류를 확인해 주세요.");
   // The judgement goes with its conversation and with either student: a stale screen cannot bring it back.
   if(!chat||!seats.has(chat.studentId)||!seats.has(x.target))continue;
   if(x.target===chat.studentId)throw new StoreError(400,"관계 이야기의 학생과 종류를 확인해 주세요.");
   const id=`${checkinId}:${x.target}`;kept.set(id,{id,checkinId,studentId:chat.studentId,target:x.target,type:x.type,updatedAt:stamp(x.updatedAt)});
  }
  out.relations=[...kept.values()];
 }
 const records={...current.records},incoming=input.records;
 if(incoming!==undefined){if(!incoming||typeof incoming!=="object"||Array.isArray(incoming))throw new StoreError(400,"행사와 교사 기록 형식을 확인해 주세요.");
  if(incoming.monthlyTarget!==undefined){if(![1,2].includes(incoming.monthlyTarget))throw new StoreError(400,"월 기록 목표는 1회 또는 2회예요.");records.monthlyTarget=incoming.monthlyTarget;}
  if(incoming.events!==undefined)records.events=uniqueRecords(incoming.events,1000).map(x=>({id:recordId(x.id),date:fieldDate(x.date),title:stringField(x.title,60),question:stringField(x.question,200),category:stringField(x.category||"기타",30),createdAt:stamp(x.createdAt),updatedAt:stamp(x.updatedAt)}));
  const eventIds=new Set(records.events.map((e:JsonObject)=>e.id));
  if(records.reflections.some((x:JsonObject)=>!eventIds.has(x.eventId)))throw new StoreError(400,"학생 소감이 연결된 행사는 삭제할 수 없어요.");
  if(incoming.observations!==undefined)records.observations=uniqueRecords(incoming.observations).map(x=>{if(x.source!=="teacher" && !(x.source==="conversation" && x.confirmed===false))throw new StoreError(400,"학생 진술과 교사 관찰의 출처를 확인해 주세요.");if(x.eventId&&!eventIds.has(x.eventId))throw new StoreError(400,"관찰 기록에 연결된 행사가 없어요.");return {id:recordId(x.id),studentId:sid(x.studentId),date:fieldDate(x.date,true),text:stringField(x.text,1200),rawText:stringField(x.rawText||"",1200,false),eventId:x.eventId?recordId(x.eventId):"",area:stringField(x.area||"기타",40),source:x.source,...(x.fromConversation===true?{fromConversation:true}:{}),confirmed:!!x.confirmed,confirmedAt:x.confirmed?stamp(x.confirmedAt):"",createdAt:stamp(x.createdAt),updatedAt:stamp(x.updatedAt)};});
  if(incoming.behaviorDrafts!==undefined)records.behaviorDrafts=uniqueRecords(incoming.behaviorDrafts).map(x=>{if(!Number.isInteger(x.year)||x.year<2000||x.year>2100||!["year","first","second"].includes(x.term)||!Array.isArray(x.evidenceIds)||x.evidenceIds.length>40)throw new StoreError(400,"행발의 기간과 근거를 확인해 주세요.");const draft={id:recordId(x.id),studentId:sid(x.studentId),year:x.year,term:x.term,text:stringField(x.text,3000),evidenceIds:[...new Set(x.evidenceIds.map(recordId))] as string[],evidenceFingerprint:stringField(x.evidenceFingerprint||"",250000,false),mode:x.mode==="ai"?"ai":"extract",createdAt:stamp(x.createdAt),updatedAt:stamp(x.updatedAt),reviewedAt:x.reviewedText===x.text&&x.reviewedAt?stamp(x.reviewedAt):"",reviewedText:x.reviewedText===x.text&&x.reviewedAt?x.text:""};return draftEligible(draft,records)?draft:{...draft,reviewedAt:"",reviewedText:""};});
  // Any evidence edit invalidates an older approval, even when drafts were omitted from this patch.
  records.behaviorDrafts=records.behaviorDrafts.map((draft:JsonObject)=>draftEligible(draft,records)?draft:{...draft,reviewedAt:"",reviewedText:""});
  out.records=records;
 }
 return out;
}
function settingsOf(state:JsonObject){return {version:2,teacher:state.teacher||"선생님",reviewed:state.reviewed||[],acknowledged:state.acknowledged||[],records:{version:1,monthlyTarget:state.records.monthlyTarget,events:[],reflections:[],observations:[],behaviorDrafts:[]},notes:[],checkins:[],notifications:[],students:[]};}
function entityStatement(db:D1Database,classId:string,kind:string,item:JsonObject,source:string,token:string,now:number){const key=`${classId}:${kind}:${item.id}`;return db.prepare("INSERT INTO classEntities (key,classroomId,kind,entityId,subjectSeat,source,payloadJson,createdAt,updatedAt) SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM classrooms WHERE id = ? AND lastMutationId = ?) ON CONFLICT(key) DO UPDATE SET payloadJson=excluded.payloadJson,subjectSeat=excluded.subjectSeat,updatedAt=excluded.updatedAt").bind(key,classId,kind,item.id,item.studentId??null,source,JSON.stringify(item),Number.isNaN(Date.parse(item.createdAt))?now:Date.parse(item.createdAt),now,classId,token);}
export async function loadClassroomState(env:StoreEnv,classroomId:string){const row=await dbOf(env).prepare("SELECT * FROM classrooms WHERE id=?").bind(classroomId).first<ClassroomRow>();if(!row)throw new StoreError(404,"학급을 찾지 못했어요.");return {classroom:row,...await materialize(env,row)};}
export function evidenceFingerprint(records:JsonObject[],events:JsonObject[]){return JSON.stringify(records.map(x=>[x.id,x.date,x.text,x.eventId||"",events.find(e=>e.id===x.eventId)?.title||"",x.confirmed,x.source]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));}
export async function applyTeacherState(env:StoreEnv,row:ClassroomRow,state:JsonObject){
 const db=dbOf(env),now=Date.now(),token=crypto.randomUUID();const stmts=[db.prepare("UPDATE classrooms SET name=?,stateJson=?,revision=revision+1,lastMutationId=?,updatedAt=? WHERE id=? AND revision=?").bind(state.className,JSON.stringify(settingsOf(state)),token,now,row.id,row.revision)];
 const old=(await db.prepare("SELECT key,kind,entityId,payloadJson FROM classEntities WHERE classroomId=? AND source='teacher'").bind(row.id).all<{key:string;kind:string;entityId:string;payloadJson:string}>()).results||[];
 const desired=new Set<string>();
 for(const kind of ["notes","relations","events","observations","behaviorDrafts"]){const items=kind==="notes"||kind==="relations"?state[kind]||[]:state.records[kind];for(const item of items){const key=`${row.id}:${kind}:${item.id}`;desired.add(key);const previous=old.find(x=>x.key===key);if(previous?.payloadJson!==JSON.stringify(item))stmts.push(entityStatement(db,row.id,kind,item,"teacher",token,now));}}
 const removed=old.filter(x=>!desired.has(x.key));for(let i=0;i<removed.length;i+=50){const keys=removed.slice(i,i+50).map(x=>x.key);stmts.push(db.prepare(`DELETE FROM classEntities WHERE key IN (${keys.map(()=>"?").join(",")}) AND classroomId=? AND source='teacher' AND EXISTS (SELECT 1 FROM classrooms WHERE id=? AND lastMutationId=?)`).bind(...keys,row.id,row.id,token));}
 // D1 batches are atomic. Every dependent statement is guarded by this unique mutation token.
 const result=await db.batch(stmts);if(result[0]?.meta?.changes!==1)throw new StoreError(409,"다른 기기에서 기록이 바뀌었어요. 최신 기록을 불러온 뒤 다시 저장해 주세요.");return row.revision+1;
}
export async function saveTeacherState(env:StoreEnv,actor:Actor,body:JsonObject){
 const row=await ownedClass(env,actor);if(!row)throw new StoreError(404,"학급을 먼저 만들어 주세요.");if(!Number.isInteger(body.revision)||body.revision!==row.revision)throw new StoreError(409,"다른 기기에서 기록이 바뀌었어요. 최신 기록을 불러온 뒤 다시 저장해 주세요.",{revision:row.revision});
 if(!body.data||typeof body.data!=="object"||Array.isArray(body.data))throw new StoreError(400,"저장할 기록을 확인해 주세요.");const {state,roster}=await materialize(env,row);const next=validateTeacherChanges(body.data,state,roster);const revision=await applyTeacherState(env,row,next);return {saved:true,revision};
}
export async function createClassroom(env:StoreEnv,actor:Actor,body:JsonObject){
 if(actor.role!=="teacher"||!actor.teacherId)throw new StoreError(403,"교사만 학급을 만들 수 있어요.");if(await ownedClass(env,actor))throw new StoreError(409,"이미 만든 학급이 있어요.");
 const className=stringField(body.className,60),year=body.academicYear;if(!Number.isInteger(year)||year<2000||year>2100)throw new StoreError(400,"학년도를 확인해 주세요.");if(!Array.isArray(body.students)||body.students.length<1||body.students.length>40)throw new StoreError(400,"학생은 1~40명까지 등록할 수 있어요.");
 const seen=new Set<number>();const roster=await Promise.all(body.students.map(async(item:JsonObject)=>{if(!item||!Number.isInteger(item.seat)||item.seat<1||item.seat>99||seen.has(item.seat))throw new StoreError(400,"학생 번호가 중복되었거나 올바르지 않아요.");seen.add(item.seat);const code=accessCode();return {id:crypto.randomUUID(),seat:item.seat,name:stringField(item.name,40),accessCode:code,codeHash:await sha256(code)};}));
 const db=dbOf(env),id=crypto.randomUUID(),now=Date.now(),state=emptyState(className,actor.user?.name||"선생님");const statements=[db.prepare("INSERT INTO classrooms (id,teacherId,name,academicYear,revision,stateJson,lastMutationId,updatedAt) VALUES (?,?,?,?,1,?,?,?)").bind(id,actor.teacherId,className,year,JSON.stringify(settingsOf(state)),crypto.randomUUID(),now),...roster.map(s=>db.prepare("INSERT INTO students (id,classroomId,seat,name,codeHash,codeVersion,active,createdAt,updatedAt) VALUES (?,?,?,?,?,1,1,?,?)").bind(s.id,id,s.seat,s.name,s.codeHash,now,now))];
 try{await db.batch(statements);}catch(error){if(String(error).includes("UNIQUE"))throw new StoreError(409,"학급이 이미 만들어졌어요. 화면을 새로 열어 주세요.");throw error;}
 return {...await getState(env,actor),accessCodes:roster.map(s=>({id:s.id,seat:s.seat,name:s.name,accessCode:s.accessCode}))};
}
export async function rotateStudentCode(env:StoreEnv,actor:Actor,body:JsonObject){const row=await ownedClass(env,actor);if(!row)throw new StoreError(404,"학급을 찾지 못했어요.");const id=recordId(body.studentId),student=await dbOf(env).prepare("SELECT * FROM students WHERE id=? AND classroomId=? AND active=1").bind(id,row.id).first<StudentRow>();if(!student)throw new StoreError(404,"해당 학생을 찾지 못했어요.");const code=accessCode(),hash=await sha256(code);const results=await dbOf(env).batch([dbOf(env).prepare("UPDATE students SET codeHash=?,codeVersion=codeVersion+1,updatedAt=? WHERE id=? AND classroomId=? AND codeVersion=?").bind(hash,Date.now(),id,row.id,student.codeVersion),dbOf(env).prepare("DELETE FROM sessions WHERE studentId=? AND classroomId=? AND EXISTS (SELECT 1 FROM students WHERE id=? AND codeHash=?)").bind(id,row.id,id,hash)]);if(results[0]?.meta?.changes!==1)throw new StoreError(409,"다른 기기에서 접속 코드를 바꿨어요. 최신 접속 카드를 다시 확인해 주세요.");return {student:{id:student.id,seat:student.seat,name:student.name},accessCode:code};}
const IDIOM=/(배고파|웃겨|힘들어|졸려|더워|추워|귀여워|좋아|심심해|피곤해|맛있어|재밌어|재미있어|부끄러워|창피해|궁금해|보고\s*싶어)\s*죽겠\S*/g;
const BENIGN=/(문제|정답|답|개|점|퀴즈|시험|받아쓰기|주사|비)\S{0,3}\s*(다\s*|더\s*)?맞았|(숙제|공부|문제|준비물|청소|정리|만들기|그리기|발표|연습)\S{0,4}\s*(좀\s*|같이\s*)?도와\s*줘/g;
const URGENT=/죽고\s*싶|죽을\s*거|죽을래|죽어\s*버리|사라지고\s*싶|없어지고\s*싶|살기\s*싫|자살|자해|나를\s*때|날\s*때|때렸|때려|맞았|맞고\s*(있|왔|다녀|살)|괴롭|폭력|따돌|왕따|협박|살려\s*줘|도와\s*줘/;
export const needsHelp=(s:string)=>URGENT.test(s.replace(IDIOM," ").replace(BENIGN," "));
// Keep the anniversary date in Korea. Feb 29 records expire the following March 1.
export function checkinCutoff(now = Date.now()) {
 const day = new Date(kstDay(now) + "T00:00:00Z");
 day.setUTCFullYear(day.getUTCFullYear() - 1);
 return day.getTime() - 9 * 60 * 60 * 1000;
}

// Conversations and event reflections are student-origin text and share one receipt table.
async function removeCheckins(db:D1Database, predicate:string, bindings:(string|number)[], now:number, kind:"checkins"|"reflections"="checkins") {
 const where = `kind = '${kind}' AND ` + predicate;
 const statements = [
  db.prepare(`INSERT OR IGNORE INTO deletedCheckins (key,removedAt) SELECT key,? FROM classEntities WHERE ${where}`).bind(now,...bindings),
  db.prepare(`UPDATE classrooms SET revision=revision+1,updatedAt=? WHERE id IN (SELECT classroomId FROM classEntities WHERE ${where})`).bind(now,...bindings),
 ];
 // The teacher's relation judgement about a conversation is erased together with that conversation.
 if (kind === "checkins") statements.push(db.prepare(`DELETE FROM classEntities WHERE kind='relations' AND classroomId || ':checkins:' || json_extract(payloadJson,'$.checkinId') IN (SELECT key FROM classEntities WHERE ${where})`).bind(...bindings));
 statements.push(db.prepare(`DELETE FROM classEntities WHERE ${where}`).bind(...bindings));
 const results = await db.batch(statements);
 return results[results.length-1].meta.changes;
}

export async function deleteStudentCheckins(env:StoreEnv, actor:Actor, body:JsonObject) {
 const classroom = await ownedClass(env,actor);
 if (!classroom) throw new StoreError(404,"학급을 찾지 못했어요.");
 const {studentId, ids} = body;
 if (!Number.isInteger(studentId) || studentId < 1 || studentId > 99 || !Array.isArray(ids) || !ids.length || ids.length > 2000)
  throw new StoreError(400,"학생과 삭제할 대화를 확인해 주세요.");
 const selected = [...new Set(ids.map(recordId))];
 const deleted = await removeCheckins(dbOf(env), "classroomId=? AND subjectSeat=? AND entityId IN (SELECT value FROM json_each(?))",
  [classroom.id,studentId,JSON.stringify(selected)],Date.now());
 return {deleted,classroomId:classroom.id};
}

export async function expireStudentCheckins(env:StoreEnv, now=Date.now()) {
 const db = dbOf(env), cutoff = checkinCutoff(now);
 let total = 0;
 // Bound each transaction; a retried run continues from the remaining rows.
 for (;;) {
  const {results} = await db.prepare("SELECT key FROM classEntities WHERE kind='checkins' AND createdAt < ? LIMIT 500").bind(cutoff).all<{key:string}>();
  if (!results.length) break;
  total += await removeCheckins(db,"createdAt < ? AND key IN (SELECT value FROM json_each(?))",
   [cutoff,JSON.stringify(results.map(row=>row.key))],now);
 }
 await db.prepare("DELETE FROM deletedCheckins WHERE removedAt < ?").bind(cutoff).run();
 return total;
}

async function appendStudentEntity(env:StoreEnv,actor:Actor,kind:"checkins"|"reflections",clientId:string,make:(row:ClassroomRow,student:StudentRow)=>Promise<JsonObject>){
 const db=dbOf(env),student=await studentIdentity(env,actor),entityId=`s-${student.seat}-${recordId(clientId)}`;if(entityId.length>80)throw new StoreError(400,"요청 번호가 너무 길어요.");
 const row=await db.prepare("SELECT * FROM classrooms WHERE id=?").bind(student.classroomId).first<ClassroomRow>();if(!row)throw new StoreError(404,"학급을 찾지 못했어요.");
 const entry:JsonObject={...await make(row,student),id:entityId},now=Date.now(),token=crypto.randomUUID();
 // Student records are append-only. An atomic, idempotent batch avoids whole-class CAS retry storms.
 // Teacher replacement still uses revision CAS, so an arriving append invalidates a stale teacher edit.
 const eventGuard=kind==="reflections"?" AND EXISTS (SELECT 1 FROM classEntities WHERE classroomId=? AND kind='events' AND entityId=? AND json_extract(payloadJson,'$.date')<=?)":"";
 const args:unknown[]=[token,now,row.id,student.id,student.codeVersion,row.id,kind,entityId];if(kind==="reflections")args.push(row.id,entry.eventId,todayKST());
 const deletedGuard=" AND NOT EXISTS (SELECT 1 FROM deletedCheckins WHERE key=?)";
 const key=`${row.id}:${kind}:${entityId}`;
 args.push(key);
 const results=await db.batch([db.prepare("UPDATE classrooms SET revision=revision+1,lastMutationId=?,updatedAt=? WHERE id=? AND EXISTS (SELECT 1 FROM students WHERE id=? AND active=1 AND codeVersion=?) AND NOT EXISTS (SELECT 1 FROM classEntities WHERE classroomId=? AND kind=? AND entityId=?)"+eventGuard+deletedGuard).bind(...args),entityStatement(db,row.id,kind,entry,"student",token,now)]);
 const latest=await db.prepare("SELECT revision FROM classrooms WHERE id=?").bind(row.id).first<{revision:number}>();if(results[0]?.meta?.changes===1)return {saved:true,duplicate:false,revision:latest!.revision,entry};
 const existing=await db.prepare("SELECT payloadJson FROM classEntities WHERE classroomId=? AND kind=? AND entityId=?").bind(row.id,kind,entityId).first<{payloadJson:string}>();if(existing)return {saved:true,duplicate:true,revision:latest!.revision,entry:JSON.parse(existing.payloadJson)};
 await studentIdentity(env,actor);
 if(await db.prepare("SELECT 1 FROM deletedCheckins WHERE key=?").bind(key).first())return {saved:false,deleted:true,revision:latest!.revision};
 throw new StoreError(409,"행사 일정이 바뀌었어요. 최신 화면에서 다시 남겨 주세요.");
}
export async function saveStudentCheckin(env:StoreEnv,actor:Actor,body:JsonObject){
 const mood=body.mood;if(!Number.isInteger(mood)||mood<1||mood>5)throw new StoreError(400,"기분을 선택해 주세요.");const topic=stringField(body.topic,40);if(!["hamster","elephant","rabbit","dog","cat","penguin","fox","panda","bear","chick"].includes(topic))throw new StoreError(400,"이야기 주제를 확인해 주세요.");if(!Array.isArray(body.messages)||body.messages.length>24)throw new StoreError(400,"대화 길이를 확인해 주세요.");const messages=body.messages.filter((x:JsonObject)=>x?.role!=="meta").map((x:JsonObject)=>{if(!x||!["user","assistant"].includes(x.role))throw new StoreError(400,"대화 형식을 확인해 주세요.");return {role:x.role,text:stringField(x.text,x.role==="user"?600:600)};});const userMessages=messages.filter((x:JsonObject)=>x.role==="user");if(userMessages.length<1||userMessages.length>10)throw new StoreError(400,"학생 이야기는 한 번에 1~10개까지 저장할 수 있어요.");const flagged=userMessages.some((x:JsonObject)=>needsHelp(x.text))||messages.some((x:JsonObject)=>x.role==="assistant"&&(x.text.includes("[도움]")||x.text.includes("가까운 선생님이나 믿을 수 있는 어른에게 지금")));return appendStudentEntity(env,actor,"checkins",recordId(body.clientId),async(_row,s)=>({studentId:s.seat,mood,topic,messages,flagged,date:new Date().toISOString(),createdAt:new Date().toISOString(),source:"student"}));
}
export async function saveStudentReflection(env:StoreEnv,actor:Actor,body:JsonObject){const eventId=recordId(body.eventId),text=stringField(body.text,1000);return appendStudentEntity(env,actor,"reflections",recordId(body.clientId),async(row,s)=>{const eventRow=await dbOf(env).prepare("SELECT payloadJson FROM classEntities WHERE classroomId=? AND kind='events' AND entityId=?").bind(row.id,eventId).first<{payloadJson:string}>();if(!eventRow)throw new StoreError(404,"행사 일정을 찾지 못했어요.");const event=JSON.parse(eventRow.payloadJson);if(!validDate(event.date)||event.date>todayKST())throw new StoreError(400,"행사가 끝난 뒤에 이야기를 남겨 주세요.");return {studentId:s.seat,eventId,text,date:todayKST(),source:"student",flagged:needsHelp(text),createdAt:new Date().toISOString()};});}

// ---- Teacher-requested erasure: one reflection, one student, the whole class, or the teacher account. ----

export async function deleteStudentReflections(env:StoreEnv, actor:Actor, body:JsonObject) {
 const classroom = await ownedClass(env,actor);
 if (!classroom) throw new StoreError(404,"학급을 찾지 못했어요.");
 const {studentId, ids} = body;
 if (!Number.isInteger(studentId) || studentId < 1 || studentId > 99 || !Array.isArray(ids) || !ids.length || ids.length > 2000)
  throw new StoreError(400,"학생과 삭제할 소감을 확인해 주세요.");
 const selected = [...new Set(ids.map(recordId))];
 const deleted = await removeCheckins(dbOf(env), "classroomId=? AND subjectSeat=? AND entityId IN (SELECT value FROM json_each(?))",
  [classroom.id,studentId,JSON.stringify(selected)],Date.now(),"reflections");
 return {deleted,classroomId:classroom.id};
}

/** Older snapshot files still contain erased records. Provider recovery mode has no bucket to clean. */
async function purgeClassFiles(env:StoreEnv, classroomId:string, includeSettings:boolean) {
 if (!env.BUCKET) return;
 let cursor:string|undefined;
 for (;;) {
  const page = await env.BUCKET.list({prefix:`backups/${classroomId}/`,cursor});
  if (page.objects.length) await env.BUCKET.delete(page.objects.map(object=>object.key));
  if (!page.truncated) break;
  cursor = page.cursor;
 }
 if (includeSettings) await env.BUCKET.delete(`voice-settings/${classroomId}.json`);
}
const startsWith = (column:string) => `substr(${column},1,length(?))=?`;
const claimed = "EXISTS (SELECT 1 FROM classrooms WHERE id=? AND lastMutationId=?)";

/** Removes one student and every record about that student. Events and other students stay. */
export async function deleteStudent(env:StoreEnv, actor:Actor, body:JsonObject) {
 const db = dbOf(env), id = recordId(body.studentId);
 for (let attempt = 0; attempt < 3; attempt++) {
  const classroom = await ownedClass(env,actor);
  if (!classroom) throw new StoreError(404,"학급을 찾지 못했어요.");
  const roster = await rosterOf(env,classroom.id), student = roster.find(row=>row.id===id);
  if (!student) throw new StoreError(404,"해당 학생을 찾지 못했어요.");
  if (typeof body.confirmName !== "string" || body.confirmName.trim() !== student.name) throw new StoreError(400,"삭제할 학생의 이름을 그대로 입력해 주세요.");
  if (student.active && roster.filter(row=>row.active).length < 2) throw new StoreError(400,"마지막 학생은 따로 삭제할 수 없어요. 학급 전체 삭제를 사용해 주세요.");
  await purgeClassFiles(env,classroom.id,false);
  // A stale seat in the reviewed list would make every later teacher save fail validation.
  const settings = JSON.parse(classroom.stateJson), now = Date.now(), token = crypto.randomUUID(), usage = `ai:student:${student.id}:`;
  settings.reviewed = (Array.isArray(settings.reviewed)?settings.reviewed:[]).filter((seat:unknown)=>seat!==student.seat);
  const guard = [classroom.id,token];
  const results = await db.batch([
   db.prepare("UPDATE classrooms SET stateJson=?,revision=revision+1,lastMutationId=?,updatedAt=? WHERE id=? AND revision=?").bind(JSON.stringify(settings),token,now,classroom.id,classroom.revision),
   db.prepare(`DELETE FROM sessions WHERE studentId=? AND ${claimed}`).bind(student.id,...guard),
   db.prepare(`DELETE FROM backupMetadata WHERE classroomId=? AND ${claimed}`).bind(classroom.id,...guard),
   db.prepare(`DELETE FROM deletedCheckins WHERE (${startsWith("key")} OR ${startsWith("key")}) AND ${claimed}`)
    .bind(...[`${classroom.id}:checkins:s-${student.seat}-`,`${classroom.id}:reflections:s-${student.seat}-`].flatMap(prefix=>[prefix,prefix]),...guard),
   db.prepare(`DELETE FROM classEntities WHERE classroomId=? AND subjectSeat=? AND ${claimed}`).bind(classroom.id,student.seat,...guard),
   db.prepare(`DELETE FROM loginAttempts WHERE ${startsWith("key")} AND ${claimed}`).bind(usage,usage,...guard),
   db.prepare(`DELETE FROM students WHERE id=? AND classroomId=? AND ${claimed}`).bind(student.id,classroom.id,...guard),
   // Classmates' conversations stay, but relation judgements that point at this student go with the student.
   db.prepare(`DELETE FROM classEntities WHERE classroomId=? AND kind='relations' AND json_extract(payloadJson,'$.target')=? AND ${claimed}`).bind(classroom.id,student.seat,...guard),
  ]);
  // A record saved while the teacher was confirming changes the revision; reread and try again.
  if (results[0]?.meta?.changes === 1) return {deleted:true,classroomId:classroom.id,student:{id:student.id,seat:student.seat,name:student.name},records:results[4].meta.changes};
 }
 throw new StoreError(409,"기록이 저장되고 있어요. 잠시 뒤 다시 삭제해 주세요.");
}

async function removeClassroom(env:StoreEnv, classroom:ClassroomRow) {
 const db = dbOf(env), token = crypto.randomUUID(), guard = [classroom.id,token], prefix = `${classroom.id}:`;
 await purgeClassFiles(env,classroom.id,true);
 // Deletion wins over a concurrent save: later student writes find no classroom and store nothing.
 const results = await db.batch([
  db.prepare("UPDATE classrooms SET revision=revision+1,lastMutationId=?,updatedAt=? WHERE id=?").bind(token,Date.now(),classroom.id),
  db.prepare(`DELETE FROM sessions WHERE classroomId=? AND ${claimed}`).bind(classroom.id,...guard),
  db.prepare(`DELETE FROM deletedCheckins WHERE ${startsWith("key")} AND ${claimed}`).bind(prefix,prefix,...guard),
  db.prepare(`DELETE FROM backupMetadata WHERE classroomId=? AND ${claimed}`).bind(classroom.id,...guard),
  db.prepare(`DELETE FROM classEntities WHERE classroomId=? AND ${claimed}`).bind(classroom.id,...guard),
  db.prepare(`DELETE FROM loginAttempts WHERE EXISTS (SELECT 1 FROM students s WHERE s.classroomId=? AND substr(loginAttempts.key,1,length('ai:student:'||s.id||':'))='ai:student:'||s.id||':') AND ${claimed}`).bind(classroom.id,...guard),
  db.prepare(`DELETE FROM students WHERE classroomId=? AND ${claimed}`).bind(classroom.id,...guard),
  db.prepare("DELETE FROM classrooms WHERE id=? AND lastMutationId=?").bind(classroom.id,token),
 ]);
 if (results.at(-1)?.meta?.changes !== 1) throw new StoreError(409,"학급을 삭제하지 못했어요. 화면을 새로 연 뒤 다시 시도해 주세요.");
 return {students:results[6].meta.changes,records:results[4].meta.changes};
}

/** Year-end erasure. The teacher account stays and can open a new class. */
export async function deleteClassroom(env:StoreEnv, actor:Actor, body:JsonObject) {
 const classroom = await ownedClass(env,actor);
 if (!classroom) throw new StoreError(404,"삭제할 학급이 없어요.");
 if (typeof body.confirmName !== "string" || body.confirmName.trim() !== classroom.name) throw new StoreError(400,"삭제할 학급 이름을 그대로 입력해 주세요.");
 return {deleted:true,...await removeClassroom(env,classroom)};
}

/** Withdrawal removes the class first, then the teacher's sessions, usage counters and account row. */
export async function deleteTeacherAccount(env:StoreEnv, actor:Actor, body:JsonObject) {
 if (actor.role !== "teacher" || !actor.teacherId) throw new StoreError(403,"교사만 계정을 삭제할 수 있어요.");
 const email = String(actor.user?.email||"").toLowerCase();
 if (!email || typeof body.confirmEmail !== "string" || body.confirmEmail.trim().toLowerCase() !== email) throw new StoreError(400,"탈퇴할 계정의 이메일을 그대로 입력해 주세요.");
 const classroom = await ownedClass(env,actor);
 if (classroom) await removeClassroom(env,classroom);
 const usage = `ai:teacher:${actor.teacherId}:`;
 const results = await dbOf(env).batch([
  dbOf(env).prepare("DELETE FROM sessions WHERE teacherId=?").bind(actor.teacherId),
  dbOf(env).prepare(`DELETE FROM loginAttempts WHERE ${startsWith("key")}`).bind(usage,usage),
  dbOf(env).prepare("DELETE FROM teachers WHERE id=? AND NOT EXISTS (SELECT 1 FROM classrooms WHERE teacherId=?)").bind(actor.teacherId,actor.teacherId),
 ]);
 if (results[2]?.meta?.changes !== 1) throw new StoreError(409,"계정을 삭제하지 못했어요. 다시 로그인한 뒤 시도해 주세요.");
 return {deleted:true};
}
