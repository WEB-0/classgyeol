import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';
import { fixture, store, backups, checkin, event, isStatus } from './store-fixture.mjs';

const source=await readFile(new URL('../lib/auth.ts',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const auth=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));
const origin='https://tenant-test.example';
async function twoClasses(){
 const f=await fixture(2);f.env.TEACHER_EMAILS=[f.teacher.user.email,f.otherTeacher.user.email].join(',');
 const createdB=await store.createClassroom(f.env,f.otherTeacher,{className:'가상 B반',academicYear:2026,students:[{seat:1,name:'B반 가상 1번'},{seat:2,name:'B반 가상 2번'}]});
 const issuedA=await auth.issueSession(new Request(origin),{role:'teacher',teacherId:f.teacher.teacherId},f.env),issuedB=await auth.issueSession(new Request(origin),{role:'teacher',teacherId:f.otherTeacher.teacherId},f.env);
 const teacherA=await auth.requireTeacher(new Request(origin+'/api/state',{headers:{Cookie:issuedA.cookie.split(';')[0]}}),f.env),teacherB=await auth.requireTeacher(new Request(origin+'/api/state',{headers:{Cookie:issuedB.cookie.split(';')[0]}}),f.env);
 const studentA=(await auth.issueSession(new Request(origin),{role:'student',studentId:f.actors[0].studentId,classroomId:f.created.classroom.id,studentCodeVersion:1},f.env)).session;
 const studentB=(await auth.issueSession(new Request(origin),{role:'student',studentId:createdB.accessCodes[0].id,classroomId:createdB.classroom.id,studentCodeVersion:1},f.env)).session;
 return {...f,createdB,teacherA,teacherB,studentA,studentB};
}

test('teacher schema migrations preserve allowlisted defaults and store self-signup metadata',async()=>{
 const f=await fixture();try{
  const current=await f.env.DB.prepare('SELECT status,registrationType,registeredAt,consentVersion FROM teachers WHERE id=?').bind(f.teacher.teacherId).first();
  assert.deepEqual(current,{status:'active',registrationType:'allowlist',registeredAt:null,consentVersion:null});
  await f.env.DB.prepare('INSERT INTO teachers (id,email,name,createdAt,status,registrationType,registeredAt,consentVersion) VALUES (?,?,?,?,?,?,?,?)').bind('self-registered','new-teacher@example.test','가입 교사',Date.now(),'active','self_signup',Date.now(),'2026-11-22').run();
  const registered=await f.env.DB.prepare('SELECT registrationType,consentVersion FROM teachers WHERE id=?').bind('self-registered').first();assert.equal(registered.registrationType,'self_signup');assert.equal(registered.consentVersion,'2026-11-22');
 }finally{await f.dispose();}
});

test('two classes with the same seat numbers and client IDs keep student records isolated',async()=>{
 const f=await twoClasses();try{
  await Promise.all([store.saveStudentCheckin(f.env,f.studentA,checkin('shared-client',{studentId:f.studentB.studentId,classroomId:f.studentB.classroomId,teacherId:f.teacherB.teacherId,messages:[{role:'user',text:'A반의 가상 비공개 이야기'}]})),store.saveStudentCheckin(f.env,f.studentB,checkin('shared-client',{messages:[{role:'user',text:'B반의 가상 비공개 이야기'}]}))]);
  const a=await store.getState(f.env,f.teacherA),b=await store.getState(f.env,f.teacherB);assert.notEqual(a.classroom.id,b.classroom.id);assert.equal(a.data.checkins.length,1);assert.equal(b.data.checkins.length,1);assert.equal(a.data.checkins[0].studentId,1);assert.equal(b.data.checkins[0].studentId,1);assert.equal(a.data.checkins[0].id,b.data.checkins[0].id);assert.ok(JSON.stringify(a).includes('A반의 가상 비공개 이야기'));assert.ok(!JSON.stringify(a).includes('B반의 가상 비공개 이야기'));
  const own=await store.getState(f.env,f.studentA);assert.deepEqual(own.data.students.map(x=>x.id),[1]);assert.equal(own.data.students[0].name,f.created.accessCodes[0].name);assert.equal(own.classroom.roster,undefined);assert.equal(own.data.checkins.length,1);assert.ok(!JSON.stringify(own).includes('B반'));
  await assert.rejects(()=>store.getState(f.env,{...f.studentA,classroomId:f.studentB.classroomId}),isStatus(401));
 }finally{await f.dispose();}
});

test('event IDs and reflections are resolved within the authenticated student classroom',async()=>{
 const f=await twoClasses();try{
  await Promise.all([store.saveTeacherState(f.env,f.teacherA,{revision:1,data:{records:{events:[{...event('shared-event'),title:'A반 운동회'}]}}}),store.saveTeacherState(f.env,f.teacherB,{revision:1,data:{records:{events:[{...event('shared-event'),title:'B반 미래 행사',date:'2099-05-01'},{...event('only-b'),title:'B반만의 행사'}]}}})]);
  const saved=await store.saveStudentReflection(f.env,f.studentA,{clientId:'shared-reflection',eventId:'shared-event',text:'A반 행사 소감',studentId:f.studentB.studentId,classroomId:f.studentB.classroomId});assert.equal(saved.entry.studentId,1);
  await assert.rejects(()=>store.saveStudentReflection(f.env,f.studentB,{clientId:'shared-reflection',eventId:'shared-event',text:'미래 행사 소감'}),isStatus(400));
  await assert.rejects(()=>store.saveStudentReflection(f.env,f.studentA,{clientId:'foreign-only',eventId:'only-b',text:'다른 반 행사 선택'}),isStatus(404));
  const a=await store.getState(f.env,f.teacherA),b=await store.getState(f.env,f.teacherB);assert.equal(a.data.records.reflections.length,1);assert.equal(b.data.records.reflections.length,0);assert.equal(a.data.records.events[0].title,'A반 운동회');assert.ok(!JSON.stringify(a).includes('B반'));
 }finally{await f.dispose();}
});

test('foreign student code guesses and forged classroom writes cannot modify another teacher class',async()=>{
 const f=await twoClasses();try{
  const before=await store.getState(f.env,f.teacherB),studentBefore=await f.env.DB.prepare('SELECT codeHash,codeVersion FROM students WHERE id=?').bind(f.studentB.studentId).first();
  await assert.rejects(()=>store.rotateStudentCode(f.env,f.teacherA,{studentId:f.studentB.studentId,classroomId:f.studentB.classroomId}),isStatus(404));
  await assert.rejects(()=>store.rotateStudentCode(f.env,f.studentA,{studentId:f.studentB.studentId}),isStatus(403));
  await store.saveTeacherState(f.env,f.teacherA,{revision:1,classroomId:f.createdB.classroom.id,teacherId:f.teacherB.teacherId,data:{className:'A반에서 바꾼 제목',students:before.data.students,checkins:[{id:'forged',studentId:1}],records:{events:[{...event('same-event'),title:'A반 행사'}]}}});
  assert.deepEqual(await store.getState(f.env,f.teacherB),before);assert.deepEqual(await f.env.DB.prepare('SELECT codeHash,codeVersion FROM students WHERE id=?').bind(f.studentB.studentId).first(),studentBefore);
  const own=await store.getState(f.env,f.teacherA);assert.equal(own.data.className,'A반에서 바꾼 제목');assert.equal(own.data.checkins.length,0);assert.equal(own.data.students[0].name,f.created.accessCodes[0].name);
 }finally{await f.dispose();}
});

test('backup lists, downloads and restores remain scoped with two active teacher classrooms',async()=>{
 const f=await twoClasses();try{
  await Promise.all([store.saveStudentCheckin(f.env,f.studentA,checkin('backup-a',{messages:[{role:'user',text:'A반 백업 전용 이야기'}]})),store.saveStudentCheckin(f.env,f.studentB,checkin('backup-b',{messages:[{role:'user',text:'B반 백업 전용 이야기'}]}))]);
  const backupA=await backups.createBackup(f.env,f.created.classroom.id),backupB=await backups.createBackup(f.env,f.createdB.classroom.id);
  const listA=await backups.backupList(f.env,{...f.teacherA,classroomId:f.createdB.classroom.id}),listB=await backups.backupList(f.env,f.teacherB);assert.deepEqual(listA.backups.map(x=>x.id),[backupA.id]);assert.deepEqual(listB.backups.map(x=>x.id),[backupB.id]);
  await assert.rejects(()=>backups.downloadBackup(f.env,f.teacherA,backupB.id),isStatus(404));await assert.rejects(()=>backups.downloadBackup(f.env,f.teacherB,backupA.id),isStatus(404));await assert.rejects(()=>backups.backupList(f.env,f.studentA),isStatus(403));
  const beforeA=await store.getState(f.env,f.teacherA),beforeB=await store.getState(f.env,f.teacherB);
  await assert.rejects(()=>backups.restoreBackup(f.env,f.teacherA,{backupId:backupB.id,confirm:true,revision:beforeA.revision,classroomId:f.createdB.classroom.id}),isStatus(404));assert.deepEqual(await store.getState(f.env,f.teacherA),beforeA);assert.deepEqual(await store.getState(f.env,f.teacherB),beforeB);
  const downloaded=await (await backups.downloadBackup(f.env,f.teacherA,backupA.id)).text();assert.ok(downloaded.includes('A반 백업 전용 이야기'));assert.ok(!downloaded.includes('B반 백업 전용 이야기'));assert.ok(!downloaded.includes(f.createdB.accessCodes[0].accessCode));
 }finally{await f.dispose();}
});
