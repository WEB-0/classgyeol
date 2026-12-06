import { readFile, readdir } from 'node:fs/promises';
import ts from 'typescript';
import { Miniflare } from 'miniflare';

const compile = source => ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const storeSource=compile(await readFile(new URL('../lib/store.ts',import.meta.url),'utf8'));
const storeUrl='data:text/javascript;base64,'+Buffer.from(storeSource).toString('base64');
export const store=await import(storeUrl);
const backupSource=compile(await readFile(new URL('../lib/backups.ts',import.meta.url),'utf8')).replace('from "./store"','from '+JSON.stringify(storeUrl));
export const backups=await import('data:text/javascript;base64,'+Buffer.from(backupSource).toString('base64'));
export const isStatus = status => error => error?.status===status;
export async function fixture(studentCount=3){
 const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("test")}}',compatibilityDate:'2026-05-15',d1Databases:['DB'],r2Buckets:['BUCKET']});
 const DB=await mf.getD1Database('DB'),BUCKET=await mf.getR2Bucket('BUCKET');
 const migrationRoot=new URL('../drizzle/',import.meta.url);
 for(const name of (await readdir(migrationRoot)).filter(x=>/^\d+.*\.sql$/.test(x)).sort()){
  const migration=await readFile(new URL(name,migrationRoot),'utf8');
  for(const sql of migration.split('--> statement-breakpoint').map(x=>x.trim()).filter(Boolean))await DB.prepare(sql).run();
 }
 const env={DB,BUCKET},teacher={role:'teacher',teacherId:'google-sub-a',user:{name:'가상 교사',email:'teacher-a@example.test'}},otherTeacher={role:'teacher',teacherId:'google-sub-b',user:{name:'다른 교사',email:'teacher-b@example.test'}};
 for(const actor of [teacher,otherTeacher])await DB.prepare('INSERT INTO teachers (id,email,name,createdAt) VALUES (?,?,?,?)').bind(actor.teacherId,actor.user.email,actor.user.name,Date.now()).run();
 const created=await store.createClassroom(env,teacher,{className:'테스트 1반',academicYear:2026,students:Array.from({length:studentCount},(_,i)=>({seat:i+1,name:`가상 학생 ${i+1}`}))});
 const actors=created.accessCodes.map(s=>({role:'student',studentId:s.id,classroomId:created.classroom.id,studentCodeVersion:1,user:{name:s.name}}));
 return {env,teacher,otherTeacher,created,actors,dispose:()=>mf.dispose()};
}
export const checkin=(id,extra={})=>({clientId:id,mood:4,topic:'hamster',messages:[{role:'user',text:'친구와 피구를 해서 즐거웠어.'}],...extra});
export const event=(id='sports')=>({id,date:'2026-05-01',title:'운동회',question:'기억에 남는 일이 있었나요?',category:'학교행사',createdAt:'2026-05-01T00:00:00Z',updatedAt:'2026-05-01T00:00:00Z'});
