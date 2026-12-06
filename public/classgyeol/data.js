/* 캐릭터 주제와 실제 날짜. 학생과 기록은 인증한 서버에서만 불러옵니다. */
(() => {
const parts=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
const part=t=>parts.find(x=>x.type===t).value;
const now=new Date(`${part('year')}-${part('month')}-${part('day')}T12:00:00`);
const dates=[];for(let day=new Date(now);dates.length<10;day.setDate(day.getDate()-1)){if(dates.length===0||![0,6].includes(day.getDay()))dates.unshift(new Date(day));}
const days=dates.map(d=>`${d.getMonth()+1}/${d.getDate()}`);
const weekdays=dates.map(d=>['일','월','화','수','목','금','토'][d.getDay()]);
const NO_IDEA='무슨 말을 해야 할지 모르겠어';
const topics=[
 {id:'hamster',name:'콩이',topic:'오늘 있었던 일',desc:'작은 이야기부터 들려줘',question:'안녕, 반가워. 오늘은 무슨 얘기부터 해 볼까?',species:'햄스터',color:'#ffe3a8',followup:'응, 그다음엔 어떻게 됐어?',feelings:'즐거움, 편안함, 아쉬움',replies:[['급식이 맛있었어','쉬는 시간에 친구랑 놀았어',NO_IDEA],['그냥 평범한 하루였어','내일도 오늘 같았으면 좋겠어']]},
 {id:'elephant',name:'뿌우',topic:'속상한 일',desc:'천천히, 네 속도에 맞춰',question:'왔구나. 무슨 일이 있었는지 천천히 들려줘.',species:'코끼리',color:'#dae6ff',followup:'그때 누가 뭐라고 해 줬으면 좋았을까?',feelings:'서운함, 걱정, 답답함',replies:[['내 이야기를 안 들어 줘서 속상했어','친구들이 나만 빼고 놀았어',NO_IDEA],['조금 서운했어','다음에는 내 마음을 말해 볼래']]},
 {id:'rabbit',name:'토리',topic:'기쁘고 고마운 일',desc:'좋은 마음을 함께 나눠',question:'있잖아, 오늘 생각하면 웃음 나는 일이 있어?',species:'토끼',color:'#ffddce',followup:'그 기분을 누구하고 나누고 싶어?',feelings:'기쁨, 고마움, 뿌듯함',replies:[['친구가 준비물을 빌려줬어','칭찬을 받아서 기뻤어','친구랑 같이 놀아서 좋았어'],['고맙다고 말하고 싶어','나도 친구를 도와줄래']]},
 {id:'dog',name:'보리',topic:'친구와 함께한 일',desc:'함께해서 좋았던 순간',question:'오늘 친구랑 뭐 하고 지냈어?',species:'강아지',color:'#d0ecdd',followup:'친구가 뭐라고 했는지도 궁금해.',feelings:'즐거움, 고마움, 아쉬움',replies:[['친구랑 같이 놀아서 좋았어','모둠 활동을 같이 했어','같이 놀고 싶었는데 말을 못 했어'],['같이 하니까 더 재미있었어','내일은 내가 먼저 말해 볼래']]},
 {id:'cat',name:'나비',topic:'친구와 다툰 일',desc:'네 마음부터 들어볼게',question:'친구랑 무슨 일 있었어? 천천히 들려줘.',species:'고양이',color:'#e3def8',followup:'친구가 꼭 알아줬으면 하는 게 있어?',feelings:'속상함, 답답함, 미안함',replies:[['놀이 순서 때문에 다퉜어','친구가 내 말을 안 들어 줬어',NO_IDEA],['조금 답답했어','내일 다시 이야기해 볼래']]},
 {id:'penguin',name:'포포',topic:'걱정되는 일',desc:'마음에 걸린 이야기를 꺼내봐',question:'요즘 자꾸 생각나는 게 있어? 같이 얘기해 보자.',species:'펭귄',color:'#cfeaf5',followup:'어떤 게 제일 마음에 걸려?',feelings:'걱정, 긴장, 불안함',replies:[['발표가 걱정돼','시험을 못 볼까 봐 걱정돼',NO_IDEA],['조금 긴장돼','한 번 더 연습해 볼래']]},
 {id:'fox',name:'루루',topic:'화나고 억울한 일',desc:'복잡한 마음도 괜찮아',question:'속에 담아 둔 말이 있어? 여기서 해도 돼.',species:'여우',color:'#ffd9c4',followup:'그때 꼭 하고 싶었는데 못 한 말이 있어?',feelings:'화남, 억울함, 속상함',replies:[['내 잘못이 아닌데 혼났어','친구가 내 물건을 마음대로 썼어',NO_IDEA],['억울했어','차분하게 내 마음을 말해 볼래']]},
 {id:'panda',name:'단이',topic:'공부·숙제 고민',desc:'어려운 순간을 함께 생각해',question:'오늘 공부는 어땠어? 생각나는 것부터 얘기해 줘.',species:'판다',color:'#d8eed8',followup:'어디에서 막혔는지 들려줄래?',feelings:'막막함, 답답함, 걱정',replies:[['수학 문제가 어려웠어','숙제가 너무 많아','끝까지 풀어서 뿌듯했어'],['조금 막막했어','모르는 건 선생님께 물어볼래']]},
 {id:'bear',name:'두리',topic:'집·가족 이야기',desc:'네 일상에 귀 기울일게',question:'집에서 지낼 때 어땠어? 작은 얘기도 좋아.',species:'곰',color:'#f5d9c3',followup:'그때 가족에게 전하고 싶었던 말이 있어?',feelings:'편안함, 아쉬움, 속상함',replies:[['가족이랑 맛있는 걸 먹었어','동생이랑 다퉜어',NO_IDEA],['집에 가면 이야기해 볼래','들어 줘서 고마워']]},
 {id:'chick',name:'삐오',topic:'처음 해 본 일',desc:'새로운 한 걸음을 응원해',question:'요즘 처음 해 본 거 있어? 나 궁금해.',species:'병아리',color:'#fff0a9',followup:'막상 해 보니까 어땠어?',feelings:'설렘, 뿌듯함, 떨림',replies:[['처음으로 줄넘기 이단 뛰기를 했어','새로운 친구에게 말을 걸었어','해 보고 싶은데 조금 떨려'],['뿌듯했어','한 번 더 해 볼래']]}
];

// 무료 모드와 가상 학급에서 함께 사용하는, 미리 작성한 대화 문장.
const commonLines = {
 presentationMiss: '아, 발표가 마음처럼 안 됐나 봐. 어느 부분이 제일 마음에 걸려?',
 presentationAnxiety: '발표할 때 불안했나 봐. 그 자리에서 말하는 게 쉽진 않았겠다.',
 speechStumble: '말이 마음처럼 안 나왔구나. 그 순간이 자꾸 생각날 수도 있지.',
 anxious: '불안한 마음이 있었나 봐. 그럴 땐 잠깐 숨을 돌려도 돼.',
 embarrassed: '그 순간이 좀 창피했나 봐. 얼른 지나갔으면 할 때가 있지.',
 disappointed: '기대했던 만큼 아쉬웠나 봐.',
 scared: '무서웠구나. 그런 마음도 편하게 말해도 돼.',
 excited: '설렜구나! 뭐가 제일 기대됐어?',
 repairAnxiety: '맞아, 불안했다고 했지. 또 설명하지 않아도 돼.',
 repair: '맞아, 아까 말해 줬지. 내가 같은 걸 또 물었네.',
 acknowledgeAnswer: '응, 그랬구나. 그때 더 하고 싶었던 말이 있었어?',
 reflectLater: '그 일이 지나고도 생각나는 장면이 있어?',
 closeWarm: '오늘은 이만큼 얘기해도 충분해. 들려줘서 고마워.',
 leftOut: '친구들이 너만 빼고 놀았구나. 그때 어떤 기분이 들었어?',
 leftOutHurt: '친구들 사이에 나만 빠졌으니 서운할 만해.',
 unheard: '네 말을 마저 하고 싶었구나. 그때 마음이 어땠어?',
 upset: '속상했구나. 당장 괜찮아지려고 애쓰지 않아도 돼.',
 hurt: '서운했구나. 여기선 서운하다고 말해도 괜찮아.',
 sad: '마음이 슬펐구나. 지금은 씩씩한 척 안 해도 돼.',
 angry: '화가 났구나. 어떤 게 제일 마음에 걸렸어?',
 unfair: '억울했구나. 네 입장도 알아줬으면 했겠다.',
 nervous: '떨리는 마음도 있었구나. 그때 몸에서 먼저 느낀 게 있어?',
 worried: '걱정되는구나. 자꾸 떠오르는 생각이 있어?',
 proud: '뿌듯했구나! 네가 해낸 것 중에 어떤 게 제일 뿌듯해?',
 joy: '그 순간이 좋았구나. 어떤 점이 너를 웃게 했어?',
 grateful: '고마운 마음이 남았구나. 그 마음, 참 따뜻하다.',
 relief: '한결 마음이 놓였구나. 이제 좀 숨 돌려도 되겠다.',
 lonely: '외로웠구나. 곁에 누가 있었으면 했어?',
 stuck: '마음이 꽉 막힌 것 같았구나. 얼른 답을 찾지 않아도 돼.',
 comfortable: '편안한 순간이었구나. 어떤 점이 마음을 편하게 해 줬어?',
 blankDuringTalk: '말이 안 나올까 봐 걱정됐구나. 발표 전부터 마음을 많이 썼네.',
 afterFeeling: '그만큼 마음을 썼구나. 더 말하고 싶은 만큼만 얘기해도 돼.',
 blamed: '네 잘못이 아닌데 혼났구나. 그때 하고 싶었던 말이 있어?',
 mixed: '두 마음이 같이 들 수도 있어. 둘 다 네 마음이야.',
 body: '몸이 먼저 알려 줬네. 그 순간 마음은 뭐라고 말하는 것 같았어?',
 thankfulAct: '친구가 손을 내밀어 줬네. 그때 네 마음은 어땠어?',
 gratitudeAfterHelp: '그 손길이 너한테 소중했구나. 그게 고마움이었네.',
 newFeeling: '그랬구나. 네가 느낀 쪽으로 다시 얘기해 보자.',
 ordinary: '그냥 그런 날도 있지. 오늘을 특별하게 설명하지 않아도 돼.',
 voiceHelp: '말해 줘서 고마워. 지금 가까운 선생님이나 믿을 수 있는 어른에게 가서, 곁에 있어 달라고 말해 줘.',
 finish: '오늘은 여기까지 하자. 이야기해 줘서 고마워.',
 listen: '응, 그럴게. 편하게 얘기해.',
 listening: '응, 듣고 있어.',
 takeTime: '응. 천천히 해도 돼.',
 unsure: '말로 딱 떠오르지 않을 때도 있지. 무슨 일이 있었는지만 말해도 돼.',
 skip: '괜찮아. 다른 얘기 해도 좋아.',
 football: '아, 축구! 어떤 순간이 제일 기억나?',
 lunch: '급식 시간에 있었던 일이구나. 어떤 순간이 기억나?',
 presentation: '발표를 떠올리면 어떤 마음이 먼저 들어?',
 presentationWorry: '발표가 걱정되는구나. 어떤 장면이 자꾸 떠올라?',
 turn2: '그 순간을 다시 떠올리면, 어떤 기분이 제일 먼저 와?',
 turn3: '마음은 여러 가지여도 괜찮아. 딱 맞는 말을 찾지 않아도 돼.',
 turn4: '그때 누가 어떻게 해 줬으면 좋았을까?',
 turn5: '지금 얘기하면서 마음이 조금 달라졌어?',
 turn6: '그때 꼭 하고 싶었던 말이 있어?',
 turn7: '네가 느낀 걸 네 말로 들려줘서 고마워.',
 turn8: '오늘 마음에서 기억해 두고 싶은 게 하나 있어?',
 turn9: '여기서 쉬어 가도 좋아. 더 하고 싶은 말이 있으면 해도 돼.'
};
function voiceLines(topic) {
 return { opening: topic.question, followup: topic.followup, ...commonLines };
}
// Match everyday ways children name their own feelings. Other people's feelings
// and negated descriptions are left for an open question.
const feelingCues = [
 ['anxious', /불안(?:했|해|한|함|하더라|감|하기도)?/],
 ['embarrassed', /창피(?:했|해|한|함)|부끄러웠|부끄러워|민망(?:했|해|한)/],
 ['disappointed', /아쉬웠|아쉬워|아쉽더라|실망(?:했|해|스러웠|스러워)/],
 ['scared', /무서웠|무서워|겁(?:이)?\s*(?:났|나더라)/],
 ['excited', /설렜|설레(?:는|더라|기도|어)|두근거릴 만큼 기대/],
 ['hurt', /서운(?:했|해|함|하더라|하기도)|섭섭(?:했|해|함)/],
 ['upset', /속상(?:했|해|함|하더라)/],
 ['sad', /슬펐|슬퍼|슬픔|슬프기도|울적(?:해|했)/],
 ['angry', /화(?:가|는)?\s*(?:났|나(?:[.!?\s]|서|더라|$))|짜증(?:이)?\s*(?:났|나)/],
 ['unfair', /억울(?:했|해|함|하더라)/],
 ['lonely', /외로웠|외로워|외롭더라|외로움/],
 ['nervous', /떨렸|떨려|떨리기도|긴장(?:이\s*)?(?:돼|됐|했|해)/],
 ['worried', /걱정(?:이)?\s*(?:돼|됐|되더라|이야|했|스러워)/],
 ['stuck', /막막(?:했|해)|답답(?:했|해)/],
 ['proud', /뿌듯(?:했|해|함|하더라)/],
 ['grateful', /고마웠|고마워|고맙더라|고마움/],
 ['comfortable', /편안(?:했|해)|편했어/],
 ['relief', /마음이\s*(?:놓|편해졌)|안심(?:이)?\s*(?:돼|됐)|홀가분(?:해|했)/],
 ['joy', /기뻤|기뻐|기쁘더라|기쁘기도|좋기도|신났|즐거웠|즐거워|재밌었|재미있었|좋았어/]
];
const leftOut = /나(?:만|를)?\s*(?:빼고|빼놓고)|나랑만\s*안\s*놀/;
const kindAct = /(?:기다려|도와|빌려|챙겨|양보해)\s*(?:줬|주었|준|줘서)/;
const schoolTalk = /발표/;
const listenRequest = /^(?:(?:지금은|오늘은|질문 말고|내 (?:말|얘기|이야기)(?:를|만)?|응|그럼)[, ]*)*(?:그냥\s*(?:내 (?:말|얘기)(?:를|만)?\s*)?들어|가만히\s*들어|듣기만\s*해|들어만)\s*(?:줘|줄래|줘라)?[.!?~\s]*$/;
const resumeRequest = /(?:물어봐|질문해\s*줘|같이\s*(?:찾아|생각해)\s*(?:보자|줘))/;
const endRequest = /그만\s*(?:할래|말할래)|이제\s*마칠래|여기까지\s*할래|오늘은\s*여기까지/;

function namedFeeling(text) {
 const ownClause = text.split(/(?:^|[\s,])(?:나는|내가|난|저는|지금은|사실은|그런데|근데)[,\s]+/).at(-1);
 if (/^(?:내\s*)?(?:친구|동생|언니|누나|형|엄마|아빠|선생님)(?:가|이|는|은|께서)\s+(?:좀\s+|너무\s+|많이\s+)?(?:불안|창피|부끄|민망|아쉬|실망|무서|겁|설레|서운|섭섭|속상|슬|화|짜증|억울|외로|떨|긴장|걱정|막막|답답|뿌듯|고마|안심|기뻐|신났)/.test(ownClause)) return '';
 const hits = [];
 for (const [key, pattern] of feelingCues) {
   const match = ownClause.match(pattern);
   if (!match) continue;
   const before = ownClause.slice(0, match.index), after = ownClause.slice(match.index + match[0].length);
   const negated=/(?:안|별로)\s*$/.test(before) || /^(?:하(?:지|진)|하지는|하지도)\s*않|^(?:했던|던|다는)?\s*(?:건|게|것은|건지)?\s*아니|^감?이?\s*(?:없|사라)/.test(after);
   const reported=/^(?:대|대요|다고|다는|다며|어한다고)|^[어다]?고\s*(?:말|했|하)/.test(after);
   if (negated || reported) continue;
   hits.push({key, index:match.index});
 }
 if (hits.length>1 && /기도\s*(?:하고|했)|면서도|동시에|한편으론|반반/.test(ownClause)) return 'mixed';
 hits.sort((a,b)=>b.index-a.index);
 return hits[0]?.key || '';
}

const asksForFeeling = /어떤 (?:기분|마음)|기분이 제일 먼저|마음(?:은|이)? (?:어땠|어때|뭐라고)|그때 어땠어/;
const missedPresentation = /망(?:쳤|졌|했)|망친 것 같|말아먹|잘\s*못했|생각처럼 안|실수했|엉망/;
const mentionedBefore = /(?:방금|아까|이미|좀\s*전에)?\s*(?:말|얘기|이야기)했(?:잖|는데 또)|(?:아까|방금|이미)\s*.{0,12}(?:말|얘기)했|왜\s*(?:또|자꾸)\s*(?:물어|묻)/;
const toldSomeoneElse = /(?:친구|선생님|동생|엄마|아빠)(?:한테|에게|께|가|이|께서)\s*.{0,16}(?:말|얘기)했/;
const presentationReplies = new Set(['presentation','presentationMiss','speechStumble','presentationWorry','presentationAnxiety','blankDuringTalk']);
const changingSubject = /다른 (?:얘기|이야기|일인데)|딴 (?:얘기|이야기)|그건 그렇고/;

function guidedReply(topic, messages) {
 // Keep the actual question alongside the student's answer, including when
 // switching from a live AI conversation to the prepared dialogue.
 const turns=[];
 let lastReply=topic.question;
 for(const message of messages) {
   if(!message.role || message.role==='user') turns.push({text:message.text});
   else if(message.role==='assistant') {
     if(turns.length) turns.at(-1).reply=message.text;
     else lastReply=message.text;
   }
 }

 const lines=voiceLines(topic), used=new Set();
 let listening=false, lastKey='', lastFeeling='';
 let feelingAsked=asksForFeeling.test(lastReply);
 for (const [index,turn] of turns.entries()) {
   const text=String(turn.text||'').trim(), count=index+1;
   if(changingSubject.test(text)) { feelingAsked=false; lastKey=''; lastFeeling=''; }
   const correcting=count>1 && mentionedBefore.test(text) && !toldSomeoneElse.test(text);
   // “불안했다고 방금 말했잖아” quotes the student's own earlier words.
   const directText=correcting ? text.replace(/(?:다|라)고\s*(?:(?:방금|아까|이미)\s*)?(?:말|얘기)했.*$/, '어') : text;
   const feeling=namedFeeling(directText);
   let key;
   if (count>=10 || endRequest.test(text)) key='finish';
   else if (correcting) key=(feeling || lastFeeling)==='anxious'?'repairAnxiety':'repair';
   else if (listenRequest.test(text)) { listening=true; key='listen'; }
   else {
     const resume=listening && resumeRequest.test(text);
     if (resume) listening=false;
     if (listening) key=lastKey==='takeTime'?'listening':'takeTime';
     else {
       const candidates=[];
       // Only connect to the preceding event when this is a short continuation.
       // A newly mentioned event takes priority over earlier context.
       const brief=/^(?:(?:응|어|그때|사실|나는|난|진짜|조금|좀|너무|엄청|많이)[, ]*)*(?:서운했|서운해|섭섭했|섭섭해|고마웠|고마워|고맙더라)[가-힣]{0,3}[.!?~ ]*$/.test(text);
       if (feeling==='hurt' && (leftOut.test(text) || (brief && lastKey==='leftOut'))) candidates.push('leftOutHurt');
       if (feeling==='grateful' && (kindAct.test(text) || (brief && lastKey==='thankfulAct'))) candidates.push('gratitudeAfterHelp');
       if (resume) candidates.push('turn2','turn4','turn5');
       if ((lastKey==='presentationWorry' || schoolTalk.test(text)) && /(?:말|대사|할 말).*(?:생각|기억).*안.*날까|말이\s*(?:안\s*나올까|막힐까)/.test(text)) candidates.push('blankDuringTalk');
       const presentationHere=schoolTalk.test(text);
       const shortFeeling=feeling && !/(?:에서|때문|인데|해서|하니까|얘기|친구|집에서|축구|시험|숙제)/.test(text) && text.length<=24;
       const aboutPresentation=presentationHere || (shortFeeling && presentationReplies.has(lastKey));
       if (feeling==='anxious' && aboutPresentation && !/(?:내일|앞두고|할 텐데|하기 전)/.test(text) && lastKey!=='presentationWorry') candidates.push('presentationAnxiety');
       if ((feeling==='worried' || /(?:망칠|틀릴|못할)까\s*봐/.test(text)) && presentationHere) candidates.push('presentationWorry');
       if (feeling) candidates.push(feeling);
       if (/무슨 말을 해야 할지 모르|잘\s*모르겠|^모르겠|말이 안 나|마음.*모르겠/.test(text)) candidates.push('unsure','skip');
       if (!feeling) {
         if (/^(?:아니[, .]|그런 (?:뜻|마음|기분).*아니)|(?:건|게) 아니/.test(text)) candidates.push('newFeeling');
         if (leftOut.test(text)) candidates.push('leftOut');
         if (/내\s*잘못.*아닌데.*혼/.test(text)) candidates.push('blamed');
         if (/(?:내|나의)\s*(?:말|얘기|이야기).*안\s*들어|내\s*말.*끊/.test(text)) candidates.push('unheard');
         if (kindAct.test(text)) candidates.push('thankfulAct');
         if (/손에\s*땀|심장.*(?:쿵|두근)|가슴.*두근/.test(text)) candidates.push('body');
         if (/그냥\s*(?:그래|평범)|별일\s*없/.test(text)) candidates.push('ordinary');
         if (/축구/.test(text)) candidates.push('football');
         if (/급식/.test(text)) candidates.push('lunch');
         if ((presentationHere || presentationReplies.has(lastKey)) && /말(?:이|을)?\s*(?:꼬|더듬|잊|버벅)|머리(?:가)?\s*하얘/.test(text)) candidates.push('speechStumble');
         if (presentationHere && missedPresentation.test(text)) candidates.push('presentationMiss');
         if (presentationHere) candidates.push('presentation');
       }
       if (count===1) candidates.push('followup');
       // After naming a feeling, give it room before asking anything else.
       if (feeling && (feeling===lastFeeling || used.has(feeling))) candidates.push('turn7','turn3');
       if (lastKey==='unsure') candidates.push('skip');
       if (lastFeeling) candidates.push('afterFeeling');
       if (asksForFeeling.test(lastReply)) candidates.push('acknowledgeAnswer');
       if (count>=5) candidates.push('turn9');
       candidates.push('turn2','reflectLater','turn4','turn7','turn6','closeWarm');
       // Changing the wording still repeats a question if it asks for the same
       // feeling. An explicit invitation to ask again reopens that option.
       key=candidates.find(k=>lines[k] && !used.has(k) && (resume || !feelingAsked || !asksForFeeling.test(lines[k]))) || 'closeWarm';
     }
   }
   const actualKey=turn.reply ? Object.keys(lines).find(k=>lines[k]===turn.reply) : key;
   lastReply=turn.reply || lines[key];
   if(actualKey) used.add(actualKey);
   feelingAsked ||= asksForFeeling.test(lastReply);
   lastKey=actualKey || '';
   lastFeeling=feeling;
 }
 return lastReply;
}

const initialData=()=>({version:2,students:[],notes:[],reviewed:[],checkins:[],acknowledged:[],className:'',teacher:'',notifications:[],records:{version:1,events:[],reflections:[],observations:[],behaviorDrafts:[],monthlyTarget:2}});
window.ClassGyeolData={days,dates:dates.map(d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`),weekdays,topics,voiceLines,guidedReply,signals:[],relationships:[],initialData};
})();
