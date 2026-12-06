/* The body print has closed eyes. A clipped open-eye print and a separate paw finish each pose. */
(() => {
  const rigs=window.ClassGyeolRigs;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const states=new Map();
  let paused=false;
  try{paused=localStorage.getItem('classgyeol-motion-paused')==='true';}catch{}
  const quiet=()=>paused||reduced.matches||document.hidden;
  const randomGap=()=>2800+Math.random()*3900;

  function art(type) {
    const { eyes, pivot } = rigs[type];
    const path = `./assets/characters/web/${type}`;
    const inset = eyes.map(value => `${value}%`).join(' ');
    return `<span class="character-rig" aria-hidden="true">
      <img class="rig-body" src="${path}-base.webp" alt="" draggable="false">
      <img class="rig-eye" src="${path}.webp" style="clip-path:inset(${inset})" alt="" draggable="false">
      <img class="rig-arm" src="${path}-arm.webp" style="transform-origin:${pivot[0]}% ${pivot[1]}%" alt="" draggable="false">
    </span><span class="character-sparkles" aria-hidden="true"><i>✦</i><i>♥</i><i>✦</i></span>`;
  }

  function html(type='hamster',size=120,interactive=true) {
    if (!Object.hasOwn(rigs, type)) type = 'hamster';
    const tag = interactive ? 'button' : 'span';
    const attributes = interactive
      ? `type="button" data-character-trigger aria-label="${rigs[type].name}에게 인사하기"`
      : 'aria-hidden="true"';
    return `<${tag} class="character" data-character="${type}" style="--character-size:${size}px" ${attributes}>${art(type)}</${tag}>`;
  }

  function animate(state,element,frames,options){
    const a=element.animate(frames,options);state.animations.add(a);
    a.finished.catch(()=>{}).finally(()=>state.animations.delete(a));
    return a;
  }
  function blink(el,duration=220){
    const state=states.get(el);
    if(!state||quiet()||!state.visible||state.blinking)return;
    state.blinking=true;
    const frames=[{opacity:1,offset:0},{opacity:0,offset:.32},{opacity:0,offset:.58},{opacity:1,offset:1}];
    const animations=[...el.querySelectorAll('.rig-eye')].map((eye,i)=>animate(state,eye,frames,{duration,delay:i*8,easing:'ease-in-out'}));
    Promise.allSettled(animations.map(a=>a.finished)).then(()=>{state.blinking=false;});
  }
  function schedule(el,gap=randomGap()){
    const state=states.get(el);if(!state)return;
    clearTimeout(state.timer);
    if(quiet()||!state.visible||!el.isConnected)return;
    state.timer=setTimeout(()=>{
      if(!state.reacting)blink(el);
      schedule(el);
    },gap);
  }
  function stop(state){
    clearTimeout(state.timer);
    state.animations.forEach(a=>a.cancel());state.animations.clear();
    state.element.classList.remove('is-reacting','is-greeting');
    state.blinking=false;
    state.finish?.();
  }
  const observer=new IntersectionObserver(entries=>entries.forEach(entry=>{
    const state=states.get(entry.target);if(!state)return;
    state.visible=entry.isIntersecting;
    if(state.visible)schedule(entry.target,1000+Math.random()*4000);else stop(state);
  }),{threshold:.05});

  function sync(){
    document.documentElement.classList.toggle('motion-paused',paused);
    document.documentElement.classList.toggle('motion-reduced',reduced.matches);
    document.querySelectorAll('[data-motion-toggle]').forEach(button=>{
      button.textContent=reduced.matches?'움직임 줄이기 적용 중':paused?'움직임 켜기':'움직임 쉬기';
      button.setAttribute('aria-pressed',String(paused||reduced.matches));button.disabled=reduced.matches;
    });
    for(const [el,state] of states){if(!el.isConnected){stop(state);observer.unobserve(el);states.delete(el);}}
    document.querySelectorAll('[data-character]').forEach(el=>{
      if (!Object.hasOwn(rigs, el.dataset.character)) return;
      if (!el.querySelector('.character-rig')) el.innerHTML = art(el.dataset.character);
      if(!states.has(el)){
        states.set(el,{element:el,visible:false,animations:new Set(),timer:0,reacting:false,blinking:false});
        observer.observe(el);
      }else if(quiet())stop(states.get(el));else schedule(el);
    });
  }

  async function play(container){
    const el=container?.matches('[data-character]')?container:container?.querySelector('[data-character]');
    if(!el)return;
    if(!states.has(el))sync();
    const state=states.get(el);if(!state||state.reacting)return state?.reacting;
    clearTimeout(state.timer);
    if(quiet()){
      el.classList.add('is-greeting');
      await new Promise(resolve=>setTimeout(resolve,180));el.classList.remove('is-greeting');return;
    }
    let finish;
    const done=new Promise(resolve=>finish=resolve);
    state.reacting=done;state.finish=finish;el.classList.add('is-reacting');
    blink(el,220);
    const [high,low]=rigs[el.dataset.character].wave;
    const wave=animate(state,el.querySelector('.rig-arm'),[
      {transform:'rotate(0deg)',offset:0},
      {transform:`rotate(${high}deg)`,offset:.2},
      {transform:`rotate(${low}deg)`,offset:.36},
      {transform:`rotate(${high}deg)`,offset:.51},
      {transform:`rotate(${low}deg)`,offset:.66},
      {transform:`rotate(${high*.82}deg)`,offset:.8},
      {transform:'rotate(0deg)',offset:1}
    ],{duration:1500,easing:'ease-in-out'});
    wave.finished.catch(()=>{}).finally(finish);
    await done;
    el.classList.remove('is-reacting');state.reacting=false;state.finish=null;
    schedule(el,2000+Math.random()*2800);
  }

  document.addEventListener('click',event=>{
    if(event.target.closest('[data-motion-toggle]')&&!reduced.matches){
      paused=!paused;try{localStorage.setItem('classgyeol-motion-paused',String(paused));}catch{}sync();return;
    }
    if(event.target.closest('[data-greet-all]')){document.querySelectorAll('[data-character]').forEach(play);return;}
    if(event.target.closest('[data-blink-all]')){document.querySelectorAll('[data-character]').forEach(el=>blink(el,260));return;}
    const trigger=event.target.closest('[data-character-trigger]');if(trigger)play(trigger);
  });
  document.addEventListener('visibilitychange',sync);
  reduced.addEventListener('change',sync);
  window.ClassGyeolCharacters={html,play,sync};
  sync();
})();
