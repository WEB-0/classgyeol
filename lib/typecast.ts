import { AuthError } from "./auth";
import friends from "../reference/personas.json";

const model = "ssfm-v30";
const endpoint = "https://api.typecast.ai";
const encoder = new TextEncoder();
type Voice = {voice_id:string; voice_name:{kor:string}; gender?:string; age?:string; voice_type:string; models:{version:string}[]};
const groups = [
  ["hamster","rabbit","cat","fox","chick"],
  ["elephant","dog","penguin","panda","bear"],
];
let catalog: {expires:number; voices:Voice[]} | undefined;

async function call(key:string, path:string, data?:unknown) {
  const response = await fetch(endpoint+path, {
    method:data?"POST":"GET", headers:{"X-API-KEY":key,...(data?{"Content-Type":"application/json"}:{})},
    body:data?JSON.stringify(data):undefined, redirect:"manual", signal:AbortSignal.timeout(16000),
  });
  if (!response.ok) throw new AuthError(response.status===429?429:503,
    response.status===429?"지금 다른 친구가 목소리를 쓰고 있어. 잠시 뒤 다시 들어 줘.":"지금 친구의 목소리를 불러올 수 없어. 글로 계속 이야기해 줘.");
  return response;
}

// Only a server-generated answer for this character and audience, or its public greeting, may be spoken.
async function signature(key:string, scope:string, character:string, text:string, expires:number) {
  const signingKey=await crypto.subtle.importKey("raw",encoder.encode(key),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const bytes=await crypto.subtle.sign("HMAC",signingKey,encoder.encode(JSON.stringify(["classgyeol-speech-v1",scope,character,text,expires])));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
}
export async function speechTicket(key:string,scope:string,character:string,text:string) {
  const expires=Date.now()+30*60_000;
  return expires+"."+await signature(key,scope,character,text,expires);
}

export async function typecastSpeech(key:string, scope:string, body:Record<string,unknown>) {
  const character=String(body.character||"");
  if(!Object.hasOwn(friends.characters,character))throw new AuthError(400,"친구를 다시 골라 줘.");
  const profile=friends.characters[character as keyof typeof friends.characters];
  const text=body.text;
  if(typeof text!=="string"||!text.trim()||text.length>400)throw new AuthError(400,"읽을 답을 확인해 줘.");
  if(text!==profile.opening){
    const ticket=/^(\d{13})\.([0-9a-f]{64})$/.exec(String(body.ticket||""));
    if(!ticket||Number(ticket[1])<Date.now()||await signature(key,scope,character,text,Number(ticket[1]))!==ticket[2])throw new AuthError(403,"이 답을 읽을 시간이 지났어. 새로 이야기를 나눠 줘.");
  }
  // Check the actual subscription on every synthesis, including after an account plan change.
  const subscription=await (await call(key,"/v1/users/me/subscription")).json() as {plan:string; credits:{plan_credits:number;used_credits:number}};
  if(subscription.plan!=="free")throw new AuthError(503,"무료 타입캐스트 API 계정을 연결해 주세요.");
  if(!(subscription.credits?.plan_credits-subscription.credits?.used_credits >= Array.from(text).length))throw new AuthError(429,"이번 달 무료 목소리를 다 썼어. 글로 계속 이야기하자.");
  if(!catalog||catalog.expires<Date.now()){
    const items=await (await call(key,"/v3/voices?model="+model+"&voice_type=original")).json() as Voice[];
    const voices=items.filter(v=>v.voice_type==="original"&&v.voice_id.startsWith("tc_")&&v.voice_name?.kor&&v.models?.some(m=>m.version===model))
      .sort((a,b)=>Number(b.age==="young_adult")-Number(a.age==="young_adult")||a.voice_id.localeCompare(b.voice_id));
    if(!voices.length)throw new AuthError(503,"사용 가능한 친구 목소리를 찾지 못했어.");
    catalog={voices,expires:Date.now()+3600_000};
  }
  const group=groups[0].includes(character)?0:1;
  const matches=catalog.voices.filter(v=>v.gender===(group===0?"female":"male"));
  const pool=matches.length?matches:catalog.voices;
  const voice=pool[groups[group].indexOf(character)%pool.length];
  const audio=await call(key,"/v1/text-to-speech",{model,voice_id:voice.voice_id,language:"kor",text,
    prompt:{emotion_type:"smart"},output:{audio_format:"mp3"}});
  if(!/^audio\//.test(audio.headers.get("Content-Type")||""))throw new AuthError(502,"친구의 목소리를 받지 못했어.");
  return new Response(audio.body,{headers:{"Content-Type":audio.headers.get("Content-Type")!,"Cache-Control":"private, no-store","X-Typecast-Actor":encodeURIComponent(voice.voice_name.kor)}});
}
