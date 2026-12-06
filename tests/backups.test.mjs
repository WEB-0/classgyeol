import assert from 'node:assert/strict';
import test from 'node:test';
import {fixture,store,backups,isStatus,checkin,event} from './store-fixture.mjs';

test('R2 immutable snapshots have verified hashes, scoped downloads, and no credentials',async()=>{
 const f=await fixture();try{
  await store.saveStudentCheckin(f.env,f.actors[0],checkin('backup-first'));const first=await backups.createBackup(f.env,f.created.classroom.id);
  await store.saveStudentCheckin(f.env,f.actors[1],checkin('backup-second'));const second=await backups.createBackup(f.env,f.created.classroom.id);
  assert.notEqual(first.id,second.id);assert.equal(first.revision,2);assert.equal(second.revision,3);
  const response=await backups.downloadBackup(f.env,f.teacher,first.id),text=await response.text(),snapshot=JSON.parse(text);assert.equal(snapshot.data.checkins.length,1);assert.equal(await store.sha256(text),first.sha256);assert.ok(!text.includes('codeHash'));assert.ok(!text.includes('csrfToken'));assert.ok(!text.includes(f.created.accessCodes[0].accessCode));
  await assert.rejects(()=>backups.downloadBackup(f.env,f.otherTeacher,first.id),isStatus(404));
  await assert.rejects(()=>backups.downloadBackup(f.env,f.actors[0],first.id),isStatus(403));
  const listed=await backups.backupList(f.env,f.teacher);assert.equal(listed.status.lastBackupRevision,3);assert.equal(listed.status.mode,'on-save');assert.equal(listed.backups.length,2);
 }finally{await f.dispose();}
});
test('failed automatic R2 write preserves committed D1 records and persists actionable backup status',async()=>{
 const f=await fixture();try{
  const result=await store.saveStudentCheckin(f.env,f.actors[0],checkin('durable-before-backup'));
  const broken={...f.env,BUCKET:{put:async()=>{throw new Error('simulated outage');}}};const backup=await backups.backupAfterWrite(broken,f.created.classroom.id);
  assert.equal(result.saved,true);assert.equal(backup.ok,false);const state=await store.getState(f.env,f.teacher);assert.equal(state.data.checkins.length,1);assert.equal(state.revision,2);assert.ok((await backups.backupList(f.env,f.teacher)).status.error);
  await backups.backupAfterWrite(f.env,f.created.classroom.id);assert.equal((await backups.backupList(f.env,f.teacher)).status.error,null);
 }finally{await f.dispose();}
});
test('restore requires revision and successful pre-restore snapshot, then restores all record kinds',async()=>{
 const f=await fixture();try{
  await store.saveTeacherState(f.env,f.teacher,{revision:1,data:{records:{events:[event()]}}});await store.saveStudentCheckin(f.env,f.actors[0],checkin('old'));await store.saveStudentReflection(f.env,f.actors[0],{clientId:'old-reflection',eventId:'sports',text:'같이 달려서 기뻤다.'});
  const old=await backups.createBackup(f.env,f.created.classroom.id);
  await store.saveStudentCheckin(f.env,f.actors[1],checkin('new'));let current=await store.getState(f.env,f.teacher);
  await assert.rejects(()=>backups.restoreBackup(f.env,f.teacher,{confirm:true,backupId:old.id,revision:current.revision-1}),isStatus(409));
  const broken={...f.env,BUCKET:{get:f.env.BUCKET.get.bind(f.env.BUCKET),put:async()=>{throw new Error('R2 unavailable');}}};await assert.rejects(()=>backups.restoreBackup(broken,f.teacher,{confirm:true,backupId:old.id,revision:current.revision}));assert.equal((await store.getState(f.env,f.teacher)).data.checkins.length,2);
  const restored=await backups.restoreBackup(f.env,f.teacher,{confirm:true,backupId:old.id,revision:current.revision});assert.equal(restored.restored,true);assert.equal(restored.data.checkins.length,1);assert.equal(restored.data.records.reflections.length,1);assert.equal(restored.data.records.events.length,1);assert.equal(restored.revision,current.revision+1);assert.equal(restored.backup.ok,true);
  const list=await backups.backupList(f.env,f.teacher);assert.ok(list.backups.some(x=>x.reason==='before-restore'));
 }finally{await f.dispose();}
});
test('tampered R2 bytes and changed roster never restore',async()=>{
 const f=await fixture();try{
  const backup=await backups.createBackup(f.env,f.created.classroom.id),meta=await f.env.DB.prepare('SELECT objectKey FROM backupMetadata WHERE id=?').bind(backup.id).first(),original=await (await f.env.BUCKET.get(meta.objectKey)).arrayBuffer();
  await f.env.BUCKET.put(meta.objectKey,'tampered');await assert.rejects(()=>backups.restoreBackup(f.env,f.teacher,{confirm:true,backupId:backup.id,revision:1}),isStatus(422));
  await f.env.BUCKET.put(meta.objectKey,original);await f.env.DB.prepare('UPDATE students SET name=? WHERE id=?').bind('명단 변경',f.actors[0].studentId).run();await assert.rejects(()=>backups.restoreBackup(f.env,f.teacher,{confirm:true,backupId:backup.id,revision:1}),isStatus(422));assert.equal((await store.getState(f.env,f.teacher)).revision,1);
 }finally{await f.dispose();}
});
test('an older slow backup never replaces the status or bytes of a newer revision',async()=>{
 const f=await fixture();try{
  let release,entered;const started=new Promise(resolve=>{entered=resolve;}),pause=new Promise(resolve=>{release=resolve;});
  const slow={...f.env,BUCKET:{put:async(...args)=>{entered();await pause;return f.env.BUCKET.put(...args);},delete:f.env.BUCKET.delete.bind(f.env.BUCKET)}};
  const old=backups.createBackup(slow,f.created.classroom.id);await started;
  await store.saveStudentCheckin(f.env,f.actors[0],checkin('newer-revision'));const newer=await backups.createBackup(f.env,f.created.classroom.id);release();const older=await old;
  assert.equal(older.revision,1);assert.equal(newer.revision,2);assert.equal((await backups.backupList(f.env,f.teacher)).status.lastBackupRevision,2);
  assert.equal((await (await backups.downloadBackup(f.env,f.teacher,newer.id)).json()).data.checkins.length,1);assert.equal((await (await backups.downloadBackup(f.env,f.teacher,older.id)).json()).data.checkins.length,0);
 }finally{await f.dispose();}
});
test('explicit free D1 mode preserves records without R2 and reports provider recovery rather than new snapshots',async()=>{
 const f=await fixture();try{
  const free={DB:f.env.DB,BACKUP_MODE:'d1-time-travel'};
  await store.saveStudentCheckin(free,f.actors[0],checkin('free-record'));
  const result=await backups.backupAfterWrite(free,f.created.classroom.id);assert.equal(result.ok,true);assert.equal(result.mode,'provider-time-travel');assert.equal(result.providerManaged,true);assert.equal(result.snapshotCreated,false);assert.equal(result.lastBackupAt,null);assert.equal(result.retentionDays,7);assert.equal(result.recoveryScope,'database');
  const listed=await backups.backupList(free,f.teacher);assert.deepEqual(listed.backups,[]);assert.equal(listed.status.ready,true);assert.equal(listed.status.currentRevision,2);assert.equal(listed.status.manualSnapshots,false);assert.equal(listed.status.teacherRestore,false);assert.match(listed.status.message,/7일/);assert.match(listed.status.message,/전체 데이터베이스/);assert.match(listed.status.message,/관리자/);
  const state=await store.getState(free,f.teacher);assert.equal(state.data.checkins.length,1);assert.equal(state.revision,2);
  const row=await free.DB.prepare('SELECT lastBackupAt,lastBackupRevision,backupError FROM classrooms WHERE id=?').bind(f.created.classroom.id).first();assert.deepEqual(row,{lastBackupAt:null,lastBackupRevision:null,backupError:null});assert.equal((await free.DB.prepare('SELECT COUNT(*) AS count FROM backupMetadata').first()).count,0);
  const scheduled=await backups.runDailyBackups(free);assert.equal(scheduled.ok,0);assert.equal(scheduled.snapshotCreated,false);assert.equal(scheduled.providerManaged,true);
  await assert.rejects(()=>backups.backupList(free,f.actors[0]),isStatus(403));
 }finally{await f.dispose();}
});
test('free mode refuses app snapshots and restore actions while preserving earlier R2 backups unchanged',async()=>{
 const f=await fixture();try{
  const original=await backups.createBackup(f.env,f.created.classroom.id),metadata=await f.env.DB.prepare('SELECT * FROM backupMetadata WHERE id=?').bind(original.id).first(),originalBytes=await (await f.env.BUCKET.get(metadata.objectKey)).arrayBuffer();
  const unavailableBucket=new Proxy({},{get(){throw new Error('free mode must not access R2');}}),free={DB:f.env.DB,BUCKET:unavailableBucket,BACKUP_MODE:'d1-time-travel'};
  await store.saveStudentCheckin(free,f.actors[0],checkin('new-free-record'));
  const before=await store.getState(free,f.teacher);assert.equal((await backups.backupAfterWrite(free,f.created.classroom.id)).snapshotCreated,false);
  await assert.rejects(()=>backups.createBackup(free,f.created.classroom.id),isStatus(503));await assert.rejects(()=>backups.manualBackup(free,f.teacher),isStatus(503));await assert.rejects(()=>backups.downloadBackup(free,f.teacher,original.id),isStatus(503));await assert.rejects(()=>backups.restoreBackup(free,f.teacher,{backupId:original.id,confirm:true,revision:before.revision}),isStatus(503));
  assert.deepEqual(await store.getState(free,f.teacher),before);assert.deepEqual((await backups.backupList(free,f.teacher)).backups,[]);assert.deepEqual(await f.env.DB.prepare('SELECT * FROM backupMetadata WHERE id=?').bind(original.id).first(),metadata);assert.equal(await store.sha256(await (await f.env.BUCKET.get(metadata.objectKey)).arrayBuffer()),await store.sha256(originalBytes));
  const legacy=await backups.backupList(f.env,f.teacher);assert.equal(legacy.status.mode,'on-save');assert.equal(legacy.backups[0].id,original.id);assert.equal((await (await backups.downloadBackup(f.env,f.teacher,original.id)).json()).data.checkins.length,0);
 }finally{await f.dispose();}
});
test('missing R2 without explicit free mode still reports unavailable backups',async()=>{
 const f=await fixture();try{const noBucket={DB:f.env.DB};const result=await backups.backupAfterWrite(noBucket,f.created.classroom.id);assert.equal(result.ok,false);const listed=await backups.backupList(noBucket,f.teacher);assert.equal(listed.status.ready,false);assert.equal(listed.status.mode,'on-save');assert.ok(listed.status.error);assert.notEqual(listed.status.retentionDays,7);}finally{await f.dispose();}
});

test('restoring an older application snapshot cannot reinsert a deleted conversation',async()=>{
 const f=await fixture();
 try{
  const entry=await store.saveStudentCheckin(f.env,f.actors[0],checkin('remove'));
  const snapshot=await backups.createBackup(f.env,f.created.classroom.id,'manual');
  await store.deleteStudentCheckins(f.env,f.teacher,{studentId:1,ids:[entry.entry.id]});
  const current=await store.getState(f.env,f.teacher);
  const restored=await backups.restoreBackup(f.env,f.teacher,{confirm:true,backupId:snapshot.id,revision:current.revision});
  assert.equal(restored.data.checkins.length,0);
 }finally{await f.dispose();}
});
