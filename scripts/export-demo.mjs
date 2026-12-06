import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

const root=path.resolve(import.meta.dirname,"..");
const source=path.join(root,"public/classgyeol");
const destination=path.join(root,"outputs/클래스결_시연용");
await readFile(path.join(source,"demo/index.html"));
await mkdir(path.join(destination,"classgyeol"),{recursive:true});
const scripts=new Set(["app.js","records.js","relations.js","data.js","icons.js","voice.js","character-rigs.js","characters.js"]);
for(const entry of await readdir(source,{withFileTypes:true})){
  if(entry.isDirectory()&&["demo","assets"].includes(entry.name)||entry.isFile()&&(scripts.has(entry.name)||entry.name.endsWith(".css")||entry.name==="favicon.svg")){
    await cp(path.join(source,entry.name),path.join(destination,"classgyeol",entry.name),{recursive:true});
  }
}
await writeFile(path.join(destination,"index.html"),'<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="0;url=./classgyeol/demo/index.html"><title>클래스결 시연 시작</title></head><body><a href="./classgyeol/demo/index.html">클래스결 시연 시작하기</a></body></html>\n');
await writeFile(path.join(destination,"시연_안내.txt"),[
  "클래스결 · 외부 선생님용 시연본", "",
  "압축을 모두 푼 뒤 index.html을 열면 시작합니다.",
  "목소리 미리 듣기는 친구를 고르면 바로 사용할 수 있습니다. 마이크 대화는 HTTPS 또는 localhost로 열어 주세요.",
  "가상 학생과 예시 대화만 들어 있습니다. 로그인과 API 키가 필요하지 않습니다.",
  "교사 화면과 학생 화면을 바꿔 가며 행사 기록·누가기록·행발 검토를 살펴볼 수 있습니다.",
  "변경은 현재 창에서만 유지됩니다. 초기화하거나 창을 닫으면 예시 자료로 돌아갑니다.",
  "이 파일형 시연본은 실제 학생 운영 서버와 연결되지 않습니다.",
  "인터넷 공개 주소가 필요하면 이 폴더를 정적 웹사이트로 배포하면 됩니다.",
].join("\n")+"\n");
await writeFile(path.join(destination,"vercel.json"),JSON.stringify({headers:[{source:"/(.*)",headers:[{key:"X-Content-Type-Options",value:"nosniff"},{key:"Referrer-Policy",value:"no-referrer"},{key:"X-Frame-Options",value:"SAMEORIGIN"},{key:"X-Robots-Tag",value:"noindex, nofollow"}]}]},null,2)+"\n");
process.stdout.write(destination+"\n가상 자료만 포함한 시연용 파일을 내보냈습니다. 외부 배포는 실행하지 않았습니다.\n");
