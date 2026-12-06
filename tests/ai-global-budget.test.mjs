import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import ts from 'typescript';

const source=await readFile(new URL('../lib/ai.ts',import.meta.url),'utf8');
const ast=ts.createSourceFile('ai.ts',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS);
const fn=ast.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==='aiBudget');
const output=ts.transpileModule('class AuthError extends Error { constructor(status,message){super(message);this.status=status;} }\n'+fn.getText(ast),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const {aiBudget}=await import('data:text/javascript;base64,'+Buffer.from(output).toString('base64'));
function fixture(limit='3'){
 const sql=new DatabaseSync(':memory:');
 sql.exec('CREATE TABLE loginAttempts(key TEXT PRIMARY KEY,count INTEGER,windowStart INTEGER,blockedUntil INTEGER)');
 const env={AI_GLOBAL_DAILY_LIMIT:limit,DB:{prepare(query){let values=[];return {bind(...v){values=v;return this},async first(){return sql.prepare(query).get(...values)}}}}};
 return {sql,env};
}
const teacher=id=>({role:'teacher',user:{id}});
test('service-wide AI ceiling spans distinct teacher accounts and resets on the next day',async()=>{
 const {sql,env}=fixture(),now=Date.UTC(2026,10,22,1);
 try{
  for(const id of ['a','b','c'])await aiBudget(env,teacher(id),now);
  await assert.rejects(()=>aiBudget(env,teacher('d'),now),error=>error.status===429&&error.message.includes('서비스'));
  await aiBudget(env,teacher('d'),now+86_400_000);
 }finally{sql.close()}
});
test('simultaneous accounts cannot exceed the shared ceiling and exhausted identities do not consume it',async()=>{
 const {sql,env}=fixture('5'),now=Date.UTC(2026,10,22,1);
 try{
  const results=await Promise.allSettled(Array.from({length:20},(_,i)=>aiBudget(env,teacher('teacher-'+i),now)));
  assert.equal(results.filter(x=>x.status==='fulfilled').length,5);
  assert.ok(results.filter(x=>x.status==='rejected').every(x=>x.reason.status===429));
  const day=Math.floor(now/86_400_000)*86_400_000;
  sql.prepare('INSERT INTO loginAttempts VALUES (?,300,?,0)').run(`ai:teacher:exhausted:${day}`,day);
  const before=sql.prepare('SELECT count FROM loginAttempts WHERE key=?').get(`ai:global:${day}`).count;
  await assert.rejects(()=>aiBudget(env,teacher('exhausted'),now),error=>error.status===429);
  assert.equal(sql.prepare('SELECT count FROM loginAttempts WHERE key=?').get(`ai:global:${day}`).count,before);
 }finally{sql.close()}
});
