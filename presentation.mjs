import {el,picture} from './ui.mjs';
import {localText} from './content.mjs';
import {nextWord} from './random.mjs';
import {pair} from './world.mjs';
import {updateBattleHealth} from './ipad-battle.mjs';
import {throwCaptureCard} from './capture-effect.mjs';
import {battleMotion,motionFrames} from './battle-motion.mjs';

const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const catalogCache=new WeakMap(),frameCache=new WeakMap();
const attached=node=>()=>node.isConnected;

function framesFor(assets,descriptor){
  let cache=frameCache.get(assets);
  if(!cache){cache=new WeakMap();frameCache.set(assets,cache);}
  if(!cache.has(descriptor))cache.set(descriptor,assets.sequence(descriptor));
  return cache.get(descriptor);
}
function positionEffect(node,host,offset){
  const [x,y]=offset?pair(offset):[.5,.5];
  const portrait=host.querySelector(':scope > img.ipad-sprite');
  const centerY=host.classList.contains('ipad-fighter') && portrait ?
    parseFloat(portrait.style.top)+parseFloat(portrait.style.height)/2 : host.clientHeight/2;
  node.style.left=(host.clientWidth*x)+'px';
  node.style.top=(centerY+host.clientHeight*(.5-y))+'px';
  host.append(node);
}
async function animation(host,descriptor,assets,name){
  if(!descriptor)return;
  const frames=await framesFor(assets,descriptor);
  if(!frames.length || !host.isConnected)return;
  const canvas=el('canvas',null,'battle-fx'),ctx=canvas.getContext('2d');
  canvas.dataset.animation=name;
  positionEffect(canvas,host,descriptor.offset);
  const fps=Number(descriptor.fps || 24);
  let last=-1;
  try{
    await motionFrames(frames.length/fps,progress=>{
      const i=Math.min(frames.length-1,Math.floor(progress*frames.length));
      if(i===last)return;
      last=i;
      const frame=frames[i],[x,y,w,h]=frame.rect,[left,top]=frame.trim;
      [canvas.width,canvas.height]=frame.size;
      if(frame.rotated){ctx.translate(left,top+h);ctx.rotate(-Math.PI/2);ctx.drawImage(frame.image,x,y,h,w,0,0,h,w);}
      else ctx.drawImage(frame.image,x,y,w,h,left,top,w,h);
    },attached(canvas));
  }finally{canvas.remove();}
}

async function particle(host,filename,v,random){
  const p=await v.c.archive.readPlist(filename),art=await v.assets.artwork(p.textureFileName);
  if(!art || !host.isConnected)return;
  const canvas=el('canvas',null,'battle-fx');canvas.width=1024;canvas.height=768;
  positionEffect(canvas,host);canvas.dataset.particles=filename;
  const ctx=canvas.getContext('2d'),colors=[];
  for(let i=0;i<16;i++){
    const texture=document.createElement('canvas');texture.width=art.width;texture.height=art.height;
    const c=texture.getContext('2d');c.drawImage(art.image,0,0);
    c.globalCompositeOperation='source-atop';
    const rgb=['Red','Green','Blue'].map(ch=>Math.round(255*((p['startColor'+ch]??1)*(1-i/15)+(p['finishColor'+ch]??1)*i/15)));
    c.fillStyle='rgb('+rgb.join(',')+')';c.fillRect(0,0,texture.width,texture.height);colors.push(texture);
  }
  const variance=(base,range)=>Number(base||0)+(random()*2-1)*Number(range||0);
  const life=Math.max(0,p.particleLifespan),duration=p.duration>0?p.duration:Math.max(life,.5);
  const count=p.maxParticles,rate=life>0?count/life:count/duration;
  const dots=Array.from({length:Math.min(count,Math.ceil(duration*rate))},(_,i)=>{
    const angle=variance(p.angle,p.angleVariance)*Math.PI/180,speed=variance(p.speed,p.speedVariance);
    const startSize=variance(p.startParticleSize,p.startParticleSizeVariance);
    return {start:i/rate,life:Math.max(.01,variance(life,p.particleLifespanVariance)),
      x:512+variance(0,p.sourcePositionVariancex),y:384-variance(0,p.sourcePositionVariancey),
      vx:Math.cos(angle)*speed,vy:-Math.sin(angle)*speed,startSize,
      endSize:p.finishParticleSize<0?startSize:variance(p.finishParticleSize,p.finishParticleSizeVariance)};
  });
  const end=Math.max(duration,...dots.map(d=>d.start+d.life));
  try{
    await motionFrames(end,progress=>{
      ctx.clearRect(0,0,1024,768);ctx.globalCompositeOperation=Number(p.blendFuncDestination)===1?'lighter':'source-over';
      for(const d of dots){
        const dt=progress*end-d.start,t=dt/d.life;
        if(t<0 || t>=1)continue;
        const size=Math.max(1,d.startSize+(d.endSize-d.startSize)*t);
        ctx.globalAlpha=Math.max(0,Math.min(1,(p.startColorAlpha??1)*(1-t)+(p.finishColorAlpha??0)*t));
        ctx.drawImage(colors[Math.round(t*15)],d.x+dt*d.vx+(p.gravityx||0)*dt*dt/2-size/2,
          d.y+dt*d.vy-(p.gravityy||0)*dt*dt/2-size/2,size,size);
      }
    },attached(canvas));
  }finally{canvas.remove();}
}

async function floatingText(host,text,cls=''){
  const label=el('span',text,'ipad-damage '+cls);host.append(label);
  try{
    await motionFrames(1.5,p=>{
      label.style.transform='translateY('+(-45*p)+'px)';
      label.style.opacity=String(Math.min(1,(1-p)*6));
    },attached(label));
  }finally{label.remove();}
}
async function shake(node,duration=1,amplitude=5){
  try{
    await motionFrames(duration,p=>{
      const wave=Math.sin(p*Math.PI*16);
      node.style.translate=(wave*amplitude)+'px '+(-wave*amplitude/2)+'px';
    },attached(node));
  }finally{node.style.translate='';}
}
async function attackPose(host,friendly){
  const img=host?.querySelector(':scope > img.ipad-sprite');
  if(!img)return;
  img.classList.add('ipad-attacking');
  try{
    await motionFrames(friendly?1.5:.5,p=>{
      const pulse=p===0 || p===1?0:Math.pow(2,-Math.abs(2*p-1)*10);
      img.style.scale=String(1+(friendly?1.5:.5)*pulse);
    },attached(img));
  }finally{img.style.scale='';img.classList.remove('ipad-attacking');}
}
async function defeat(host){
  const img=host.querySelector(':scope > img.ipad-sprite');
  if(!img)return;
  await shake(img,.3,6);
  await motionFrames(.75,p=>{img.style.opacity=String(1-p);},attached(img));
}
async function mother(host,builder,v){
  const img=await picture(v.assets,builder.spriteFile,'','battle-fx');
  if(!img)return;
  positionEffect(img,host);img.style.transformOrigin='center bottom';
  try{
    await motionFrames(1.7,p=>{
      const enter=Math.min(1,p/.42),leave=Math.max(0,(p-.66)/.34);
      img.style.transform='translate(-50%,-50%) translateY('+(1-enter+leave)*768+'px) scale('+(1+.2*enter)+')';
      img.style.opacity=p>.42 && p<.66?String(.5+.5*Math.abs(Math.cos((p-.42)*40))):'1';
    },attached(img));
  }finally{img.remove();}
}

export async function playBattleEffects(area,v,previous,next,command,sound){
  const field=area?.querySelector('.ipad-battle') || area?.querySelector('.hc-field');
  if(!field || !next || !previous)return;
  const hostFor=id=>[...field.querySelectorAll('[data-waiting-for],[data-combatant]')].find(n=>n.dataset.waitingFor===id)
    || [...field.querySelectorAll('[data-combatant]')].find(n=>n.dataset.combatant===id);
  if(command.kind==='capture'){
    field.classList.add('ipad-resolving','ipad-capturing');
    const member=next.state.combatants.find(m=>m.id===command.targetId),target=hostFor(command.targetId);
    if(member && target)await throwCaptureCard(v,field,target,command.card,!!member.captured,sound,reduced());
    return;
  }
  if(command.kind==='summon')sound('energypower.m4a');
  if(command.kind!=='skill')return;
  if(!catalogCache.has(v.c))catalogCache.set(v.c,Promise.all(['Animations','MeleeAttacks'].map(s=>v.c.archive.readPlist(s+'.plist'))));
  const [animations,attacks]=await catalogCache.get(v.c);
  const plan=battleMotion(v.c,previous,next,command,animations,attacks);
  if(!plan)return;
  if(plan.sound)sound(plan.sound);
  if(reduced()){if(plan.meleeSound && !plan.sound)sound(plan.meleeSound);return;}
  // From touch release to the waiting formation in the tutorial iPad replay.
  await Promise.all([pause(150),...plan.tracks.filter(t=>t.descriptor).map(t=>framesFor(v.assets,t.descriptor))]);
  if(!field.isConnected)return;
  field.classList.add('ipad-resolving');
  const visualSeed={seed:v.g.seed},random=()=>nextWord(visualSeed)/4294967296;
  const actorHost=hostFor(plan.actor.id);
  const jobs=[attackPose(actorHost,plan.actor.side==='player')];
  async function after(delay,draw){if(delay>0)await pause(delay*1000);if(field.isConnected)await draw();}
  for(const {host:id,delay,builder:b,descriptor,textKey} of plan.tracks){
    const host=id==null?field:hostFor(id);
    if(!host)continue;
    jobs.push(after(delay,()=>{
      if(textKey)return floatingText(host,localText(v.c,v.g.story,textKey),'ipad-status-text');
      if(b.class==='AnimationEffectBuilder')return animation(host,descriptor,v.assets,b.animationName);
      if(b.class==='ParticleEffectBuilder')return particle(host,b.file,v,random);
      if(b.class==='MotherEffectBuilder')return mother(host,b,v);
      if(b.class==='ShakeScreenEffectBuilder')return shake(field);
    }));
  }
  if(plan.meleeSound && !plan.sound)jobs.push(after(plan.targets[0]?.delay??0,()=>sound(plan.meleeSound)));
  for(const {id,after:member,delta,delay,defeated} of plan.targets){
    jobs.push(after(delay,async()=>{
      updateBattleHealth(field,[member]);
      const host=hostFor(id);
      if(!host)return;
      const result=[];
      if(delta)result.push(floatingText(host,(delta>0?'+ ':'− ')+Math.abs(delta),delta>0?'ipad-heal':''));
      if(delta>0)result.push(particle(host,'HealParticles.plist',v,random));
      if(defeated)result.push(defeat(host));
      await Promise.all(result);
    }));
  }
  await Promise.all(jobs);
}

export async function sceneFade(frame,entering,seconds){
  if(!frame || reduced())return;
  const layer=el('div',null,'scene-shade');frame.append(layer);
  try{await motionFrames(seconds,p=>{layer.style.opacity=String(entering?1-p:p);},attached(layer));}
  finally{if(entering)layer.remove();}
  return layer;
}
export async function playStoryEffects(root,cues,context,sound,music,placeScene){
  for(const cue of cues){
    const frame=root.querySelector('.ipad-frame') || root;
    if(cue.type==='Sound'&&cue.sound)sound(cue.sound);
    if(cue.type==='Music'&&cue.blockMusic)await music(null);
    if(cue.type==='PlaceScene'&&placeScene)await placeScene(cue);
    if(cue.type==='ShowBackground'&&cue.file&&context.showBackground)await context.showBackground(frame,cue);
    if(cue.type==='Wait'&&!reduced())await pause(Math.max(0,Number(cue.duration)||0)*1000);
    // The original schedules the shake on the running scene and immediately advances the dialogue.
    if(cue.type==='Shake'&&!reduced())void shake(root,2,5);
    if(cue.type==='ScreenColorLayer'&&!reduced()){
      const layer=el('div',null,'scene-shade');
      layer.style.backgroundColor=cue.color || '#000';frame.append(layer);
      const duration=Number(cue.length);
      if(cue.newScene && frame.classList.contains('ipad-frame'))frame.replaceChildren(layer);
      try{
        if(duration>0){
          await motionFrames(duration,p=>{
            const t=p*duration;
            const edge=Math.min(.5,duration/2),fadeAt=Math.max(edge,duration-1);
            layer.style.opacity=String(Math.min(1,t/edge,Math.max(0,1-(t-fadeAt)/edge)));
          },attached(layer));
        }else{
          layer.style.pointerEvents='auto';layer.tabIndex=0;
          await motionFrames(.5,p=>{layer.style.opacity=String(p);},attached(layer));
          await new Promise(resolve=>{layer.onclick=resolve;layer.onkeydown=e=>{if(e.key==='Enter'||e.key===' ')resolve();};layer.focus();});
        }
      }finally{layer.remove();}
    }
    if(cue.type==='Plot'){
      const layer=el('div',null,'plot-screen'),label=el('p',localText(context.c,context.g.story,cue.textLocalizationkey));
      const img=await picture(context.assets,cue.image,'','scene-bg');
      if(img)layer.append(img);
      const done=el('button',context.t('Weiter','Continue'),'primary');
      layer.append(label,done);root.append(layer);
      if(cue.music)await music(cue.music+'.mp3');
      await new Promise(resolve=>{done.onclick=resolve;done.focus();});
      layer.remove();
    }
  }
}
