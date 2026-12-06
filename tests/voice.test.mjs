import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const root = new URL('../public/classgyeol/', import.meta.url);
const source = path => readFileSync(new URL(path, root), 'utf8');
function browser(globals = {}) {
  const window = { URL, Intl, Date, AbortController, console, setTimeout, clearTimeout,
    document: { currentScript: { src: new URL('voice.js', 'https://classroom.example/').href } },
    fetch() { throw Error('unexpected request'); }, ...globals };
  window.window = window;
  vm.runInNewContext(source('data.js'), window);
  vm.runInNewContext(source('voice.js'), window);
  return window;
}

test('every guided reply and character greeting has a bundled Korean voice clip', () => {
  const { topics, voiceLines, guidedReply } = browser().ClassGyeolData;
  for (const topic of topics) {
    const lines = voiceLines(topic);
    const testTurns = ['축구했어','급식 먹었어','발표했어','그냥 들어 줘','속상했어','뿌듯해','그만할래','모르겠어','나만 빼고 놀았어','떨려'];
    for (const text of testTurns) assert.ok(Object.values(lines).includes(guidedReply(topic, [{ text }])));
    for (let n = 1; n <= 10; n++) {
      assert.ok(Object.values(lines).includes(guidedReply(topic, Array(n).fill({ text: '오늘 있었던 일이야' }))));
    }
    for (const key of Object.keys(lines)) {
      const file = new URL('assets/voices/' + topic.id + '/' + key + '.mp3', root);
      assert.ok(statSync(file).size > 2000, file.pathname);
    }
  }
});

test('listening preference wins over emotion and topic matches', () => {
  const { topics, guidedReply, voiceLines } = browser().ClassGyeolData;
  const topic = topics[0], lines = voiceLines(topic);
  assert.equal(guidedReply(topic, [{text:'축구하다 속상했어'}]), lines.upset);
  assert.equal(guidedReply(topic, [{text:'그냥 들어 줘'},{text:'축구하다 속상했어'}]), lines.takeTime);
});

test('stopping before microphone permission resolves releases the late track', async () => {
  let grant, released = 0, closed = 0;
  const mediaDevices = {getUserMedia: () => new Promise(resolve => { grant = resolve; })};
  const window = browser({ isSecureContext: true, navigator:{mediaDevices}, AudioWorkletNode:class {},
    AudioContext:class {resume() {return Promise.resolve();} close() {closed++; return Promise.resolve();}} });
  const voice = window.ClassGyeolVoice.create({ai:{state:{voice:false},stopSpeaking(){}},onChange(){},onTurn(){assert.fail();}});
  const pending = voice.start('hamster','콩이','안녕');
  voice.stop();
  grant({getTracks: () => [{stop() {released++;}}]});
  await pending;
  assert.equal(voice.phase,'off');
  assert.equal(released,1);
  assert.equal(closed,1);
});

test('preview never opens a microphone and cannot play a stale ending after being stopped', async () => {
  let player, closed = 0, completed = 0;
  const window = browser({ Audio:class {constructor(url) {this.src=url;player=this;} play(){return Promise.resolve();} pause(){closed++;}} });
  const voice=window.ClassGyeolVoice.create({ai:{state:{voice:false}},onChange(){},onTurn(){}});
  await voice.preview('hamster',window.ClassGyeolData.topics[0].question,()=>{completed++;});
  assert.match(player.src,/voices\/hamster\/opening\.mp3/);
  const end=player.onended;
  voice.stopPreview(); end();
  assert.equal(completed,0);
  assert.equal(closed,1);
});

test('guided friends connect the next feeling to the event and accept a different interpretation', () => {
  const { topics, guidedReply, voiceLines } = browser().ClassGyeolData;
  const topic = topics.find(t => t.id === 'elephant'), lines = voiceLines(topic);
  const reply = (...texts) => guidedReply(topic, texts.map(text => ({ text })));
  assert.equal(reply('친구들이 나만 빼고 놀았어'), lines.leftOut);
  assert.equal(reply('친구들이 나만 빼고 놀았어', '좀 서운했어'), lines.leftOutHurt);
  assert.equal(reply('친구들이 나만 빼고 놀았어', '아니, 난 혼자라 편했어'), lines.comfortable);
  assert.equal(reply('친구가 나를 기다려 줬어', '고마웠어'), lines.gratitudeAfterHelp);
  assert.equal(reply('친구가 나를 기다려 줬어', '누나한테 고마웠어'), lines.grateful);
  assert.equal(reply('발표가 걱정돼', '내 차례에 말이 생각 안 날까 봐'), lines.blankDuringTalk);
  assert.equal(reply('기쁘기도 하고 떨리기도 해'), lines.mixed);
  assert.notEqual(reply('친구가 서운했대'), lines.hurt);
  assert.notEqual(reply('나는 안 서운했어'), lines.hurt);
  assert.notEqual(reply('친구가 속상해'), lines.upset);
  assert.equal(reply('친구가 속상했대 근데 난 뿌듯했어'), lines.proud);
});

test('ordinary conversation stays brief and saves listening-only replies for an explicit request', () => {
  const { topics, guidedReply, voiceLines } = browser().ClassGyeolData;
  const topic = topics[0], lines = voiceLines(topic);
  const turns=[];
  for (let i=0;i<9;i++) {
    turns.push({text:'이어서 한마디 더 할래'});
    const text=guidedReply(topic,turns);
    assert.notEqual(text,lines.listening);
    assert.notEqual(text,lines.takeTime);
  }
  assert.notEqual(guidedReply(topic,[{text:'친구가 그냥 들어 줬어'}]),lines.listen);
  assert.match(guidedReply(topic,[{text:'그냥 들어 줘'},{text:'이제 물어봐'}]),/\?/);
  for (const [key, text] of Object.entries(lines)) {
    if (key==='voiceHelp') continue;
    assert.ok([...new Intl.Segmenter('ko',{granularity:'sentence'}).segment(text)].length<=2,key);
    assert.ok((text.match(/\?/g)||[]).length<=1,key);
  }
});

test('the presentation transcript keeps the event, tentative anxiety and correction across turns', () => {
  const { topics, guidedReply, voiceLines }=browser().ClassGyeolData;
  for(const topic of topics) {
    const lines=voiceLines(topic), chat=[{role:'assistant',text:topic.question}];
    for(const [text,key] of [
      ['오늘 발표했는데 발표를 망졌어','presentationMiss'],
      ['불안했던 거 같은데?','presentationAnxiety'],
      ['불안했다고 방금 말했잖아','repairAnxiety']
    ]) {
      chat.push({role:'user',text});
      assert.equal(guidedReply(topic,chat),lines[key]);
      chat.push({role:'assistant',text:lines[key]});
    }
  }
});

test('guided mode uses the question actually shown and does not turn every correction into anxiety', () => {
  const {topics,guidedReply,voiceLines}=browser().ClassGyeolData;
  const topic=topics[1],lines=voiceLines(topic);
  const chat=[
    {role:'user',text:'오늘 있었던 일이야'},
    {role:'assistant',text:'그때 어떤 기분이 들었어?'}
  ];
  assert.equal(guidedReply(topic,[...chat,{role:'user',text:'뭐랄까, 묘했달까?'}]),lines.acknowledgeAnswer);
  assert.equal(guidedReply(topic,[...chat,{role:'user',text:'창피했던 거 같아'}]),lines.embarrassed);
  assert.equal(guidedReply(topic,[...chat,{role:'user',text:'그 얘기 방금 말했잖아'}]),lines.repair);
  for(const text of ['별로 불안하지 않았어','친구가 불안했대','불안한 건 아니야']) {
    assert.notEqual(guidedReply(topic,[...chat,{role:'user',text}]),lines.anxious);
  }
  assert.equal(guidedReply(topic,[{text:'내일 발표를 망칠까 봐 걱정돼'}]),lines.presentationWorry);
  assert.notEqual(guidedReply(topic,[{text:'나 발표했어'},{text:'시험 때문에 불안해'}]),lines.presentationAnxiety);
});
