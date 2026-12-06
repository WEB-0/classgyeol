import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {fixture,store,backups,isStatus,checkin} from './store-fixture.mjs';

const context=vm.createContext({});
vm.runInContext(readFileSync(new URL('../public/classgyeol/relations.js',import.meta.url),'utf8'),context);
const R=context.ClassGyeolRelations;
const roster=[{id:1,name:'김하늘'},{id:2,name:'이도담'},{id:3,name:'박지우'},{id:4,name:'최민수'},{id:5,name:'이하늘'},{id:6,name:'남궁서연'},{id:7,name:'김솔'},{id:8,name:'정하나'}];
let serial=0;
const said=(seat,text,extra={})=>({id:`s-${seat}-${++serial}`,studentId:seat,date:'2026-12-04T03:00:00Z',messages:[{role:'assistant',text:'도담이랑 민수는 어땠어?'},{role:'user',text}],...extra});
const found=(seat,text,extra)=>JSON.parse(JSON.stringify(R.find([said(seat,text,extra)],roster)));
const brief=(seat,text)=>found(seat,text).map(x=>`${x.b}:${x.guess||'-'}`).join(' ');

test('a classmate is found by name in the student\'s own words, in the forms children actually write',()=>{
 assert.equal(brief(2,'오늘 지우랑 같이 축구했어. 재밌었어!'),'3:positive');
 assert.equal(brief(3,'도담이가 지우개 빌려줬어'),'2:positive');
 assert.equal(brief(3,'오늘도담이랑놀았어'),'2:positive');
 assert.equal(brief(4,'서연이한테 사과했어'),'6:positive');
 assert.equal(brief(4,'김솔이 도와줬어'),'7:positive');
 assert.equal(brief(1,'도담아 고마워'),'2:positive');
 assert.equal(brief(4,'지우는요, 달리기를 잘해요'),'3:-');
 // The friend AI's own sentences never count as something the student said.
 assert.equal(brief(3,'오늘은 그냥 그랬어'),'');
 const [one]=found(2,'민수가 나를 놀렸어. 그래서 속상했어.');
 assert.deepEqual({a:one.a,b:one.b,date:one.date,text:one.text,guess:one.guess,shared:one.shared,flagged:one.flagged},{a:2,b:4,date:'2026-12-04',text:'민수가 나를 놀렸어.',guess:'conflict',shared:1,flagged:false});
 assert.equal(one.id,one.checkinId+':4');
});

test('everyday words that only look like a name are left out',()=>{
 assert.equal(brief(2,'지우개를 잃어버렸어.'),'');
 assert.equal(brief(3,'하늘이 맑아서 기분이 좋았어'),'');
 assert.equal(brief(4,'하나도 재미없었어'),'');
 assert.equal(brief(4,'하나랑 줄넘기 했어'),'8:-');
 // A one-syllable given name is matched only together with the surname.
 assert.equal(brief(4,'솔이랑 놀았어'),'');
 // A student never becomes their own classmate.
 assert.equal(brief(2,'나는 도담이야'),'');
 assert.equal(brief(1,'나는 하늘이야'),'');
});

test('two students with the same given name are both offered until the surname settles it',()=>{
 const both=found(3,'하늘이가 내 그림을 칭찬해 줬어');
 assert.deepEqual(both.map(x=>[x.b,x.shared]),[[1,2],[5,2]]);
 assert.deepEqual(found(3,'김하늘이랑 발표 준비했어').map(x=>[x.b,x.shared]),[[1,1]]);
});

test('the suggested kind follows the sentence that names the classmate and ignores negated or harmless words',()=>{
 assert.equal(brief(2,'민수랑 안 싸웠어. 같이 놀려고 했어.'),'4:-');
 assert.equal(brief(4,'도담이랑 잘 어울려서 놀았어'),'2:positive');
 assert.equal(brief(4,'영화나 보러 가자고 지우한테 말했어'),'3:-');
 assert.equal(brief(4,'남궁서연이 화가 났어'),'6:conflict');
 assert.equal(brief(2,'지우랑 놀다가 싸웠는데 화해했어'),'3:conflict');
 // One conversation gives one story per classmate; a conflict sentence is kept over a plain one.
 const [story]=found(2,'지우랑 급식 먹었어. 근데 지우가 내 연필을 뺏었어.');
 assert.equal(story.guess,'conflict');assert.equal(story.text,'근데 지우가 내 연필을 뺏었어.');
 assert.equal(found(2,'민수가 때렸어',{flagged:true})[0].flagged,true);
});

test('conversations of a student who is not on the roster are skipped',()=>{
 assert.deepEqual(JSON.parse(JSON.stringify(R.find([said(9,'도담이랑 놀았어')],roster))),[]);
 assert.deepEqual(JSON.parse(JSON.stringify(R.find([said(2,'지우랑 놀았어')],[]))),[]);
});

const count=async(env,sql,...values)=>(await env.DB.prepare(sql).bind(...values).first()).n;
const talk=(id,text)=>checkin(id,{messages:[{role:'user',text}]});
const bare=list=>list.map(item=>{const rest={...item};delete rest.updatedAt;return rest;});

test('a teacher\'s relation judgement is stored for the class and never reaches a student',async()=>{
 const f=await fixture(3);try{
  const chat=await store.saveStudentCheckin(f.env,f.actors[0],talk('talk','가상 학생 2랑 같이 놀았어.'));
  let state=await store.getState(f.env,f.teacher);
  const judgement={checkinId:chat.entry.id,target:2,type:'positive'};
  const save=relations=>store.saveTeacherState(f.env,f.teacher,{revision:state.revision,data:{relations}});
  await assert.rejects(()=>save([{...judgement,type:'friend'}]),isStatus(400));
  await assert.rejects(()=>save([{...judgement,target:1}]),isStatus(400));
  await assert.rejects(()=>save([{...judgement,target:'2'}]),isStatus(400));
  await assert.rejects(()=>save('positive'),isStatus(400));
  await assert.rejects(()=>store.saveTeacherState(f.env,f.actors[0],{revision:state.revision,data:{relations:[judgement]}}),isStatus(403));
  await assert.rejects(()=>store.saveTeacherState(f.env,f.otherTeacher,{revision:state.revision,data:{relations:[judgement]}}),isStatus(404));
  // A judgement about a conversation or a seat that no longer exists is dropped instead of failing the save.
  await save([judgement,{checkinId:'s-1-missing',target:2,type:'conflict'},{checkinId:chat.entry.id,target:9,type:'conflict'}]);
  state=await store.getState(f.env,f.teacher);
  assert.deepEqual(bare(state.data.relations),[{id:`${chat.entry.id}:2`,checkinId:chat.entry.id,studentId:1,target:2,type:'positive'}]);
  for(const actor of f.actors)assert.deepEqual((await store.getState(f.env,actor)).data.relations,[]);
  // Other teacher edits leave it alone; the teacher can change or withdraw it.
  await store.saveTeacherState(f.env,f.teacher,{revision:state.revision,data:{reviewed:[1]}});
  state=await store.getState(f.env,f.teacher);assert.equal(state.data.relations.length,1);
  await save([{...judgement,type:'hidden'}]);
  state=await store.getState(f.env,f.teacher);assert.deepEqual(state.data.relations.map(x=>x.type),['hidden']);
  await save([]);
  state=await store.getState(f.env,f.teacher);assert.deepEqual(state.data.relations,[]);
  assert.equal(await count(f.env,"SELECT COUNT(*) n FROM classEntities WHERE kind='relations'"),0);
 }finally{await f.dispose();}
});

test('erasing a conversation or a student erases the judgements made about them',async()=>{
 const f=await fixture(3);try{
  const a=await store.saveStudentCheckin(f.env,f.actors[0],talk('a','가상 학생 2랑 놀았어.'));
  const b=await store.saveStudentCheckin(f.env,f.actors[0],talk('b','가상 학생 3이 놀렸어.'));
  const c=await store.saveStudentCheckin(f.env,f.actors[2],talk('c','가상 학생 2랑 가상 학생 1이 싸웠어.'));
  let state=await store.getState(f.env,f.teacher);
  await store.saveTeacherState(f.env,f.teacher,{revision:state.revision,data:{relations:[
   {checkinId:a.entry.id,target:2,type:'positive'},{checkinId:b.entry.id,target:3,type:'conflict'},
   {checkinId:c.entry.id,target:2,type:'conflict'},{checkinId:c.entry.id,target:1,type:'conflict'}]}});
  const ids=async()=>(await store.getState(f.env,f.teacher)).data.relations.map(x=>x.id).sort();
  const rows=()=>count(f.env,"SELECT COUNT(*) n FROM classEntities WHERE kind='relations'");
  assert.equal(await rows(),4);

  assert.equal((await store.deleteStudentCheckins(f.env,f.teacher,{studentId:1,ids:[a.entry.id]})).deleted,1);
  assert.deepEqual(await ids(),[`${b.entry.id}:3`,`${c.entry.id}:1`,`${c.entry.id}:2`].sort());assert.equal(await rows(),3);

  // The student someone else talked about leaves: only the judgement naming that student goes.
  await store.deleteStudent(f.env,f.teacher,{studentId:f.actors[1].studentId,confirmName:'가상 학생 2'});
  assert.deepEqual(await ids(),[`${b.entry.id}:3`,`${c.entry.id}:1`].sort());assert.equal(await rows(),2);
  // A screen that still holds the old judgement can save without bringing it back.
  state=await store.getState(f.env,f.teacher);
  await store.saveTeacherState(f.env,f.teacher,{revision:state.revision,data:{relations:[...state.data.relations,{checkinId:c.entry.id,target:2,type:'conflict'}]}});
  assert.equal(await rows(),2);

  // The speaker leaves: judgements from their conversations and those naming them both go.
  await store.deleteStudent(f.env,f.teacher,{studentId:f.actors[0].studentId,confirmName:'가상 학생 1'});
  assert.deepEqual(await ids(),[]);assert.equal(await rows(),0);
  assert.equal((await store.getState(f.env,f.teacher)).data.checkins.length,1);
 }finally{await f.dispose();}
});

test('a conversation that reaches its retention limit takes its judgement with it',async()=>{
 const f=await fixture(2);try{
  const old=await store.saveStudentCheckin(f.env,f.actors[0],talk('old','가상 학생 2랑 놀았어.'));
  const recent=await store.saveStudentCheckin(f.env,f.actors[1],talk('recent','가상 학생 1이랑 놀았어.'));
  const state=await store.getState(f.env,f.teacher);
  await store.saveTeacherState(f.env,f.teacher,{revision:state.revision,data:{relations:[{checkinId:old.entry.id,target:2,type:'positive'},{checkinId:recent.entry.id,target:1,type:'positive'}]}});
  await f.env.DB.prepare("UPDATE classEntities SET createdAt=? WHERE kind='checkins' AND entityId=?").bind(store.checkinCutoff()-1000,old.entry.id).run();
  // Hidden as soon as the conversation is out of the reading window, then removed by the scheduled job.
  assert.deepEqual((await store.getState(f.env,f.teacher)).data.relations.map(x=>x.checkinId),[recent.entry.id]);
  assert.equal(await store.expireStudentCheckins(f.env),1);
  assert.equal(await count(f.env,"SELECT COUNT(*) n FROM classEntities WHERE kind='relations'"),1);
  assert.deepEqual((await store.getState(f.env,f.teacher)).data.relations.map(x=>x.checkinId),[recent.entry.id]);
 }finally{await f.dispose();}
});

test('restoring a backup returns a judgement only with a conversation that was not erased',async()=>{
 const f=await fixture(2);try{
  const kept=await store.saveStudentCheckin(f.env,f.actors[0],talk('kept','가상 학생 2랑 놀았어.'));
  const erased=await store.saveStudentCheckin(f.env,f.actors[1],talk('erased','가상 학생 1이 놀렸어.'));
  let state=await store.getState(f.env,f.teacher);
  await store.saveTeacherState(f.env,f.teacher,{revision:state.revision,data:{relations:[{checkinId:kept.entry.id,target:2,type:'positive'},{checkinId:erased.entry.id,target:1,type:'conflict'}]}});
  const backup=await backups.createBackup(f.env,f.created.classroom.id,'manual');
  assert.equal((await (await backups.downloadBackup(f.env,f.teacher,backup.id)).json()).data.relations.length,2);
  await store.deleteStudentCheckins(f.env,f.teacher,{studentId:2,ids:[erased.entry.id]});
  state=await store.getState(f.env,f.teacher);
  await store.saveTeacherState(f.env,f.teacher,{revision:state.revision,data:{relations:[]}});
  state=await store.getState(f.env,f.teacher);assert.deepEqual(state.data.relations,[]);
  const restored=await backups.restoreBackup(f.env,f.teacher,{confirm:true,backupId:backup.id,revision:state.revision});
  assert.deepEqual(restored.data.checkins.map(x=>x.id),[kept.entry.id]);
  assert.deepEqual(bare(restored.data.relations),[{id:`${kept.entry.id}:2`,checkinId:kept.entry.id,studentId:1,target:2,type:'positive'}]);
  assert.equal(await count(f.env,"SELECT COUNT(*) n FROM classEntities WHERE kind='relations'"),1);
 }finally{await f.dispose();}
});
