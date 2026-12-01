import {combatActions,fieldHP} from './combat.mjs';
import {livingOnField} from './lib/engine/reserves.mjs';
import {el} from './ui.mjs';
import {canvasNodes,caption,gameButton,landscape,panel,place,shade,skin,sprite,spriteButton} from './ipad-ui.mjs';

async function battleMenu(v,stage,title){
  const overlay=shade(stage);
  overlay.classList.add('ipad-battle-menu');
  const head=place(overlay,el('div'),20,-9,1020,98);
  await skin(v,head,'SideFixedPopupBlack');
  caption(head,title,40,9,904,88);
  const close=spriteButton(overlay,v.t('Schließen','Close'),()=>overlay.remove(),925,0,99,45);
  await sprite(v,close,'exitbuttonlight.png',49.5,22.5,99,45);
  return overlay;
}

async function captureMenu(v,stage,cards,command){
  const {c}=v,overlay=await battleMenu(v,stage,c.strings.CapturePopupTitleKey || v.t('Fangkarten','Capture Options'));
  for(const [i,card] of cards.entries()){
    const x=512+(i-(cards.length-1)/2)*211;
    await sprite(v,overlay,'captureCard'+card.card+'.png',x,307,117,150);
    caption(overlay,Math.round(card.chance*100)+'%',x-58,250,116,70,'ipad-capture-odds');
    const use=await gameButton(v,overlay,c.strings.UseKey,()=>command(card),x-80,430,160,103,{blue:true});
    use.disabled=!card.affordable;
    const price=place(overlay,el('div',null,'ipad-price'),x-40,518,144,47);
    await skin(v,price,card.currency==='gold'?'GoldCoinButton':'SilverCoinButton');
    caption(price,String(card.owned?0:card.amount),0,0,110,47);
    await sprite(v,price,card.currency==='gold'?'pileGold.png':'pileSilver.png',129,24,60,44,'InventoryItemFrames');
  }
  for(const [i,currency] of ['gold','silver'].entries()){
    const balance=place(overlay,el('div',null,'ipad-price'),96,614+i*60,160,62);
    await skin(v,balance,i?'SilverCoinButton':'GoldCoinButton');
    caption(balance,String(v.g.fight.battle.wallet[currency]),24,0,110,62);
    await sprite(v,balance,i?'pileSilver.png':'pileGold.png',-14,32,80,54,'InventoryItemFrames');
  }
}

async function pickTargets(v,stage,list,plan,state,command){
  if(stage.classList.contains('ipad-picking'))return;
  stage.classList.add('ipad-picking');
  const layer=place(stage,el('div',null,'ipad-target-picker'),0,0,1024,768);
  const close=()=>{layer.remove();stage.classList.remove('ipad-picking');};
  caption(layer,v.c.strings.TapTargetKey,100,446,824,63,'ipad-target-hint ipad-outlined');
  const cancel=spriteButton(layer,v.c.strings.CancelButtonKey || v.t('Abbrechen','Cancel'),close,920,440,99,61);
  await sprite(v,cancel,'exitbuttonlight.png',49,33,99,45);
  const selected=new Set();
  for(const id of new Set(list.flatMap(o=>o.targetIds))){
    const host=[...stage.querySelectorAll('.ipad-fighter')].find(n=>n.dataset.waitingFor===id) ??
      [...stage.querySelectorAll('[data-combatant]')].find(n=>n.dataset.combatant===id);
    if(!host)continue;
    const m=state.combatants.find(row=>row.id===id);
    const hit=spriteButton(layer,v.c.combat.monsters.get(m.monsterId).name,()=>{
      if(selected.has(id)){selected.delete(id);hit.setAttribute('aria-pressed','false');return;}
      const candidates=list.filter(o=>o.targetIds.includes(id) && [...selected].every(t=>o.targetIds.includes(t)));
      if(!candidates.length)return;
      selected.add(id);hit.setAttribute('aria-pressed','true');
      const chosen=candidates.find(o=>o.targetIds.length===selected.size || plan.targetCount==='matching');
      if(chosen){close();command(chosen);}
    },host.offsetLeft,host.offsetTop,host.offsetWidth,host.offsetHeight);
    hit.classList.add('ipad-target-hit');hit.setAttribute('aria-pressed','false');
  }
}

async function unavailableSkill(v,stage,plan){
  let key='CannotUseAbility';
  if(plan?.reserveElement)key='NoMonstersToBringToFront';
  else if(plan?.reserveSacrifice)key='NoReplacementMembers';
  else if(plan?.scramble)key='NoMonstersToScramble';
  else if(plan?.rotation)key=['enemy','enemies'].includes(plan.target)?'NoRoomToAddMonsterToEnemy':'NoRoomToAddMonsterToFriendly';
  else if(plan?.summon?.copy)key='NoRoomToAddMonster';
  const overlay=shade(stage),strings=v.c.strings,message=strings[key+'MessageKey'];
  const measure=caption(overlay,message,0,0,672,1,'ipad-question');
  Object.assign(measure.style,{display:'block',visibility:'hidden',textAlign:'center',lineHeight:'32px'});
  const range=document.createRange();range.selectNodeContents(measure);
  const rects=[...range.getClientRects()],scale=stage.getBoundingClientRect().width/1024;
  const width=Math.max(310,Math.min(860,Math.ceil(Math.max(0,...rects.map(r=>r.width))/scale)+180));
  const textHeight=Math.max(1,rects.length)*32,height=textHeight+240;
  measure.remove();
  const body=await panel(v,overlay,(1024-width)/2,(768-height)/2,width,height,{title:strings[key+'TitleKey']});
  caption(body,message,(width-672)/2,72,672,textHeight,'ipad-question');
  await gameButton(v,body,strings.OkButtonKey || 'OK',()=>overlay.remove(),(width-76)/2,height-134,76,67);
}

function showHealth(meter,hp,max) {
  const value=Math.max(0,Math.min(max,hp ?? max));
  meter.setAttribute('aria-valuenow',value);
  meter.setAttribute('aria-valuemax',max);
  meter.style.setProperty('--hp-missing',(100-100*value/max)+'%');
  const label=meter.querySelector('.ipad-hp-value');
  if(label)label.textContent=value+'/'+max;
}

export function updateBattleHealth(field,combatants) {
  const members=new Map(combatants.map(m=>[m.id,m]));
  for(const meter of field.querySelectorAll('[data-hp-id]')){
    const m=members.get(meter.dataset.hpId);
    if(m)showHealth(meter,fieldHP(m),m.maxHP);
  }
}

async function hpBar(v,host,m,x,y,w,h,numbers=false) {
  const meter=place(host,el('div'),x,y,w,h);
  meter.setAttribute('role','meter');
  meter.setAttribute('aria-label',v.t('Lebenspunkte','Hit points'));
  meter.setAttribute('aria-valuemin',0);
  if(m.id!=null)meter.dataset.hpId=m.id;
  await sprite(v,meter,'monsterHpBarBack.png',w/2,h/2,w,h,'General');
  const fill=await v.assets.artwork('monsterHpBar.png','General');
  if(fill){
    const bar=el('canvas');bar.width=fill.width;bar.height=fill.height;
    const ctx=bar.getContext('2d');ctx.drawImage(fill.image,0,0);
    ctx.globalCompositeOperation='multiply';ctx.fillStyle='#ff0000';ctx.fillRect(0,0,bar.width,bar.height);
    ctx.globalCompositeOperation='destination-in';ctx.drawImage(fill.image,0,0);
    place(meter,bar,w*.045,h*7/26,w*.91,h*12/26);
    bar.style.clipPath='inset(0 var(--hp-missing) 0 0)';
  }
  if(numbers)caption(meter,'',0,-4,w,h+7,'ipad-outlined ipad-hp-value');
  showHealth(meter,m.maxHP ? fieldHP(m) : m.hp,m.maxHP ?? v.c.combat.maxHp(m.monsterId,m.level));
  return meter;
}

async function unit(v,host,m,x,y,width=192,active=false) {
  const def=v.c.combat.monsters.get(m.monsterId);
  const cell=place(host,el('div',null,'ipad-fighter'),x-width/2,y-148,width,192);
  cell.dataset.combatant=m.id;
  const file=m.monsterId+'.png',art=await v.assets.artwork(file);
  if(art){
    const scale=Math.min(1,(active?250:184)/art.width,(active?244:222)/art.height);
    await sprite(v,cell,file,width/2,active?77:82,art.width*scale,art.height*scale);
  }
  const rank=m.rank || 'EDCBAS'[m.tier] || '';
  await sprite(v,cell,'tier'+'EDCBAS'.indexOf(rank)+'.png',17,active?126:130,37,42,'General');
  await sprite(v,cell,'Element'+def.element+'.png',width-19,active?134:140,40,40,'General');
  caption(cell,def.name,0,142,width,32,'ipad-unit-name');
  await hpBar(v,cell,m,0,171,width,active?26:21,true);
  return cell;
}

export async function battleBackdrop(v,frame,battle,activeId) {
  const stage=place(frame,el('div',null,'ipad-battle'),0,0,1024,768);
  const bg=battle?.encounter.background || v.c.world.points.get(v.g.place.poi)?.background;
  if(bg)await landscape(v,stage,bg,true);
  await sprite(v,stage,'combatBottomBarLeft.png',50,661.5,100,193);
  await sprite(v,stage,'combatBottomBarCenter.png',434,661.5,668,193);
  await sprite(v,stage,'combatBottomBarRight.png',892,661.5,248,193);
  const hero=v.c.combat.heroes?.[v.g.story.heroType || 'male_01'];
  await sprite(v,stage,hero?.heroChatPortrait || (v.g.story.heroType || 'male_01')+'.png',937,638,155,268);
  const party=battle ? livingOnField(battle.state).filter(m=>m.side==='player') :
    v.g.team.slice(0,3).map(id=>v.g.roster.find(m=>m.id===id)).filter(Boolean);
  for(const [i,m] of party.entries()){
    const active=m.id===activeId;
    const fighter=await unit(v,stage,m,active ? 137 : 700-203*i,active ? 697 : 704,active?204:148,active);
    if(active){
      fighter.classList.add('ipad-acting');
      const waiting=await unit(v,stage,m,700-203*i,704,148);
      waiting.classList.add('ipad-waiting');waiting.dataset.waitingFor=m.id;waiting.removeAttribute('data-combatant');
    }
  }
  return stage;
}

export async function battleScene(v,frame) {
  const battle=v.g.fight.battle,state=battle.state,options=combatActions(v.c.combat,battle);
  const actor=options.length ? state.actorId : null;
  const stage=await battleBackdrop(v,frame,battle,actor);
  const enemies=livingOnField(state).filter(m=>m.side==='enemy');
  const cx=i=>586+(i-(enemies.length-1)/2)*768/enemies.length;
  const command=a=>v.act({kind:'combatAction',action:a});
  for(const [i,m] of enemies.entries()){
    const def=v.c.combat.monsters.get(m.monsterId),x=cx(i);
    const fighter=place(stage,el('div',null,'ipad-fighter'),x-90,185,180,158);
    fighter.classList.add('ipad-enemy');
    fighter.dataset.combatant=m.id;
    fighter.dataset.idle=def.category==='Summon'?'scale':'bob';
    await sprite(v,fighter,m.monsterId+'.png',91,73,undefined,150);
    caption(stage,def.name,x-94,17,188,47,'ipad-enemy-name ipad-battle-hud');
    const health=await hpBar(v,stage,m,x-44,57,90,19);
    health.classList.add('ipad-battle-hud');
    const element=await sprite(v,stage,'Element'+def.element+'.png',x+80,67,40,40,'General');
    element?.classList.add('ipad-battle-hud');
    const captures=options.filter(a=>a.kind==='capture' && a.targetId===m.id);
    if(captures.length){
      const card=spriteButton(stage,v.t('Fangkarten','Capture cards')+' · '+def.name,
        ()=>captureMenu(v,stage,captures,command),x-156,28,66,84);
      card.classList.add('ipad-command');
      await sprite(v,card,'captureCard1.png',33,42,66,84);
      await sprite(v,card,'tier'+'EDCBAS'.indexOf(m.rank)+'.png',32,40,37,42,'General');
    }
  }
  let step=0;
  for(const entry of state.queue.entries.slice(0,6)){
    const m=state.combatants.find(row=>row.id===entry.id);
    if(!m)continue;
    const line=place(stage,el('div',null,m.side==='enemy'?'ipad-enemy-queue':'ipad-player-queue'),0,0,126,550);
    line.dataset.queueId=m.id;
    line.classList.add('ipad-battle-hud');
    line.style.pointerEvents='none';
    const y=25+step++*82,portrait=place(line,el('div',null,'ipad-queue-face'),24,y,50,59);
    await sprite(v,portrait,m.monsterId+'.png',25,58,undefined,96);
    caption(line,String(entry.time-state.queue.clock),70,y+24,50,37,'ipad-outlined');
    await hpBar(v,line,m,25,y+58,100,13);
  }
  for(const layer of v.g.story.view.canvases)await canvasNodes(v,stage,layer.file);
  const moves=options.filter(a=>a.kind==='skill');
  const fighter=state.combatants.find(m=>m.id===actor);
  const skills=fighter?v.c.combat.monsters.get(fighter.monsterId).skills.filter(s=>/^usable\d+$/.test(s.slot)):[];
  for(const def of skills){
    const slot=def.slot,i=Number(slot.slice(6))-1,x=254+i*151.5;
    const list=moves.filter(a=>a.slot===slot),first=list[0];
    const plan=v.c.combat.skillPlans.get(fighter.monsterId).find(p=>p.slot===slot);
    const btn=spriteButton(stage,def.name,async()=>{
      if(!first){
        // The original checks the replacement line-up after selecting a single field target.
        if(plan?.rotation && ['friend','enemy'].includes(plan.target)){
          const targets=livingOnField(state).filter(m=>m.side===(plan.target==='friend'?fighter.side:'enemy'));
          if(targets.length>1){
            await pickTargets(v,stage,targets.map(m=>({targetIds:[m.id]})),plan,state,()=>unavailableSkill(v,stage,plan));
            return;
          }
        }
        await unavailableSkill(v,stage,plan);
        return;
      }
      if(list.length===1){command(first);return;}
      await pickTargets(v,stage,list,plan,state,command);
    },x,578,125,147);
    btn.classList.add('ipad-command');
    if(i===0)btn.title=v.t('Fähigkeit einsetzen','Use ability');
    const ability=v.c.combat.catalog.abilities[def.type],picker=ability?.targetPicker;
    const type=ability?.buttonType ?? plan?.kind ?? plan?.poison?.stat ?? '';
    const icon=picker?.enemyTargets===1 && !picker.randomAll?['leftToRight','rightToLeft','upToDown','downToUp'][i]:'button';
    const file=icon+type+'.png',art=await v.assets.artwork(file);
    if(art)await sprite(v,btn,file,art.width/2,2+art.height/2);
    caption(btn,def.name,0,91,129,28,'ipad-skill-name');
    const cost=first?.cost ?? plan?.activation;
    if(cost!=null)caption(btn,'TU:'+cost,0,123,128,27,'ipad-skill-name');
    await sprite(v,btn,'info.png',86,137,40,40,'General');
  }
  if(actor){
    for(const [i,entry] of [['delay','delayButton.png'],['summon','monstersButton.png'],['retreat','retreatButton.png']].entries()){
      const [kind,file]=entry,option=options.find(a=>a.kind===kind);
      const btn=spriteButton(stage,kind==='summon'?v.t('Geist beschwören','Summon'):kind==='delay'?v.t('Zug verzögern','Delay'):v.t('Fliehen','Retreat'),
        async()=>{
          if(kind==='summon'){
            const spells=options.filter(a=>a.kind==='summon');
            if(spells.length){
              const overlay=await battleMenu(v,stage,v.t('Geist beschwören','Summon'));
              const grid=place(overlay,el('div',null,'ipad-targets'),110,130,804,564);
              for(const spell of spells){
                const row=el('button',spell.name);row.onclick=()=>command(spell);grid.append(row);
              }
            }else{
              const overlay=shade(stage,.78),strings=v.c.strings;
              const body=await panel(v,overlay,189,248,646,272,{title:strings.HaveNoSpiritsTitleKey});
              caption(body,battle.totems?.length?v.t('Nicht genug Energie','Not enough energy'):strings.HaveNoSpiritsMessageKey,30,45,586,90,'ipad-question');
              await gameButton(v,body,strings.OkButtonKey || 'OK',()=>overlay.remove(),285,136,76,67);
            }
          }else if(option)command(option);
        },589+i*101,481,70,72);
      if(!option && kind!=='summon')btn.disabled=true;
      btn.classList.add('ipad-command');await sprite(v,btn,file,35,36,66,67);
    }
  }
  if(state.phase==='finished'){
    const btn=spriteButton(stage,v.t('Kampfergebnis','Battle result'),()=>v.act({kind:'combatEnd'}),0,0,1024,768);
    await sprite(v,btn,state.winner==='player'?'victory.png':'defeat.png',512,328,440,undefined);
  }
  return stage;
}
