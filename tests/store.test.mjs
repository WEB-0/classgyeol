import assert from 'node:assert/strict';
import test from 'node:test';
import {fixture,store,isStatus,checkin,event} from './store-fixture.mjs';

test('Korean dates respect midnight and academic periods include leap-year February',()=>{
 assert.equal(store.kstDay('2026-11-21T14:59:59Z'),'2026-11-21');assert.equal(store.kstDay('2026-11-21T15:00:00Z'),'2026-11-22');assert.deepEqual(store.academicRange(2027,'year'),['2027-03-01','2028-02-29']);assert.equal(store.recentSchoolDates().at(-1),store.todayKST());
});

test('D1 accepts 30 simultaneous student saves without losing or duplicating a record',async()=>{
 const f=await fixture(30);try{
  const saved=await Promise.all(f.actors.map((actor,i)=>store.saveStudentCheckin(f.env,actor,checkin(`concurrent-${i}`))));
  assert.equal(saved.length,30);assert.ok(saved.every(x=>x.saved&&!x.duplicate));
  const state=await store.getState(f.env,f.teacher);assert.equal(state.revision,31);assert.equal(state.data.checkins.length,30);assert.equal(new Set(state.data.checkins.map(x=>x.studentId)).size,30);
  const duplicates=await Promise.all(Array.from({length:5},()=>store.saveStudentCheckin(f.env,f.actors[0],checkin('same-id'))));
  assert.equal(duplicates.filter(x=>!x.duplicate).length,1);assert.equal((await store.getState(f.env,f.teacher)).data.checkins.length,31);
 }finally{await f.dispose();}
});
test('teacher partial edits preserve student-origin arrays; stale revision never overwrites concurrent saves',async()=>{
 const f=await fixture();try{
  await store.saveStudentCheckin(f.env,f.actors[0],checkin('first'));
  let state=await store.getState(f.env,f.teacher);await store.saveTeacherState(f.env,f.teacher,{revision:state.revision,data:{records:{events:[event()]}}});
  await store.saveStudentReflection(f.env,f.actors[0],{clientId:'reflection-a',eventId:'sports',text:'친구와 함께 뛰어서 즐거웠다.'});
  state=await store.getState(f.env,f.teacher);const stale=state.revision;
  await store.saveStudentCheckin(f.env,f.actors[1],checkin('second'));
  await assert.rejects(()=>store.saveTeacherState(f.env,f.teacher,{revision:stale,data:{notes:[]}}),isStatus(409));
  state=await store.getState(f.env,f.teacher);await store.saveTeacherState(f.env,f.teacher,{revision:state.revision,data:{teacher:'새 이름',students:[],checkins:[],records:{reflections:[],monthlyTarget:1}}});
  state=await store.getState(f.env,f.teacher);assert.equal(state.data.checkins.length,2);assert.equal(state.data.records.reflections.length,1);assert.equal(state.data.students.length,3);assert.equal(state.data.records.monthlyTarget,1);
  await assert.rejects(()=>store.saveTeacherState(f.env,f.teacher,{revision:state.revision,data:{records:{events:[]}}}),isStatus(400));
 }finally{await f.dispose();}
});
test('student state exposes only own roster and records; forged identities and dates have no effect',async()=>{
 const f=await fixture();try{
  await store.saveStudentCheckin(f.env,f.actors[0],checkin('private',{studentId:2,date:'2099-01-01',flagged:false,messages:[{role:'user',text:'죽고 싶어'}]}));
  await store.saveStudentCheckin(f.env,f.actors[1],checkin('other-private'));
  let state=await store.getState(f.env,f.teacher);await store.saveTeacherState(f.env,f.teacher,{revision:state.revision,data:{notes:[{id:'note-private',studentId:1,text:'교사 비공개 관찰',date:'2026-05-01',followup:false}],records:{events:[event()],observations:[{id:'observation-private',studentId:1,date:'2026-05-01',text:'교사 근거',source:'teacher',confirmed:true}]}}});
  const own=await store.getState(f.env,f.actors[0]);assert.equal(own.classroom.roster,undefined);assert.equal(own.data.teacher,'');assert.deepEqual(own.data.students.map(x=>x.id),[1]);assert.equal(own.data.checkins.length,1);assert.equal(own.data.checkins[0].studentId,1);assert.equal(own.data.checkins[0].flagged,true);assert.notEqual(own.data.checkins[0].date,'2099-01-01');
  assert.deepEqual(own.data.notes,[]);assert.deepEqual(own.data.records.observations,[]);assert.deepEqual(own.data.records.behaviorDrafts,[]);assert.deepEqual(own.data.notifications,[]);assert.ok(!JSON.stringify(own).includes('other-private'));assert.equal(own.data.historyDates.length,10);assert.equal(own.data.students[0].history.at(-1),4);
  await assert.rejects(()=>store.saveTeacherState(f.env,f.actors[0],{revision:99,data:{}}),isStatus(403));
  await assert.rejects(()=>store.saveStudentCheckin(f.env,f.teacher,checkin('teacher-forged')),isStatus(403));
 }finally{await f.dispose();}
});
test('future events, excessive turns, unknown topics and revoked student sessions are rejected',async()=>{
 const f=await fixture();try{
  await store.saveTeacherState(f.env,f.teacher,{revision:1,data:{records:{events:[event(),{...event('future'),date:'2099-01-01'}]}}});
  await assert.rejects(()=>store.saveStudentReflection(f.env,f.actors[0],{clientId:'future',eventId:'future',text:'미리 쓴 내용'}),isStatus(400));
  await assert.rejects(()=>store.saveStudentCheckin(f.env,f.actors[0],checkin('bad-topic',{topic:'unknown'})),isStatus(400));
  await assert.rejects(()=>store.saveStudentCheckin(f.env,f.actors[0],checkin('too-many',{messages:Array.from({length:11},()=>({role:'user',text:'이야기'}))})),isStatus(400));
  const rotated=await store.rotateStudentCode(f.env,f.teacher,{studentId:f.actors[0].studentId});assert.match(rotated.accessCode,/^[0-9A-HJKMNP-TV-Z]{12}$/);assert.notEqual(rotated.accessCode,f.created.accessCodes[0].accessCode);
  await assert.rejects(()=>store.saveStudentCheckin(f.env,f.actors[0],checkin('revoked')),isStatus(401));
  const row=await f.env.DB.prepare('SELECT codeHash FROM students WHERE id=?').bind(f.actors[0].studentId).first();assert.equal(row.codeHash,await store.sha256(rotated.accessCode));assert.notEqual(row.codeHash,rotated.accessCode);
 }finally{await f.dispose();}
});
test('bounded JSON reader rejects oversized streamed requests before retaining whole body',async()=>{
 const request=new Request('https://example.test',{method:'POST',headers:{'Content-Type':'application/json'},body:new ReadableStream({start(c){c.enqueue(new TextEncoder().encode('{"text":"'));c.enqueue(new Uint8Array(2048));c.close();}}),duplex:'half'});
 await assert.rejects(()=>store.readBody(request,100),isStatus(413));
});
test('behavior review requires current teacher evidence in the selected academic period without sensitive content',async()=>{
 const f=await fixture();try{
  const observation={id:'evidence',studentId:1,date:'2026-05-01',text:'친구 의견을 듣고 모둠 역할을 나누었다.',source:'teacher',confirmed:true,eventId:'sports'};
  const draft={id:'draft',studentId:1,year:2026,term:'first',text:'친구 의견을 경청하고 역할을 나누며 협력함.',evidenceIds:['evidence'],evidenceFingerprint:store.evidenceFingerprint([observation],[event()]),reviewedText:'친구 의견을 경청하고 역할을 나누며 협력함.',reviewedAt:'2026-05-02T00:00:00Z'};
  await store.saveTeacherState(f.env,f.teacher,{revision:1,data:{records:{events:[event()],observations:[observation],behaviorDrafts:[draft]}}});
  let state=await store.getState(f.env,f.teacher);assert.equal(state.data.records.behaviorDrafts[0].term,'first');assert.ok(state.data.records.behaviorDrafts[0].reviewedAt);
  await store.saveTeacherState(f.env,f.teacher,{revision:state.revision,data:{records:{observations:[{...observation,text:'바뀐 근거'}]}}});state=await store.getState(f.env,f.teacher);assert.equal(state.data.records.behaviorDrafts[0].reviewedAt,'');
  const variants=[{...draft,year:2027},{...draft,term:'second'},{...draft,text:'우울증 진단을 받음',reviewedText:'우울증 진단을 받음'}];
  for(const variant of variants){state=await store.getState(f.env,f.teacher);await store.saveTeacherState(f.env,f.teacher,{revision:state.revision,data:{records:{observations:[observation],behaviorDrafts:[variant]}}});assert.equal((await store.getState(f.env,f.teacher)).data.records.behaviorDrafts[0].reviewedAt,'');}
  const sensitiveEvent={...event(),title:'심리 상담 내용'};state=await store.getState(f.env,f.teacher);await store.saveTeacherState(f.env,f.teacher,{revision:state.revision,data:{records:{events:[sensitiveEvent],behaviorDrafts:[{...draft,evidenceFingerprint:store.evidenceFingerprint([observation],[sensitiveEvent])}]}}});assert.equal((await store.getState(f.env,f.teacher)).data.records.behaviorDrafts[0].reviewedAt,'');
 }finally{await f.dispose();}
});
test('simultaneous code rotations return only the committed access card and revoke existing sessions',async()=>{
 const f=await fixture();try{
  const id=f.actors[0].studentId;await f.env.DB.prepare('INSERT INTO sessions (idHash,role,studentId,classroomId,studentCodeVersion,expiresAt,csrfToken,createdAt) VALUES (?,?,?,?,?,?,?,?)').bind('old-session','student',id,f.created.classroom.id,1,Date.now()+60000,'csrf',Date.now()).run();
  const attempts=await Promise.allSettled(Array.from({length:4},()=>store.rotateStudentCode(f.env,f.teacher,{studentId:id}))),success=attempts.filter(x=>x.status==='fulfilled');assert.equal(success.length,1);assert.ok(attempts.filter(x=>x.status==='rejected').every(x=>x.reason.status===409));
  const student=await f.env.DB.prepare('SELECT codeHash,codeVersion FROM students WHERE id=?').bind(id).first();assert.equal(student.codeHash,await store.sha256(success[0].value.accessCode));assert.equal(student.codeVersion,2);assert.equal(await f.env.DB.prepare('SELECT * FROM sessions WHERE idHash=?').bind('old-session').first(),null);
 }finally{await f.dispose();}
});

test('a teacher can delete only selected conversations in their own class and a retried save cannot recreate them',async()=>{
 const f=await fixture(2);
 try{
  const {env,teacher,otherTeacher,actors}=f;
  await store.createClassroom(env,otherTeacher,{className:'다른 반',academicYear:2026,students:[{seat:1,name:'가상 학생'}]});
  const first=await store.saveStudentCheckin(env,actors[0],checkin('first'));
  const keep=await store.saveStudentCheckin(env,actors[0],checkin('keep'));
  const other=await store.saveStudentCheckin(env,actors[1],checkin('other'));
  const args={studentId:1,ids:[first.entry.id,other.entry.id]};
  await assert.rejects(()=>store.deleteStudentCheckins(env,actors[0],args),isStatus(403));
  assert.equal((await store.deleteStudentCheckins(env,otherTeacher,args)).deleted,0);
  assert.equal((await store.deleteStudentCheckins(env,teacher,args)).deleted,1);
  assert.equal((await store.deleteStudentCheckins(env,teacher,args)).deleted,0);
  assert.equal((await store.saveStudentCheckin(env,actors[0],checkin('first'))).deleted,true);
  const state=await store.getState(env,teacher);
  assert.deepEqual(state.data.checkins.map(c=>c.id).sort(),[keep.entry.id,other.entry.id].sort());
  assert.equal((await store.getState(env,actors[0])).data.checkins.length,1);
 }finally{await f.dispose();}
});

test('expired conversations disappear on reads and the scheduled job deletes only eligible conversations',async()=>{
 const f=await fixture();
 try{
  const {env,actors,teacher}=f,cutoff=store.checkinCutoff();
  const first=await store.saveStudentCheckin(env,actors[0],checkin('expired'));
  const keep=await store.saveStudentCheckin(env,actors[0],checkin('boundary'));
  const state=await store.getState(env,teacher);
  await store.saveTeacherState(env,teacher,{revision:state.revision,data:{records:{events:[event()]}}});
  await env.DB.prepare('UPDATE classEntities SET createdAt=? WHERE entityId IN (?,?)').bind(cutoff-1,first.entry.id,'sports').run();
  await env.DB.prepare('UPDATE classEntities SET createdAt=? WHERE entityId=?').bind(cutoff,keep.entry.id).run();
  assert.deepEqual((await store.getState(env,teacher)).data.checkins.map(c=>c.id),[keep.entry.id]);
  assert.equal(await store.expireStudentCheckins(env),1);
  assert.equal(await store.expireStudentCheckins(env),0);
  assert.equal(await env.DB.prepare('SELECT key FROM classEntities WHERE entityId=?').bind(first.entry.id).first(),null);
  assert.equal((await store.getState(env,teacher)).data.records.events.length,1);
  assert.equal(store.checkinCutoff(Date.parse('2029-02-28T15:00:00Z')),Date.parse('2028-02-29T15:00:00Z'));
 }finally{await f.dispose();}
});

test('conversation notes persist separately from transcripts and enter behavior evidence only as teacher observations',async()=>{
 const f=await fixture();
 try{
  const note={id:'conversation-note',studentId:1,date:store.todayKST(),text:'준비물을 함께 썼다고 이야기함.',source:'conversation',fromConversation:true,confirmed:false};
  const save=(revision,item)=>store.saveTeacherState(f.env,f.teacher,{revision,data:{records:{observations:[item]}}});
  await save(1,note);
  const saved=await store.getState(f.env,f.teacher);
  assert.equal(saved.data.records.observations[0].source,'conversation');
  assert.equal(saved.data.records.observations[0].fromConversation,true);
  assert.equal((await store.getState(f.env,f.actors[0])).data.records.observations.length,0);
  await assert.rejects(()=>save(saved.revision,{...note,confirmed:true}),isStatus(400));
  await save(saved.revision,{...note,source:'teacher',confirmed:true,text:'친구와 준비물을 함께 사용함.'});
  const confirmed=(await store.getState(f.env,f.teacher)).data.records.observations[0];
  assert.equal(confirmed.source,'teacher');assert.equal(confirmed.confirmed,true);assert.equal(confirmed.fromConversation,true);
 }finally{await f.dispose();}
});
