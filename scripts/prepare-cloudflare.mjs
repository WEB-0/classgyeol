import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
const root=path.resolve(import.meta.dirname,"..");
try {
  const args=process.argv.slice(2);
  if(args.some(arg=>arg!=="--bootstrap")||args.length>1)throw new Error("지원하는 옵션은 --bootstrap입니다.");
  const bootstrap=args.includes("--bootstrap");
  const settings=JSON.parse(await readFile(path.join(root,"deployment/settings.json"),"utf8"));
  const build=JSON.parse(await readFile(path.join(root,"dist/server/wrangler.json"),"utf8"));
  if(!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(settings.databaseId)||["00000000-0000-0000-0000-000000000000","00000000-0000-4000-8000-000000000000"].includes(settings.databaseId))throw new Error("설정 파일에 실제 D1 데이터베이스 ID를 넣어 주세요.");
  const backupMode=settings.backupMode===undefined?"r2":settings.backupMode;
  if(!["r2","d1-time-travel"].includes(backupMode))throw new Error("백업 방식은 d1-time-travel 또는 r2로 정해 주세요.");
  if(typeof settings.workerName!=="string"||!/^[a-z0-9][a-z0-9-]{2,60}$/.test(settings.workerName))throw new Error("서버 이름을 영문 소문자·숫자·하이픈으로 정해 주세요.");
  if(backupMode==="r2"&&(typeof settings.bucketName!=="string"||!/^[a-z0-9][a-z0-9-]{2,60}$/.test(settings.bucketName)))throw new Error("R2 백업 저장소 이름을 영문 소문자·숫자·하이픈으로 정해 주세요.");
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(settings.teacherEmail))throw new Error("교사 이메일을 확인해 주세요.");
  const hasOrigin=settings.origin!==undefined&&settings.origin!=="";
  const hasClientId=settings.googleClientId!==undefined&&settings.googleClientId!=="";
  let origin;
  if(hasOrigin){
    try{origin=new URL(settings.origin);}catch{throw new Error("운영 주소는 https://로 시작하는 기본 주소만 넣어 주세요.");}
    if(typeof settings.origin!=="string"||origin.protocol!=="https:"||origin.origin!==settings.origin)throw new Error("운영 주소는 https://로 시작하는 기본 주소만 넣어 주세요.");
  }else if(!bootstrap)throw new Error("운영 주소가 필요합니다. 주소를 발급하기 위한 첫 배포에만 --bootstrap을 사용하세요.");
  if(hasClientId){
    if(typeof settings.googleClientId!=="string"||!/^[0-9A-Za-z_-]+\.apps\.googleusercontent\.com$/.test(settings.googleClientId))throw new Error("실제 Google 웹 클라이언트 ID를 넣어 주세요.");
  }else if(!bootstrap)throw new Error("실제 Google 웹 클라이언트 ID가 필요합니다. 로그인 연결 전 첫 배포에만 --bootstrap을 사용하세요.");
  if(settings.teacherSignupMode!==undefined&&!["open","closed"].includes(settings.teacherSignupMode))throw new Error("교사 가입 방식은 open 또는 closed로 정해 주세요.");
  const dailyLimit=settings.aiGlobalDailyLimit??2000;
  if(!Number.isSafeInteger(dailyLimit)||dailyLimit<1||dailyLimit>1_000_000)throw new Error("하루 전체 AI 요청 한도는 1~1000000 사이의 정수로 입력해 주세요.");
  const config={name:settings.workerName,main:"../dist/server/index.js",no_bundle:true,workers_dev:true,preview_urls:false,
    compatibility_date:build.compatibility_date,compatibility_flags:build.compatibility_flags,
    assets:{directory:"../dist/client"},rules:build.rules,
    ...(settings.workersAiChat===true?{ai:{binding:"AI"}}:{}),
    d1_databases:[{binding:"DB",database_name:settings.databaseName,database_id:settings.databaseId,migrations_dir:"../drizzle"}],
    ...(backupMode==="r2"?{r2_buckets:[{binding:"BUCKET",bucket_name:settings.bucketName}]}:{}),
    vars:{...(settings.openAiStudentZdrConfirmed===true?{OPENAI_CHAT_ZDR_CONFIRMED:"true"}:{}),TEACHER_EMAILS:settings.teacherEmail,TEACHER_SIGNUP_MODE:settings.teacherSignupMode||"closed",...(hasClientId?{GOOGLE_CLIENT_ID:settings.googleClientId}:{}),...(origin?{APP_ORIGIN:origin.origin}:{}),AI_STUDENT_ENABLED:settings.studentAiEnabled===true?"true":"false",AI_GLOBAL_DAILY_LIMIT:String(dailyLimit),BACKUP_MODE:backupMode,BACKUP_RETENTION_DAYS:backupMode==="d1-time-travel"?"7":"30"},
    triggers:{crons:["0 15 * * *"]},
    observability:{enabled:false}};
  await mkdir(path.join(root,"deployment"),{recursive:true});
  await writeFile(path.join(root,"deployment/wrangler.json"),JSON.stringify(config,null,2)+"\n");
  process.stdout.write(bootstrap&&!hasClientId?"첫 배포용 설정을 준비했습니다. 실제 Google ID를 연결할 때까지 교사 로그인은 열리지 않습니다.\n":"별도 운영 서버용 배포 설정을 준비했습니다. 실제 배포와 데이터베이스 연결은 아직 실행하지 않았습니다.\n");
}catch(error){process.stderr.write((error instanceof Error?error.message:"배포 설정을 확인해 주세요.")+"\n");process.exitCode=1;}
