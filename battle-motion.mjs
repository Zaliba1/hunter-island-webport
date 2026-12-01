import {abilityActivation} from './lib/engine/abilities.mjs';

// Original ability graphics and sound use the category in braces, not the numerical TU cost.
export function atCategory(table,category){
  if(!table)return null;
  const keys=Object.keys(table).map(Number).filter(Number.isFinite).sort((a,b)=>a-b);
  return table[keys.filter(n=>n<=category).at(-1) ?? keys[0]];
}

export function battleMotion(c,previous,next,command,animations,attacks){
  const actor=previous.state.combatants.find(m=>m.id===previous.state.actorId);
  if(!actor || command.kind!=='skill')return null;
  const first=previous.state.eventSequence ?? previous.state.events.length;
  const events=next.state.events.filter(e=>e.sequence>=first && e.actorId===actor.id);
  const move=c.combat.monsters.get(actor.monsterId)?.skills.find(s=>s.slot===command.slot);
  const ability=c.combat.catalog.abilities[move?.type];
  if(!ability)return null;
  const args=move.arguments ?? {},data=args.eventData ?? ability.eventData ?? {};
  const category=abilityActivation(args.activationLength ?? move.activation,ability.activationLength).tier;
  const melee=attacks[events.find(e=>e.attackType)?.attackType ?? args.commonComponentArguments?.attackType];
  const ids=new Set(command.targetIds ?? []);
  for(const e of events)if(e.targetId)ids.add(e.targetId);
  const sacrificed=events.some(e=>e.kind==='sacrificeCheck' && e.killed);
  if(sacrificed)ids.add(actor.id);
  const tracks=[];
  function track(id,group,extra=[]){
    const effects=[...(group?.effectBuilders ?? []),...extra];
    for(const [host,builders] of [[id,effects],[null,group?.globalEffectBuilders ?? []]]){
      for(const b of builders)tracks.push({host,delay:Number(group?.startDelay ?? 0),builder:b,
        descriptor:atCategory(animations[b.animationName],category)});
    }
    if(group?.statusTextLocalizationKey)tracks.push({host:id,delay:Number(group.startDelay ?? 0),textKey:group.statusTextLocalizationKey});
  }
  track(actor.id,data.sourceEventData);
  const targets=[];
  for(const id of ids){
    const before=previous.state.combatants.find(m=>m.id===id),after=next.state.combatants.find(m=>m.id===id);
    if(!before || !after)continue;
    const friendly=before.side===actor.side,group=friendly?data.friendlyTargetEventData:data.enemyTargetEventData;
    const delta=after.hp-before.hp,extra=[];
    if(!friendly && delta<0 && melee?.effectData?.animationName && !group?.effectBuilders?.length)
      extra.push({class:'AnimationEffectBuilder',...melee.effectData});
    track(id,group,extra);
    const displays=events.filter(e=>e.targetId===id && (e.kind==='attack' || e.kind==='heal'))
      .map(e=>e.kind==='heal'?e.amount:-e.damage).filter(Number.isFinite);
    if(!displays.length && delta && !(sacrificed && id===actor.id))displays.push(delta);
    targets.push({id,after,delta,displays,delay:Number(group?.startDelay ?? 0),defeated:before.hp>0 && after.hp===0 && !after.captured});
  }
  return {actor,targets,tracks,category,sound:atCategory(args.soundTable ?? ability.soundTable,category),meleeSound:melee?.soundFile};
}

// Each action uses the same scene clock, even when individual image decodes finish later.
export function motionFrames(seconds,draw,active){
  const start=performance.now(),duration=seconds*1000;
  return new Promise(resolve=>{
    function tick(now){
      if(!active()){resolve();return;}
      const progress=duration>0?Math.min(1,Math.max(0,(now-start)/duration)):1;
      draw(progress);
      if(progress===1)resolve();else requestAnimationFrame(tick);
    }
    tick(start);
  });
}
