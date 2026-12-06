import assert from 'node:assert/strict';
import test from 'node:test';
import {fixture,store,backups,isStatus,checkin,event} from './store-fixture.mjs';

const count=async(env,sql,...values)=>(await env.DB.prepare(sql).bind(...values).first()).n;
const reflection=(id,text='친구와 함께 뛰어서 즐거웠다.')=>({clientId:id,eventId:'sports',text});
async function withEvent(students=3){
 const f=await fixture(students);
 await store.saveTeacherState(f.env,f.teacher,{revision:1,data:{records:{events:[event()]}}});
 return f;
}

test('a teacher erases only the selected reflection and a retried student save cannot bring it back',async()=>{
 const f=await withEvent();try{
  const kept=await store.saveStudentReflection(f.env,f.actors[0],reflection('keep'));
  const gone=await store.saveStudentReflection(f.env,f.actors[0],reflection('gone','지우고 싶은 이야기'));
  await store.saveStudentReflection(f.env,f.actors[1],reflection('gone','다른 학생의 이야기'));
  await assert.rejects(()=>store.deleteStudentReflections(f.env,f.actors[0],{studentId:1,ids:[gone.entry.id]}),isStatus(403));
  await assert.rejects(()=>store.deleteStudentReflections(f.env,f.otherTeacher,{studentId:1,ids:[gone.entry.id]}),isStatus(404));
  await assert.rejects(()=>store.deleteStudentReflections(f.env,f.teacher,{studentId:1,ids:[]}),isStatus(400));
  assert.equal((await store.deleteStudentReflections(f.env,f.teacher,{studentId:1,ids:[gone.entry.id]})).deleted,1);
  let state=await store.getState(f.env,f.teacher);
  assert.deepEqual(state.data.records.reflections.map(x=>x.id).sort(),[kept.entry.id,'s-2-gone'].sort());
  const retried=await store.saveStudentReflection(f.env,f.actors[0],reflection('gone','지우고 싶은 이야기'));
  assert.equal(retried.saved,false);assert.equal(retried.deleted,true);
  assert.equal((await store.deleteStudentReflections(f.env,f.teacher,{studentId:1,ids:[gone.entry.id]})).deleted,0);
  state=await store.getState(f.env,f.teacher);assert.equal(state.data.records.reflections.length,2);
  // With no reflection left for the event, the teacher can remove the event itself.
  await store.deleteStudentReflections(f.env,f.teacher,{studentId:1,ids:[kept.entry.id]});
  await store.deleteStudentReflections(f.env,f.teacher,{studentId:2,ids:['s-2-gone']});
  state=await store.getState(f.env,f.teacher);
  await store.saveTeacherState(f.env,f.teacher,{revision:state.revision,data:{records:{events:[]}}});
  assert.equal((await store.getState(f.env,f.teacher)).data.records.events.length,0);
 }finally{await f.dispose();}
});

test('erasing a student removes every record about that student and leaves classmates intact',async()=>{
 const f=await withEvent();try{
  await store.saveStudentCheckin(f.env,f.actors[0],checkin('first',{messages:[{role:'user',text:'죽고 싶어'}]}));
  await store.saveStudentCheckin(f.env,f.actors[1],checkin('first'));
  await store.saveStudentReflection(f.env,f.actors[0],reflection('mine'));
  await store.saveStudentReflection(f.env,f.actors[1],reflection('mine'));
  let state=await store.getState(f.env,f.teacher);
  const observation=seat=>({id:`observation-${seat}`,studentId:seat,date:'2026-05-01',text:'친구 의견을 듣고 모둠 역할을 나누었다.',source:'teacher',confirmed:true});
  await store.saveTeacherState(f.env,f.teacher,{revision:state.revision,data:{reviewed:[1,2],notes:[{id:'note-1',studentId:1,text:'쉬는 시간에 혼자 있었다.',date:'2026-05-01',followup:false},{id:'note-2',studentId:2,text:'발표를 자원했다.',date:'2026-05-01',followup:false}],records:{observations:[observation(1),observation(2)]}}});
  await f.env.DB.prepare("INSERT INTO sessions (idHash,role,studentId,classroomId,studentCodeVersion,expiresAt,csrfToken,createdAt) VALUES ('student-one-session','student',?,?,1,?,'csrf',?)").bind(f.actors[0].studentId,f.created.classroom.id,Date.now()+60_000,Date.now()).run();
  await backups.createBackup(f.env,f.created.classroom.id,'manual');
  assert.equal((await f.env.BUCKET.list({prefix:`backups/${f.created.classroom.id}/`})).objects.length,1);

  const target={studentId:f.actors[0].studentId,confirmName:'가상 학생 1'};
  await assert.rejects(()=>store.deleteStudent(f.env,f.actors[1],target),isStatus(403));
  await assert.rejects(()=>store.deleteStudent(f.env,f.otherTeacher,target),isStatus(404));
  await assert.rejects(()=>store.deleteStudent(f.env,f.teacher,{...target,confirmName:'가상 학생 2'}),isStatus(400));
  await assert.rejects(()=>store.deleteStudent(f.env,f.teacher,{studentId:target.studentId}),isStatus(400));
  assert.equal((await store.getState(f.env,f.teacher)).data.students.length,3);

  const result=await store.deleteStudent(f.env,f.teacher,target);
  assert.equal(result.deleted,true);assert.equal(result.student.seat,1);assert.equal(result.records,4);
  state=await store.getState(f.env,f.teacher);
  assert.deepEqual(state.classroom.roster.map(x=>x.seat),[2,3]);assert.deepEqual(state.data.students.map(x=>x.id),[2,3]);
  assert.deepEqual(state.data.checkins.map(x=>x.studentId),[2]);assert.deepEqual(state.data.records.reflections.map(x=>x.studentId),[2]);
  assert.deepEqual(state.data.notes.map(x=>x.id),['note-2']);assert.deepEqual(state.data.records.observations.map(x=>x.id),['observation-2']);
  assert.deepEqual(state.data.reviewed,[2]);assert.deepEqual(state.data.notifications,[]);assert.equal(state.data.records.events.length,1);
  assert.equal(await count(f.env,'SELECT COUNT(*) n FROM classEntities WHERE classroomId=? AND subjectSeat=1',f.created.classroom.id),0);
  assert.equal(await count(f.env,"SELECT COUNT(*) n FROM sessions WHERE idHash='student-one-session'"),0);
  assert.equal(await count(f.env,'SELECT COUNT(*) n FROM backupMetadata WHERE classroomId=?',f.created.classroom.id),0);
  assert.equal((await f.env.BUCKET.list({prefix:`backups/${f.created.classroom.id}/`})).objects.length,0);
  assert.ok(!JSON.stringify(state).includes('가상 학생 1'));

  // The erased student is locked out, classmates keep working, and the teacher can still save.
  await assert.rejects(()=>store.saveStudentCheckin(f.env,f.actors[0],checkin('after')),isStatus(401));
  assert.equal((await store.saveStudentCheckin(f.env,f.actors[1],checkin('after'))).saved,true);
  state=await store.getState(f.env,f.teacher);
  assert.equal((await store.saveTeacherState(f.env,f.teacher,{revision:state.revision,data:{teacher:'담임',reviewed:state.data.reviewed}})).saved,true);
  await assert.rejects(()=>store.deleteStudent(f.env,f.teacher,target),isStatus(404));
 }finally{await f.dispose();}
});

test('the last remaining student can only be erased with the whole class',async()=>{
 const f=await fixture(1);try{
  await assert.rejects(()=>store.deleteStudent(f.env,f.teacher,{studentId:f.actors[0].studentId,confirmName:'가상 학생 1'}),isStatus(400));
  assert.equal((await store.getState(f.env,f.teacher)).data.students.length,1);
 }finally{await f.dispose();}
});

test('erasing a class removes its roster, records and snapshot files without touching another class',async()=>{
 const f=await withEvent(2);try{
  const other=await store.createClassroom(f.env,f.otherTeacher,{className:'가상 B반',academicYear:2026,students:[{seat:1,name:'B반 가상 1번'}]});
  const otherStudent={role:'student',studentId:other.accessCodes[0].id,classroomId:other.classroom.id,studentCodeVersion:1};
  await store.saveStudentCheckin(f.env,otherStudent,checkin('first'));
  const first=await store.saveStudentCheckin(f.env,f.actors[0],checkin('first'));
  await store.saveStudentReflection(f.env,f.actors[1],reflection('mine'));
  await store.deleteStudentCheckins(f.env,f.teacher,{studentId:1,ids:[first.entry.id]});
  await backups.createBackup(f.env,f.created.classroom.id,'manual');await backups.createBackup(f.env,other.classroom.id,'manual');
  await f.env.BUCKET.put(`voice-settings/${f.created.classroom.id}.json`,'{}');
  const id=f.created.classroom.id;

  await assert.rejects(()=>store.deleteClassroom(f.env,f.actors[0],{confirmName:'테스트 1반'}),isStatus(403));
  await assert.rejects(()=>store.deleteClassroom(f.env,f.teacher,{confirmName:'가상 B반'}),isStatus(400));
  await assert.rejects(()=>store.deleteClassroom(f.env,f.teacher,{}),isStatus(400));
  assert.equal((await store.getState(f.env,f.teacher)).needsSetup,false);

  const result=await store.deleteClassroom(f.env,f.teacher,{confirmName:' 테스트 1반 '});
  assert.equal(result.deleted,true);assert.equal(result.students,2);
  for(const table of ['classEntities','students','backupMetadata','sessions'])assert.equal(await count(f.env,`SELECT COUNT(*) n FROM ${table} WHERE classroomId=?`,id),0,table);
  assert.equal(await count(f.env,'SELECT COUNT(*) n FROM classrooms WHERE id=?',id),0);
  assert.equal(await count(f.env,'SELECT COUNT(*) n FROM deletedCheckins WHERE substr(key,1,?)=?',id.length,id),0);
  assert.equal((await f.env.BUCKET.list({prefix:`backups/${id}/`})).objects.length,0);
  assert.equal(await f.env.BUCKET.get(`voice-settings/${id}.json`),null);
  assert.equal((await store.getState(f.env,f.teacher)).needsSetup,true);
  await assert.rejects(()=>store.saveStudentCheckin(f.env,f.actors[1],checkin('late')),isStatus(401));
  await assert.rejects(()=>store.deleteClassroom(f.env,f.teacher,{confirmName:'테스트 1반'}),isStatus(404));

  // The other class is untouched and the teacher account can open a new class for the next year.
  const kept=await store.getState(f.env,f.otherTeacher);
  assert.equal(kept.data.checkins.length,1);assert.equal(kept.data.students.length,1);
  assert.equal((await f.env.BUCKET.list({prefix:`backups/${other.classroom.id}/`})).objects.length,1);
  assert.equal(await count(f.env,'SELECT COUNT(*) n FROM teachers WHERE id=?',f.teacher.teacherId),1);
  const next=await store.createClassroom(f.env,f.teacher,{className:'새 학년 반',academicYear:2027,students:[{seat:1,name:'새 가상 학생'}]});
  assert.equal(next.data.checkins.length,0);assert.equal(next.accessCodes.length,1);
 }finally{await f.dispose();}
});

test('withdrawal erases the teacher account with its class and leaves other teachers alone',async()=>{
 const f=await fixture(2);try{
  await store.saveStudentCheckin(f.env,f.actors[0],checkin('first'));
  await f.env.DB.prepare("INSERT INTO sessions (idHash,role,teacherId,expiresAt,csrfToken,createdAt) VALUES ('teacher-a-session','teacher',?,?,'csrf',?)").bind(f.teacher.teacherId,Date.now()+60_000,Date.now()).run();
  await f.env.DB.prepare("INSERT INTO loginAttempts (key,count,windowStart,blockedUntil) VALUES (?,3,0,0),(?,5,0,0)").bind(`ai:teacher:${f.teacher.teacherId}:0`,`ai:teacher:${f.otherTeacher.teacherId}:0`).run();
  await assert.rejects(()=>store.deleteTeacherAccount(f.env,f.actors[0],{confirmEmail:'teacher-a@example.test'}),isStatus(403));
  await assert.rejects(()=>store.deleteTeacherAccount(f.env,f.teacher,{confirmEmail:'teacher-b@example.test'}),isStatus(400));
  await assert.rejects(()=>store.deleteTeacherAccount(f.env,f.teacher,{}),isStatus(400));
  assert.equal((await store.getState(f.env,f.teacher)).data.checkins.length,1);

  assert.deepEqual(await store.deleteTeacherAccount(f.env,f.teacher,{confirmEmail:' Teacher-A@example.test '}),{deleted:true});
  assert.equal(await count(f.env,'SELECT COUNT(*) n FROM teachers WHERE id=?',f.teacher.teacherId),0);
  assert.equal(await count(f.env,'SELECT COUNT(*) n FROM classrooms WHERE teacherId=?',f.teacher.teacherId),0);
  assert.equal(await count(f.env,'SELECT COUNT(*) n FROM sessions WHERE teacherId=?',f.teacher.teacherId),0);
  assert.equal(await count(f.env,'SELECT COUNT(*) n FROM classEntities'),0);assert.equal(await count(f.env,'SELECT COUNT(*) n FROM students'),0);
  assert.equal(await count(f.env,'SELECT COUNT(*) n FROM loginAttempts'),1);
  assert.equal(await count(f.env,'SELECT COUNT(*) n FROM teachers WHERE id=?',f.otherTeacher.teacherId),1);
  // A teacher who never opened a class can withdraw as well.
  assert.deepEqual(await store.deleteTeacherAccount(f.env,f.otherTeacher,{confirmEmail:'teacher-b@example.test'}),{deleted:true});
  assert.equal(await count(f.env,'SELECT COUNT(*) n FROM teachers'),0);
 }finally{await f.dispose();}
});
