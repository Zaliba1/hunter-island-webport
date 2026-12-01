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
  await sprite(v,cell,m.monsterId+'.png',width/2,75,undefined,150);
  const rank=m.rank || 'EDCBAS'[m.tier] || '';
  await sprite(v,cell,'tier'+'EDCBAS'.indexOf(rank)+'.png',18,126,37,42,'General');
  await sprite(v,cell,'Element'+def.element+'.png',width-19,134,40,40,'General');
  caption(cell,def.name,0,142,width,32,'ipad-unit-name');
  await hpBar(v,cell,m,0,171,width,active?26:21,true);
  return cell;
}

export async function battleBackdrop(v,frame,battle,activeId) {
  const stage=place(frame,el('div',null,'ipad-battle'),0,0,1024,768);
  const bg=battle?.encounter.background || v.c.world.points.get(v.g.place.poi)?.background;
  if(bg)await landscape(v,stage,bg,true);
  await sprite(v,stage,'combatBottomBarLeft.png',50,662,100,196);
  await sprite(v,stage,'combatBottomBarCenter.png',434,662,668,196);
  await sprite(v,stage,'combatBottomBarRight.png',892,662,248,196);
  const hero=v.c.combat.heroes?.[v.g.story.heroType || 'male_01'];
  await sprite(v,stage,hero?.heroChatPortrait || (v.g.story.heroType || 'male_01')+'.png',937,641,155,268);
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
  const cx=i=>586+(i-(enemies.length-1)/2)*208;
  const command=a=>v.act({kind:'combatAction',action:a});
  for(const [i,m] of enemies.entries()){
    const def=v.c.combat.monsters.get(m.monsterId),x=cx(i);
    const fighter=place(stage,el('div',null,'ipad-fighter'),x-90,185,180,158);
    fighter.classList.add('ipad-enemy');
    fighter.dataset.combatant=m.id;
    await sprite(v,fighter,m.monsterId+'.png',90,79,undefined,150);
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
    const line=place(stage,el('div',null,entry.id===actor?'ipad-acting':''),0,0,126,550);
    line.classList.add('ipad-battle-hud');
    line.style.pointerEvents='none';
    const y=25+step++*82,portrait=place(line,el('div',null,'ipad-queue-face'),24,y,50,59);
    await sprite(v,portrait,m.monsterId+'.png',25,58,undefined,96);
    caption(line,String(entry.time-state.queue.clock),70,y+24,50,37,'ipad-outlined');
    await hpBar(v,line,m,25,y+58,100,13);
  }
  for(const layer of v.g.story.view.canvases)await canvasNodes(v,stage,layer.file);
  const moves=options.filter(a=>a.kind==='skill');
  const slots=[...new Set(moves.map(a=>a.slot))];
  const fighter=state.combatants.find(m=>m.id===actor);
  for(const [i,slot] of slots.entries()){
    const list=moves.filter(a=>a.slot===slot),first=list[0],x=254+i*151;
    const btn=spriteButton(stage,first.name,async()=>{
      if(list.length===1){command(first);return;}
      const overlay=await battleMenu(v,stage,first.name);
      const grid=place(overlay,el('div',null,'ipad-targets'),110,130,804,564);
      for(const opt of list){
        const label=opt.targetIds.map(id=>{
          const target=state.combatants.find(row=>row.id===id);
          return target ? v.c.combat.monsters.get(target.monsterId).name : id;
        }).join(' + ');
        const row=document.createElement('button');row.type='button';row.textContent=label;
        row.onclick=()=>command(opt);grid.append(row);
      }
    },x,578,125,147);
    btn.classList.add('ipad-command');
    if(i===0)btn.title=v.t('Fähigkeit einsetzen','Use ability');
    const def=v.c.combat.monsters.get(fighter.monsterId).skills.find(s=>s.slot===slot);
    const gesture=Number(String(def?.activation || '').match(/\d+/)?.[0]);
    const type=def?.type?.startsWith('Offensive.Attack')?'Attack':def?.type?.startsWith('Offensive.')?'Magic':'';
    const icon=['button','upToDown','leftToRight','downToUp','rightToLeft'][gesture] || 'button';
    await sprite(v,btn,icon+type+'.png',60,36,120,70);
    caption(btn,first.name,0,91,129,28,'ipad-skill-name');
    caption(btn,'TU:'+first.cost,0,123,128,27,'ipad-skill-name');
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
