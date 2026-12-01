import { el,picture } from './ui.mjs';
import { localText } from './content.mjs';
import {nextWord} from './random.mjs';
import {updateBattleHealth} from './ipad-battle.mjs';

const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const catalogCache=new WeakMap();
const frameCache=new WeakMap();

function animationLevel(table,level){
  if(!table)return null;
  const keys=Object.keys(table).map(Number).filter(Number.isFinite).sort((a,b)=>a-b);
  return table[keys.filter(n=>n<=level).at(-1) ?? keys[0]];
}
async function animation(host,descriptor,assets){
  if(!descriptor?.spritesheets?.length)return;
  let cache=frameCache.get(assets);
  if(!cache){cache=new WeakMap();frameCache.set(assets,cache);}
  if(!cache.has(descriptor))cache.set(descriptor,assets.sequence(descriptor));
  const frames=await cache.get(descriptor);
  if(!frames.length || !host.isConnected)return;
  const canvas=el('canvas',null,'battle-fx'),ctx=canvas.getContext('2d');
  host.append(canvas);
  const fps=Number(descriptor.fps || 20);
  await new Promise(resolve=>{
    const start=performance.now();
    function render(now){
      const frame=frames[Math.floor((now-start)*fps/1000)];
      if(!canvas.isConnected || !frame){resolve();return;}
      const [x,y,w,h]=frame.rect,[left,top]=frame.trim;
      [canvas.width,canvas.height]=frame.size;
      ctx.save();
      if(frame.rotated){ctx.translate(left,top+h);ctx.rotate(-Math.PI/2);ctx.drawImage(frame.image,x,y,h,w,0,0,h,w);}
      else ctx.drawImage(frame.image,x,y,w,h,left,top,w,h);
      ctx.restore();
      requestAnimationFrame(render);
    }
    render(start);
  });
  canvas.remove();
}

async function particle(host,filename,v,random){
  const p=await v.c.archive.readPlist(filename),art=await v.assets.artwork(p.textureFileName);
  if(!art || !host.isConnected)return;
  const canvas=el('canvas',null,'battle-fx');canvas.width=320;canvas.height=240;host.append(canvas);
  const ctx=canvas.getContext('2d'),life=Math.max(.08,p.particleLifespan || .5);
  const duration=p.duration>0 ? p.duration : life;
  const variance=(base,range)=>Number(base || 0)+(random()*2-1)*Number(range || 0);
  const dots=Array.from({length:Math.min(100,p.maxParticles || 30)},()=>{
    const angle=variance(p.angle,p.angleVariance)*Math.PI/180,speed=variance(p.speed,p.speedVariance);
    return {start:random()*duration,life:Math.max(.05,variance(life,p.particleLifespanVariance)),
      x:160+variance(0,p.sourcePositionVariancex),y:120-variance(0,p.sourcePositionVariancey),
      vx:Math.cos(angle)*speed,vy:-Math.sin(angle)*speed};
  });
  await new Promise(resolve=>{
    const start=performance.now();
    function render(now){
      const elapsed=(now-start)/1000;
      if(!canvas.isConnected || elapsed>duration+Math.max(...dots.map(d=>d.life))){resolve();return;}
      ctx.clearRect(0,0,320,240);ctx.globalCompositeOperation=Number(p.blendFuncDestination)===1?'lighter':'source-over';
      for(const d of dots){
        const dt=elapsed-d.start,ratio=dt/d.life;
        if(ratio<0 || ratio>1)continue;
        const size=Math.max(1,p.startParticleSize+(Math.max(0,p.finishParticleSize)-p.startParticleSize)*ratio);
        const x=d.x+dt*d.vx+(p.gravityx || 0)*dt*dt/2,y=d.y+dt*d.vy-(p.gravityy || 0)*dt*dt/2;
        ctx.globalAlpha=Math.max(0,Math.min(1,(p.startColorAlpha ?? 1)*(1-ratio)+(p.finishColorAlpha || 0)*ratio));
        ctx.drawImage(art.image,x-size/2,y-size/2,size,size);
      }
      requestAnimationFrame(render);
    }
    render(start);
  });
  canvas.remove();
}

export async function playBattleEffects(area,v,previous,next,command,sound){
  const field=area?.querySelector('.ipad-battle') || area?.querySelector('.hc-field');
  if(!field || !next || !previous)return;
  const oldSequence=previous.state.eventSequence ?? previous.state.events.length;
  const events=next.state.events.filter(e=>e.sequence>=oldSequence);
  const actor=previous.state.combatants.find(m=>m.id===previous.state.actorId);
  const performed=events.find(e=>e.abilityType);
  const move=v.c.combat.monsters.get(actor?.monsterId)?.skills.find(skill=>skill.slot===(performed?.skillSlot ?? command.slot));
  const ability=v.c.combat.catalog.abilities[performed?.abilityType ?? move?.type];
  if(command.kind==='summon')sound('energypower.m4a');
  if(!ability&&!['capture','summon'].includes(command.kind))return;
  if(!catalogCache.has(v.c))catalogCache.set(v.c,Promise.all(['Animations','MeleeAttacks'].map(s=>v.c.archive.readPlist(s+'.plist'))));
  const [animations,attacks]=await catalogCache.get(v.c);
  const args=move?.arguments ?? {},level=Number(args.effectLevel ?? ability?.effectLevel ?? 1);
  const data=args.eventData ?? ability?.eventData ?? {};
  const hit=events.find(e=>e.attackType),attackType=hit?.attackType || args.commonComponentArguments?.attackType;
  const melee=attacks[attackType];
  const sfx=animationLevel(args.soundTable || ability?.soundTable,level) || melee?.soundFile;
  if(sfx)sound(sfx);
  if(reduced())return;
  const hostFor=id=>[...field.querySelectorAll('[data-combatant]')].find(card=>card.dataset.combatant===id);
  const jobs=[];
  const visualSeed={seed:v.g.seed},random=()=>nextWord(visualSeed)/4294967296;
  field.classList.add('ipad-resolving');
  updateBattleHealth(field,next.state.combatants);
  function drawEffect(host,builder){
    if(!host || !builder)return;
    if(builder.class==='AnimationEffectBuilder')jobs.push(animation(host,animationLevel(animations[builder.animationName],level),v.assets));
    else if(builder.class==='ParticleEffectBuilder')jobs.push(particle(host,builder.file,v,random));
    else if(builder.class==='ShakeScreenEffectBuilder')jobs.push(shake(field));
    else if(builder.class==='ImageEffectBuilder' || builder.class==='MotherEffectBuilder')jobs.push((async()=>{
      const img=await picture(v.assets,builder.spriteframe || builder.spriteFile,'','battle-fx');
      if(img){host.append(img);await pause((Number(builder.length)||.5)*1000);img.remove();}
    })());
  }
  for(const b of data.sourceEventData?.effectBuilders || [])drawEffect(hostFor(actor?.id),b);
  for(const b of data.sourceEventData?.globalEffectBuilders || [])drawEffect(field,b);
  const ids=new Set(events.filter(e=>e.actorId===actor?.id && e.targetId).map(e=>e.targetId));
  for(const id of command.targetIds || (command.targetId?[command.targetId]:[]))ids.add(id);
  for(const id of ids){
    const host=hostFor(id);if(!host)continue;
    const hpBefore=previous.state.combatants.find(m=>m.id===id)?.hp;
    const hpAfter=next.state.combatants.find(m=>m.id===id)?.hp;
    if(field.classList.contains('ipad-battle') && hpAfter<hpBefore){
      const amount=el('span','− '+(hpBefore-hpAfter),'ipad-damage');host.append(amount);
      jobs.push(pause(1050).then(()=>amount.remove()));
    }
    const side=previous.state.combatants.find(m=>m.id===id)?.side;
    const target=side===actor?.side ? data.friendlyTargetEventData : data.enemyTargetEventData;
    const builders=target?.effectBuilders || [];
    for(const b of builders)drawEffect(host,b);
    if(!builders.length&&melee?.effectData?.animationName)drawEffect(host,{class:'AnimationEffectBuilder',...melee.effectData});
    if(!builders.length&&!melee)jobs.push(host.animate([{filter:'brightness(1)'},{filter:'brightness(1.7)'},{filter:'brightness(1)'}],{duration:225}).finished);
    if(command.kind==='capture')jobs.push((async()=>{
      const symbol=await picture(v.assets,['Card.png','CardSilver.png','CardGold.png'][command.card-1],'','capture-fx','InventoryItemFrames');
      if(symbol){host.append(symbol);await symbol.animate([{transform:'translate(-120%,40%) rotate(-24deg)'},{transform:'translate(0,0)'}],{duration:360}).finished;symbol.remove();}
    })());
  }
  await Promise.allSettled(jobs);
}
function shake(area){
  return area.animate([{transform:'translate(0)'},{transform:'translate(-4px,2px)'},{transform:'translate(4px,-2px)'},{transform:'translate(0)'}],{duration:180,iterations:2}).finished;
}
export async function playStoryEffects(root,cues,context,sound,music){
  for(const cue of cues){
    if(cue.type==='Sound'&&cue.sound)sound(cue.sound);
    if(cue.type==='Music'&&cue.blockMusic)await music(null);
    if(cue.type==='Wait'&&!reduced())await pause(Math.max(0,Number(cue.duration)||0)*1000);
    if(cue.type==='Shake'&&!reduced())await shake(root);
    if(cue.type==='ScreenColorLayer'&&!reduced()){
      const layer=el('div',null,'screen-wash');
      layer.style.backgroundColor=cue.color || '#000';root.append(layer);
      await layer.animate([{opacity:.95},{opacity:0}],{duration:1000*(Number(cue.length)||.3)}).finished;
      layer.remove();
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
