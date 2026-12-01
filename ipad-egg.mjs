import {el} from './ui.mjs';
import {itemName,byPath} from './inventory.mjs';
import {advanceWheel,minimumSpinTime,wheelSlot,wheelSpeed} from './egg-wheel.mjs';
import {caption,gameButton,panel,place,shade,sprite,spriteButton,textWidth} from './ipad-ui.mjs';
import {battleBackdrop} from './ipad-battle.mjs';

const atlas='InventoryItemFrames';
const itemArt=(v,type)=>byPath(v.c.items,type)?.rendererData?.spriteFrame;
const ranks='EDCBAS';

async function itemsWindow(v,frame,items,onTake) {
  const {c}=v;
  const body=await panel(v,frame,189,96,646,Math.min(630,232+72*items.length),{title:c.strings.NewItemsKey});
  const listing=place(body,el('div',null,'ipad-items'),35,51,576,Math.min(410,items.length*72+36));
  for(const entry of items){
    const type=entry.type,amount=entry.args?.amount ?? entry.amount;
    const row=el('div',null,'ipad-item');
    const icon=el('div',null,'ipad-item-icon');
    const art=itemArt(v,type);
    if(art)await sprite(v,icon,art,40,44,80,undefined,atlas);
    if(amount!=null)caption(icon,String(amount),0,1,80,86,'ipad-outlined');
    row.append(icon,el('span',itemName(c,type),'ipad-outlined'));listing.append(row);
  }
  const label=c.strings.TakeAllKey || v.t('Alles nehmen','Take All');
  await gameButton(v,body,label,onTake,320-(textWidth(label,32)+32)/2,parseFloat(body.style.height)-142,
    textWidth(label,32)+32,66,{accessible:v.t('Alles nehmen','Take all')});
  return body;
}

export async function lootScene(v) {
  await battleBackdrop(v,v.frame);
  shade(v.frame);
  await itemsWindow(v,v.frame,v.s.items,()=>v.act({kind:'take'}));
}

async function prizeScene(v,egg) {
  const {c,g,frame}=v,prize=egg.prize,item=byPath(c.items,egg.type);
  const monster=c.combat.monsters.get(prize.monsterId);
  const name=monster?.name || itemName(c,prize.item);
  const eligible=g.roster.filter(m=>m.level<99);
  const canFeed=monster && !(egg.args?.blockFeed ?? item.blockFeed) && eligible.length;
  const canSell=prize.sellValue && !(egg.args?.blockSell ?? item.blockSell);
  await battleBackdrop(v,frame);
  shade(frame);
  const source=await itemsWindow(v,frame,[{type:egg.sourceType || egg.type}],()=>{});
  source.inert=true;source.setAttribute('aria-hidden','true');
  const overlay=shade(frame);
  const prizeBox=await panel(v,overlay,154,148,716,472);
  const title=canFeed && !canSell ? c.strings.WonMonsterNoSellMessageKey?.replace('%@',name) : name;
  caption(prizeBox,title || name,35,39,646,101,'ipad-prize-title');
  const art=monster?monster.id+'.png':itemArt(v,prize.item);
  await sprite(v,prizeBox,art,monster?204:358,231,undefined,150,atlas);
  if(monster){
    for(let i=0;i<8;i++){
      const star=await sprite(v,prizeBox,'largeRarityStar.png',278+i*32,168,32,32);
      if(star && i>=monster.stars)star.style.filter='brightness(.26)';
    }
    let form=monster;
    for(let i=0;form && i<6;i++){
      const h=94+7*i;
      const image=await sprite(v,prizeBox,form.id+'.png',291+i*71,304-h/2,undefined,h);
      if(image)image.style.filter=i?'brightness(0) invert(1)':'drop-shadow(3px 0 1px navy) drop-shadow(-3px 1px 1px navy)';
      form=c.combat.monsters.get(form.evolution?.newType?.split('.').at(-1));
    }
  }
  const buttons=[[c.strings.KeepKey || v.t('Behalten','Keep'),()=>v.act({kind:'keep'})]];
  if(canFeed)buttons.push([c.strings.FeedKey || v.t('Verfüttern','Feed'),openRecipients]);
  if(canSell)buttons.push([v.t('Verkaufen','Sell'),()=>v.act({kind:'sell'})]);
  const widths=buttons.map(([label])=>textWidth(label,32)+36);
  let x=(716-widths.reduce((sum,w)=>sum+w,0)-32*(buttons.length-1))/2;
  for(const [i,[label,fn]] of buttons.entries()){
    await gameButton(v,prizeBox,label,fn,x,337,widths[i],66);x+=widths[i]+32;
  }

  let selecting=false;
  async function openRecipients(){
    if(selecting)return;
    selecting=true;prizeBox.hidden=true;
    const picker=place(overlay,el('section',null,'ipad-feed-picker'),0,0,1024,768);
    let index=0,reverse=false;
    const roster=eligible.slice().sort((a,b)=>a.level-b.level);
    const cards=place(picker,el('div'),0,0,1024,524);
    let generation=0;
    async function draw(){
      const version=++generation,layer=el('div'),m=roster[index],def=c.combat.monsters.get(m.monsterId);
      const needed=Number(def.evolution?.levelReq);
      const percent=needed ? Math.max(1,Math.min(100,Math.floor(100*(m.level-1)/(needed-1 || 1)))) : 100;
      caption(layer,(c.strings.EvolvedProgressFormatKey || '%d%%').replace('%d',percent).replace('%%','%'),304,130,416,46,'ipad-evolution');
      await sprite(v,layer,'largeRarityStar.png',445,194,50,50);
      caption(layer,'x'+def.stars+'   Lv '+m.level,468,159,148,65,'ipad-level');
      for(let j=Math.max(0,index-2);j<=Math.min(roster.length-1,index+2);j++){
        const member=roster[j],entry=c.combat.monsters.get(member.monsterId),offset=j-index;
        const btn=spriteButton(layer,entry.name+' · Lv. '+member.level,()=>{index=j;void draw();},454+offset*155,260,118,151);
        if(offset)btn.style.transform='perspective(370px) rotateY('+(-58*Math.sign(offset))+'deg)';
        await sprite(v,btn,'captureCard1.png',59,76,118,150);
        await sprite(v,btn,entry.id+'.png',59,78,undefined,122);
        await sprite(v,btn,'tier'+member.tier+'.png',105,17,42,49,'General');
        await sprite(v,btn,'Element'+entry.element+'.png',97,136,59,59,'General');
      }
      if(generation===version)cards.replaceChildren(layer);
    }
    const close=spriteButton(picker,v.t('Zurück','Back'),()=>{picker.remove();prizeBox.hidden=false;selecting=false;},925,0,99,45);
    await sprite(v,close,'exitbuttonlight.png',49.5,22.5,99,45);
    const sort=spriteButton(picker,v.t('Nach Stufe sortieren','Sort by level'),()=>{
      const selected=roster[index];reverse=!reverse;roster.sort((a,b)=>reverse ? b.level-a.level : a.level-b.level);
      index=roster.indexOf(selected);void draw();
    },8,669,142,90);
    await sprite(v,sort,'sortIcon.png',42,44,84,86);await sprite(v,sort,'levelicon.png',117,43,49,55);
    let touchX,swiped=false;
    cards.onpointerdown=e=>{touchX=e.clientX;swiped=false;};
    cards.onpointercancel=()=>{touchX=null;};
    cards.addEventListener('click',e=>{if(swiped){e.stopPropagation();swiped=false;}},{capture:true});
    cards.onpointerup=e=>{
      if(touchX==null)return;
      const delta=e.clientX-touchX;touchX=null;
      if(Math.abs(delta)>cards.getBoundingClientRect().width*.06){
        swiped=true;
        index=Math.max(0,Math.min(roster.length-1,index-Math.sign(delta)));void draw();
      }
    };
    const label=c.strings.FeedToButtonKey || v.t('Verfüttern an','Feed To'),w=textWidth(label,34)+34;
    await gameButton(v,picker,label,()=>v.act({kind:'feed',id:roster[index].id}),(1024-w)/2,580,w,66,{blue:true});
    await draw();
  }
}

export async function eggScene(v){
  const egg=v.s.egg;
  if(egg.prize){await prizeScene(v,egg);return;}
  const {frame,c}=v;
  const reel=place(frame,el('div',null,'ipad-wheel egg-reel'),0,0,1024,768);
  const symbols=await Promise.all(egg.reel.map(async symbol=>{
    const m=c.combat.monsters.get(symbol.monsterId);
    const art=await v.assets.artwork(m ? m.id+'.png' : itemArt(v,symbol.item),atlas);
    return {art,label:m?m.name+' · '+ranks[symbol.tier]:itemName(c,symbol.item),tier:symbol.tier,monster:!!m};
  }));
  const backs=await Promise.all([1,2,3,4].map(i=>v.assets.url('SlotBacking'+i+'.png')));
  const grades=await Promise.all(Array.from(ranks,(_,i)=>v.assets.artwork('tier'+i+'.png','General')));
  const cells=Array.from({length:7},()=>{
    const cell=place(reel,el('div',null,'ipad-wheel-cell'),262,0,500,200);
    const img=el('img'),grade=el('img',null,'ipad-wheel-grade');img.alt='';grade.alt='';cell.append(img,grade);
    return {cell,img,grade};
  });
  const suffix=egg.fever?'_fever':byPath(c.items,egg.type)?.slotShellSuffix || '_gold';
  await sprite(v,reel,'SlotBackgroundLeft'+suffix+'.png',340,384,1136,768);
  await sprite(v,reel,'SlotBackgroundRight'+suffix+'.png',661,384,1136,768);
  await sprite(v,reel,'bluebar.png',844,237,320,40);
  await sprite(v,reel,'mainPrize.png',759,173,150,84);
  const main=symbols.find(s=>!s.monster)?.art || symbols.find(s=>s.art)?.art;
  if(main){const img=el('img',null,'ipad-sprite');img.src=main.url;img.alt='';place(reel,img,853,48,171,186);}
  await sprite(v,reel,'SlotArrow.png',283.5,383,457,630);

  const brake=egg.brake,key='hi-wheel-'+v.g.source+'-'+v.slot;
  if(brake)try{
    const cached=JSON.parse(sessionStorage.getItem(key));
    if(cached?.word===brake.word && cached.origin===brake.origin && Number.isFinite(cached.position) &&
       cached.position>=brake.position && Number.isFinite(cached.speed) && cached.speed<=brake.speed)
      Object.assign(brake,{position:cached.position,speed:cached.speed});
  }catch{}
  let position=brake?.position ?? 0,elapsed=0,previous=null,busy=false,lastSave=0;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  function draw(){
    const whole=Math.floor(position),fraction=reduced?0:position-whole;
    cells.forEach(({cell,img,grade},i)=>{
      const n=whole+i-3,slot=wheelSlot((n%symbols.length+symbols.length)%symbols.length,symbols.length);
      const symbol=symbols[slot];
      cell.style.top=(384+(fraction-.5-(i-3))*200-100)+'px';
      cell.style.backgroundImage='url("'+backs[(slot+2)%4]+'")';
      if(symbol.art && img.getAttribute('src')!==symbol.art.url)img.src=symbol.art.url;
      img.hidden=!symbol.art;img.alt=symbol.label;
      grade.hidden=!symbol.monster;
      if(symbol.monster && grades[symbol.tier])grade.src=grades[symbol.tier].url;
    });
  }
  function stopWheel(){
    if(busy || brake || elapsed<=minimumSpinTime)return;
    busy=true;stop.disabled=true;
    v.act({kind:'brakeEgg',elapsed,position}).then(ok=>{if(!ok)busy=false;});
  }
  const stop=spriteButton(reel,v.t('Anhalten','Stop'),stopWheel,54,500,298,198);
  stop.onpointerdown=e=>{if(e.isPrimary && e.button===0)stopWheel();};
  stop.disabled=true;draw();
  const listeners=new AbortController();
  function saveMotion(){if(brake)try{sessionStorage.setItem(key,JSON.stringify(brake));}catch{}}
  document.addEventListener('visibilitychange',()=>{previous=null;saveMotion();},{signal:listeners.signal});
  window.addEventListener('pagehide',saveMotion,{signal:listeners.signal});
  function animateEggWheel(time){
    if(!reel.isConnected){listeners.abort();return;}
    if(document.hidden || document.querySelector('dialog[open]'))previous=null;
    else if(!busy){
      const dt=previous===null ? 0 : (time-previous)/1000;
      previous=time;elapsed+=dt;
      const done=brake && advanceWheel(brake,dt);
      position=brake ? brake.position : position+wheelSpeed*dt;
      draw();
      if(brake && (done || time-lastSave>=200)){saveMotion();lastSave=time;}
      if(done){
        busy=true;
        v.act({kind:'spin'}).then(ok=>{
          if(ok){listeners.abort();try{sessionStorage.removeItem(key);}catch{}}
          else{busy=false;requestAnimationFrame(animateEggWheel);}
        });
        return;
      }
      stop.disabled=!!brake || elapsed<=minimumSpinTime;
    }
    requestAnimationFrame(animateEggWheel);
  }
  requestAnimationFrame(animateEggWheel);
}
