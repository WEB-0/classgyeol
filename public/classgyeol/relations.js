/* 대화 속 친구 언급 찾기. 교사 화면에서만 계산하고, 서버에는 교사가 확인한 결과만 저장합니다.
   찾은 문장은 한 학생의 말일 뿐이므로 교사가 확인하기 전에는 관계로 다루지 않습니다. */
((scope)=>{
 const DOUBLE_SURNAMES=['남궁','황보','제갈','선우','사공','서문','독고','동방'];
 // 이름이면서 흔한 낱말이기도 한 경우. 사람에게만 붙는 말이 이어질 때만 이름으로 봅니다.
 const EVERYDAY=new Set(['하나','하늘','바다','나라','우리','사랑','보람','소리','이슬','가을','여름','겨울','보라','나무','구름','한별','지혜','은혜','미소','기쁨','슬기','아름','누리','새봄','마음','하루','노을','한결','진주','유리','보배','장미','나비','바람','초록','다정','소망','믿음','은비','단비','새벽','아침','한솔','이름','자유','평화','지구','우주','시원','다운','조은','나은','가장','지금','오늘','내일','정말','진짜']);
 const H='가-힣';
 const AFTER='(?:는|도|만|은)?(?:요)?';
 // 이름 뒤에 붙을 수 있는 말. 다른 글자가 이어지면 다른 낱말로 봅니다(지우 → 지우개).
 const TAIL='(?:이)?(?:가|는|은|를|을|도|만|랑|하고|와|과|한테서|한테|에게서|에게|의|야|아|네|처럼|보다|까지|부터|라고)?'+AFTER;
 const PERSON='(?:랑|하고|한테서|한테|에게서|에게|네|야)';
 const esc=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 const closed=ch=>{const c=ch.charCodeAt(0)-0xAC00;return c>=0&&c<=11171&&c%28!==0};
 function givenName(name){
  if(name.length<3)return '';
  if(name.length>=4&&DOUBLE_SURNAMES.includes(name.slice(0,2)))return name.slice(2);
  return name.slice(1);
 }
 function matcher(name){
  const full=name.trim(),given=givenName(full),parts=[];
  if(full.length>=3)parts.push(esc(full));
  else if(full.length===2)parts.push(`(?:^|[^${H}])${esc(full)}${TAIL}(?![${H}])`);
  if(given.length>=2){
   const g=esc(given);
   if(EVERYDAY.has(given))parts.push(closed(given[given.length-1])
    ?`(?:^|[^${H}])${g}(?:이(?:가|는|를|도|만|의|처럼|보다|${PERSON.slice(3,-1)})${AFTER}|아)(?![${H}])`
    :`(?:^|[^${H}])${g}${PERSON}${AFTER}(?![${H}])`);
   else{
    parts.push(`(?:^|[^${H}])${g}${TAIL}(?![${H}])`);
    // 띄어쓰기 없이 쓴 글: 사람에게만 붙는 말이 이어지면 앞 글자와 붙어 있어도 이름으로 봅니다.
    parts.push(`${g}(?:이)?(?:랑|하고|한테|에게)`);
   }
  }
  return parts.length?new RegExp(parts.join('|')):null;
 }
 // 갈등 낱말처럼 보이지만 아닌 말(어울리다, 놀려고, 목욕)과 부정 표현은 먼저 걷어 냅니다.
 const HARMLESS=/어울\S*|놀려[고면]|목욕/g;
 const NEGATED=/안\s*(?:싸[웠워우]|때[렸려리]|놀[렸려리]|밀[었쳤]|괴롭|삐[졌쳤])\S*|(?:싸우|때리|놀리|괴롭히|다투|밀)지\s*(?:않|안|말)\S*/g;
 const CONFLICT=/싸[웠워우움]|다[퉜투툼]|때[렸려리린]|밀[었쳤치]|꼬집|할퀴|놀[렸려리림]|괴롭|욕[했을해하]|따돌|왕따|무시|삐[졌쳤져치진]|화가?\s*났|화가?\s*나서|화를?\s*[냈내]|짜증|싫[어다었은]|미[워웠운]|뺏|빼앗|안\s*놀아|절교|째려|뒷담|험담|일렀|소리\s*를?\s*질|울[렸리]|약\s*올|치사|거짓말|속상|서운|섭섭|방해|안\s*끼워|빼고\s*놀|나만\s*빼/;
 const POSITIVE=/놀았|놀아|놀기로|놀자|놀려고|같이|함께|도와|도움|고마[웠워운]|고맙|재밌|재미있|좋아|좋았|친해|화해|사과|미안하다고|칭찬|웃[겼었음]|즐거|신[났나]|나눠|나누어|빌려|응원|위로|짝꿍|단짝|보고\s*싶|선물|축하|가르쳐|알려\s*[줬주줘]|양보|챙겨/;
 function guess(sentence){const s=sentence.replace(HARMLESS,' ').replace(NEGATED,' ');return CONFLICT.test(s)?'conflict':POSITIVE.test(sentence)?'positive':''}
 const rank={conflict:2,positive:1,'':0};
 function clip(sentence,at){const s=sentence.trim();if(s.length<=140)return s;const from=Math.max(0,Math.min(at-50,s.length-140));return (from?'…':'')+s.slice(from,from+140).trim()+(from+140<s.length?'…':'')}
 const kstDay=v=>{const t=Date.parse(v);return Number.isFinite(t)?new Date(t+9*3600*1000).toISOString().slice(0,10):''};
 /** checkins: 서버에서 받은 대화, students: [{id(번호), name}] → 친구를 언급한 문장 목록 */
 function find(checkins,students){
  const roster=(students||[]).filter(s=>s&&typeof s.name==='string'&&s.name.trim()).map(s=>({id:Number(s.id),name:s.name.trim(),given:givenName(s.name.trim()),re:matcher(s.name)})).filter(s=>s.re);
  const seats=new Set((students||[]).map(s=>Number(s.id))),sameName=new Map();
  for(const s of roster)if(s.given)sameName.set(s.given,(sameName.get(s.given)||0)+1);
  if(!roster.length)return [];
  // 이름이 하나도 나오지 않는 말이 대부분이라, 먼저 한 번에 걸러 냅니다.
  const any=new RegExp([...new Set(roster.flatMap(s=>[s.name,s.given]).filter(Boolean))].map(esc).join('|'));
  const out=[];
  for(const c of checkins||[]){
   const speaker=Number(c?.studentId);if(!c||!c.id||!seats.has(speaker))continue;
   const best=new Map(),own=roster.find(s=>s.id===speaker)?.given||'';
   for(const m of c.messages||[]){
    if(m?.role!=='user'||typeof m.text!=='string'||!any.test(m.text))continue;
    for(const sentence of m.text.match(/[^.!?…\n]+[.!?…]*/g)||[]){
     const hits=[];
     for(const s of roster){if(s.id===speaker)continue;const hit=s.re.exec(sentence);if(hit)hits.push({s,at:hit.index,full:hit[0].includes(s.name)})}
     if(!hits.length)continue;
     // 성까지 붙여 부른 학생이 있으면, 이름만 같은 다른 학생은 후보에서 뺍니다.
     const named=new Set(hits.filter(h=>h.full).map(h=>h.s.given)),kind=guess(sentence);
     for(const h of hits){
      // 자기와 이름이 같은 친구는 성까지 불렀을 때만 셉니다("나는 하늘이야").
      if(!h.full&&(named.has(h.s.given)||h.s.given===own))continue;
      const old=best.get(h.s.id);
      if(!old||rank[kind]>rank[old.guess])best.set(h.s.id,{guess:kind,text:clip(sentence,h.at),full:h.full});
     }
    }
   }
   for(const [target,v] of best){
    const s=roster.find(x=>x.id===target),shared=!v.full&&s.given?sameName.get(s.given)||1:1;
    out.push({id:`${c.id}:${target}`,checkinId:c.id,a:speaker,b:target,date:c.recordDate||kstDay(c.date),text:v.text,guess:v.guess,flagged:!!c.flagged,shared});
   }
  }
  return out;
 }
 const api={find,guess};scope.ClassGyeolRelations=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
