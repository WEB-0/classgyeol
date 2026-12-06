import { Actor, ClassroomRow, JsonObject, StoreEnv, StoreError, checkinCutoff, dbOf, getState, kstDay, materialize, ownedClass, recordId, rosterOf, sha256, validateTeacherChanges } from "./store";

interface BackupRow {id:string;classroomId:string;objectKey:string;sha256:string;sizeBytes:number;createdAt:number;revision:number;reason:string;}
const publicMeta=(x:BackupRow)=>({id:x.id,createdAt:x.createdAt,sizeBytes:x.sizeBytes,size:x.sizeBytes,reason:x.reason,revision:x.revision,sha256:x.sha256});
const retention=(env:StoreEnv)=>Math.max(7,Math.min(90,Number(env.BACKUP_RETENTION_DAYS)||30));
const isoDay=kstDay;
const rosterIdentity=(rows:Awaited<ReturnType<typeof rosterOf>>)=>rows.map(x=>({id:x.id,seat:x.seat,name:x.name,active:!!x.active}));
const providerRecovery=(env:StoreEnv)=>env.BACKUP_MODE==="d1-time-travel";
const providerMessage="기록은 서버에 저장돼요. 최근 7일 이내 시점으로 전체 데이터베이스를 관리자가 복구할 수 있어요. 학급별 백업 파일 생성·내려받기·복원은 제공하지 않아요.";
function providerStatus(){return {ready:true,mode:"provider-time-travel",providerManaged:true,snapshotCreated:false,retentionDays:7,recoveryScope:"database",manualSnapshots:false,teacherRestore:false,lastBackupAt:null,lastBackupRevision:null,error:null,message:providerMessage};}
function requireSnapshotMode(env:StoreEnv){if(providerRecovery(env))throw new StoreError(503,"현재 무료 운영 방식에서는 학급별 백업 파일 생성·내려받기·복원을 제공하지 않아요. 최근 7일 이내 시점의 전체 데이터베이스 복구는 관리자에게 요청해 주세요.");}

/** Writes immutable revision snapshots, so a slower old request can never overwrite a newer backup. */
export async function createBackup(env:StoreEnv,classroomId:string,reason="automatic"){
 requireSnapshotMode(env);
 const db=dbOf(env);if(!env.BUCKET)throw new StoreError(503,"백업 저장소가 아직 연결되지 않았어요.");
 const row=await db.prepare("SELECT * FROM classrooms WHERE id=?").bind(classroomId).first<ClassroomRow>();if(!row)throw new StoreError(404,"학급을 찾지 못했어요.");
 const {state,roster}=await materialize(env,row),id=crypto.randomUUID(),now=Date.now();
 // A read racing a new write is retried, rather than giving a mixed-revision snapshot its old number.
 const check=await db.prepare("SELECT revision FROM classrooms WHERE id=?").bind(classroomId).first<{revision:number}>();
 if(check?.revision!==row.revision)throw new StoreError(409,"기록이 저장되고 있어요. 백업을 다시 만들어 주세요.");
 const snapshot={kind:"classgyeol-server-backup",version:1,classroom:{id:row.id,name:row.name,academicYear:row.academicYear,revision:row.revision},roster:rosterIdentity(roster),createdAt:now,data:state};
 const raw=JSON.stringify(snapshot),bytes=new TextEncoder().encode(raw);if(bytes.byteLength>100*1024*1024)throw new StoreError(413,"백업 자료가 커졌어요. 관리자에게 분할 백업을 요청해 주세요.");
 const hash=await sha256(bytes.buffer),objectKey=`backups/${row.id}/${isoDay(now)}/${row.revision}-${id}.json`;
 await env.BUCKET.put(objectKey,bytes,{httpMetadata:{contentType:"application/json"},customMetadata:{classroomId:row.id,revision:String(row.revision),sha256:hash}});
 try{await db.prepare("INSERT INTO backupMetadata (id,classroomId,objectKey,sha256,sizeBytes,createdAt,revision,reason) VALUES (?,?,?,?,?,?,?,?)").bind(id,row.id,objectKey,hash,bytes.byteLength,now,row.revision,reason).run();}catch(error){await env.BUCKET.delete(objectKey).catch(()=>{});throw error;}
 await db.prepare("UPDATE classrooms SET lastBackupAt=?,lastBackupRevision=?,backupError=NULL WHERE id=? AND COALESCE(lastBackupRevision,0)<=?").bind(now,row.revision,row.id,row.revision).run();
 const meta={id,classroomId:row.id,objectKey,sha256:hash,sizeBytes:bytes.byteLength,createdAt:now,revision:row.revision,reason};
 await pruneBackups(env,row.id).catch(()=>{});return publicMeta(meta);
}
export async function backupAfterWrite(env:StoreEnv,classroomId:string){
 // Time Travel is provider-managed database recovery, not an application snapshot per write.
 if(providerRecovery(env)){dbOf(env);return {ok:true,...providerStatus()};}
 let error:unknown;for(let attempt=0;attempt<3;attempt++){try{return {ok:true,...await createBackup(env,classroomId,"automatic")};}catch(caught){error=caught;if((caught as StoreError)?.status!==409)break;}}
 const message="기록은 서버에 저장됐지만 자동 백업을 만들지 못했어요. 교사 화면에서 다시 백업해 주세요.";
 await dbOf(env).prepare("UPDATE classrooms SET backupError=? WHERE id=? AND COALESCE(lastBackupRevision,0)<revision").bind(message,classroomId).run().catch(()=>{});
 console.error("Automatic classroom backup failed",error instanceof Error?error.name:"UnknownError");return {ok:false,error:message};
}
async function pruneBackups(env:StoreEnv,classroomId:string){if(!env.BUCKET)return;const rows=(await dbOf(env).prepare("SELECT * FROM backupMetadata WHERE classroomId=? ORDER BY revision DESC,createdAt DESC").bind(classroomId).all<BackupRow>()).results||[],cutoff=Date.now()-retention(env)*86400_000,keep=new Set<string>(),days=new Set<string>();
 rows.forEach((x,i)=>{const day=isoDay(x.createdAt);if(i<20||x.createdAt>=cutoff&&!days.has(day)||x.reason==="before-restore"&&x.createdAt>=cutoff){keep.add(x.id);days.add(day);}});
 for(const x of rows.filter(x=>!keep.has(x.id))){if(!x.objectKey.startsWith(`backups/${classroomId}/`))continue;await env.BUCKET.delete(x.objectKey);await dbOf(env).prepare("DELETE FROM backupMetadata WHERE id=? AND classroomId=?").bind(x.id,classroomId).run();}
}
export async function backupList(env:StoreEnv,actor:Actor){const row=await ownedClass(env,actor);if(providerRecovery(env))return {backups:[],status:{...providerStatus(),currentRevision:row?.revision??null}};if(!row)return {backups:[],status:{ready:!!env.BUCKET,mode:"on-save",lastBackupAt:null,error:null,message:"학급을 만들면 기록 저장 시 자동 백업을 시작해요.",retentionDays:retention(env)}};
 const entries=(await dbOf(env).prepare("SELECT * FROM backupMetadata WHERE classroomId=? ORDER BY revision DESC,createdAt DESC LIMIT 100").bind(row.id).all<BackupRow>()).results||[];
 return {backups:entries.map(publicMeta),status:{ready:!!env.BUCKET,mode:"on-save",lastBackupAt:row.lastBackupAt,lastBackupRevision:row.lastBackupRevision||null,currentRevision:row.revision,error:row.backupError,message:!env.BUCKET?"백업 저장소를 연결해야 해요.":row.backupError?"기록은 저장되어 있어요. 자동 백업을 다시 만들어 주세요.":row.lastBackupRevision===row.revision?"현재 기록이 저장될 때 자동으로 백업되었어요.":"기록 저장 시 자동 백업을 만들어요. 최신 백업 상태를 확인해 주세요.",retentionDays:retention(env)}};
}
async function ownedBackup(env:StoreEnv,actor:Actor,id:string){const classroom=await ownedClass(env,actor);requireSnapshotMode(env);if(!classroom)throw new StoreError(404,"학급을 찾지 못했어요.");const backup=await dbOf(env).prepare("SELECT * FROM backupMetadata WHERE id=? AND classroomId=?").bind(recordId(id),classroom.id).first<BackupRow>();if(!backup||!backup.objectKey.startsWith(`backups/${classroom.id}/`))throw new StoreError(404,"백업을 찾지 못했어요.");if(!env.BUCKET)throw new StoreError(503,"백업 저장소가 연결되지 않았어요.");const object=await env.BUCKET.get(backup.objectKey);if(!object)throw new StoreError(404,"백업 파일을 찾지 못했어요.");const bytes=await object.arrayBuffer();if(bytes.byteLength!==backup.sizeBytes||await sha256(bytes)!==backup.sha256)throw new StoreError(422,"백업 파일의 무결성을 확인하지 못했어요. 복원하지 않았습니다.");return {classroom,backup,bytes};}
export async function downloadBackup(env:StoreEnv,actor:Actor,id:string){const {backup,bytes}=await ownedBackup(env,actor,id);return new Response(bytes,{headers:{"Content-Type":"application/json; charset=utf-8","Content-Disposition":`attachment; filename="classgyeol-backup-${isoDay(backup.createdAt)}-${backup.revision}.json"`,"Cache-Control":"no-store, private","X-Content-Type-Options":"nosniff","Vary":"Cookie"}});}
export async function restoreBackup(env:StoreEnv,actor:Actor,body:JsonObject){
 requireSnapshotMode(env);
 if(body.confirm!==true)throw new StoreError(400,"교체할 백업을 확인해 주세요.");const {classroom,bytes}=await ownedBackup(env,actor,recordId(body.backupId));if(body.revision!==classroom.revision)throw new StoreError(409,"다른 기기에서 기록이 바뀌었어요. 최신 기록을 확인한 뒤 복원해 주세요.");
 let payload;try{payload=JSON.parse(new TextDecoder().decode(bytes));}catch{throw new StoreError(422,"백업 내용을 읽지 못했어요.");}
 const roster=await rosterOf(env,classroom.id);if(payload.kind!=="classgyeol-server-backup"||payload.version!==1||payload.classroom?.id!==classroom.id||payload.classroom?.academicYear!==classroom.academicYear||JSON.stringify(payload.roster)!==JSON.stringify(rosterIdentity(roster)))throw new StoreError(422,"학급·학년도·학생 명단이 현재 기록과 달라 복원하지 않았어요.");
 const source=payload.data;if(!source||source.version!==2||!Array.isArray(source.checkins)||!source.records||!Array.isArray(source.records.reflections))throw new StoreError(422,"백업 기록 형식을 확인하지 못했어요.");
 const seats=new Set(roster.map(s=>s.seat)),seen=new Set<string>();for(const item of [...source.checkins,...source.records.reflections]){recordId(item.id);if(seen.has(item.id)||!seats.has(item.studentId)||item.source!=="student")throw new StoreError(422,"백업의 학생 기록 연결을 확인하지 못했어요.");seen.add(item.id);}
 const restored=validateTeacherChanges(source,source,roster);restored.records.behaviorDrafts.forEach((d:JsonObject)=>{d.reviewedAt="";d.reviewedText="";});
 // A successful pre-restore snapshot is mandatory; a failed backup never destroys current records.
 await createBackup(env,classroom.id,"before-restore");
 const current=await dbOf(env).prepare("SELECT * FROM classrooms WHERE id=?").bind(classroom.id).first<ClassroomRow>();if(!current||current.revision!==classroom.revision)throw new StoreError(409,"백업 준비 중 새 기록이 들어왔어요. 현재 기록을 확인해 주세요.");
 const token=crypto.randomUUID(),now=Date.now(),settings={version:2,teacher:restored.teacher,reviewed:restored.reviewed,acknowledged:[],records:{version:1,monthlyTarget:restored.records.monthlyTarget,events:[],reflections:[],observations:[],behaviorDrafts:[]},notes:[],checkins:[],notifications:[],students:[]};
 const statements=[dbOf(env).prepare("UPDATE classrooms SET name=?,stateJson=?,revision=revision+1,lastMutationId=?,updatedAt=? WHERE id=? AND revision=?").bind(restored.className,JSON.stringify(settings),token,now,classroom.id,classroom.revision),dbOf(env).prepare("DELETE FROM classEntities WHERE classroomId=? AND EXISTS (SELECT 1 FROM classrooms WHERE id=? AND lastMutationId=?)").bind(classroom.id,classroom.id,token)];
 const cutoff=checkinCutoff(now);
 for(const kind of ["notes","checkins","events","reflections","observations","behaviorDrafts"]){
  const items=kind==="notes"||kind==="checkins"?restored[kind]:restored.records[kind];
  for(const item of items){
   const isChat=kind==="checkins", key=`${classroom.id}:${kind}:${item.id}`;
   const timestamp=Date.parse(item.createdAt || item.date);
   if(isChat && (!Number.isFinite(timestamp) || timestamp<cutoff))continue;
   const sourceRole=isChat||kind==="reflections"?"student":"teacher";
   // Deleted conversations and reflections stay deleted even when an older snapshot is restored.
   const erasable=isChat||kind==="reflections";
   const deletionGuard=erasable?" AND NOT EXISTS (SELECT 1 FROM deletedCheckins WHERE key=?)":"";
   statements.push(dbOf(env).prepare("INSERT INTO classEntities (key,classroomId,kind,entityId,subjectSeat,source,payloadJson,createdAt,updatedAt) SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM classrooms WHERE id=? AND lastMutationId=?)"+deletionGuard)
    .bind(key,classroom.id,kind,item.id,item.studentId??null,sourceRole,JSON.stringify(item),Number.isFinite(timestamp)?timestamp:now,now,classroom.id,token,...(erasable?[key]:[])));
  }
 }
 // A relation judgement returns only together with the conversation it was made about.
 const chatTimes=new Map<string,number>(restored.checkins.map((c:JsonObject)=>[c.id,Date.parse(c.createdAt||c.date)]));
 for(const item of restored.relations||[]){
  const made=chatTimes.get(item.checkinId);
  if(made===undefined||!Number.isFinite(made)||made<cutoff)continue;
  statements.push(dbOf(env).prepare("INSERT INTO classEntities (key,classroomId,kind,entityId,subjectSeat,source,payloadJson,createdAt,updatedAt) SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM classrooms WHERE id=? AND lastMutationId=?) AND NOT EXISTS (SELECT 1 FROM deletedCheckins WHERE key=?)")
   .bind(`${classroom.id}:relations:${item.id}`,classroom.id,"relations",item.id,item.studentId,"teacher",JSON.stringify(item),now,now,classroom.id,token,`${classroom.id}:checkins:${item.checkinId}`));
 }
 const results=await dbOf(env).batch(statements);if(results[0]?.meta?.changes!==1)throw new StoreError(409,"기록이 바뀌어 복원하지 않았어요. 최신 기록을 확인해 주세요.");
 return {...await getState(env,actor),restored:true,backup:await backupAfterWrite(env,classroom.id)};
}
export async function manualBackup(env:StoreEnv,actor:Actor){const row=await ownedClass(env,actor);requireSnapshotMode(env);if(!row)throw new StoreError(404,"학급을 먼저 만들어 주세요.");return {backup:await createBackup(env,row.id,"manual"),...await backupList(env,actor)};}
/** Optional R2 scheduler hook. Provider recovery does not create application snapshots or jobs. */
export async function runDailyBackups(env:StoreEnv){if(providerRecovery(env)){dbOf(env);return {ok:0,failed:0,...providerStatus()};}const rows=(await dbOf(env).prepare("SELECT id FROM classrooms").all<{id:string}>()).results||[];let ok=0,failed=0;for(const row of rows){const result=await backupAfterWrite(env,row.id);if(result.ok)ok++;else failed++;}return {ok,failed};}
