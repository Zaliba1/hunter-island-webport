import { renderDungeon,renderOverworld,renderTown } from './world-view.mjs';
import {place,sprite,spriteButton} from './ipad-ui.mjs';
import {worldCloudLayer} from './ipad-weather.mjs';
import { visibleBuildings,dungeonView,building,offers,guildEligibility,facts } from './campaign.mjs';
import { canOfferQuest,canTurnInQuest,questProgress } from './events.mjs';
import { localText,placeName,questName } from './content.mjs';
import { itemName,byPath } from './inventory.mjs';
import { fusionCards,warpDestinations,offlineBazaar } from './bazaar.mjs';
import { tournamentStatus } from './tournaments.mjs';
import {dungeonCatchStatus,dungeonCatchPrompt} from './dungeon-catches.mjs';
import { el,button,action,section,select } from './ui.mjs';

const labels = {
  MonsterCombineMenuItem:['Fusion','Fusion'],AskQuestionMenuItem:['Grabstein','Gravestone'],
  StoreMenuItem:['Laden','Shop'],ChallengeQuestMenuItem:['Herausforderungen','Challenges'],
  TownWarpMenuItem:['Stadtreise','Town warp'],ArenaMenuItem:['Turnierarena','Tournament arena'],
  BlackMarketMenuItem:['Basar','Bazaar'],TavernMenuItem:['Außenposten','Outpost'],
  ZoneChangeMenuItem:['Eingang','Entrance'],GameFlowEventsMenuItem:['Besuchen','Visit'],
};
async function buildingTitle(v,b,index) {
  const {c,t,g} = v, args=b.arguments || {};
  if(args.zoneChange?.arguments?.dungeon) {
    const dungeon=await c.world.dungeon(args.zoneChange.arguments.dungeon);
    return c.strings['Renderable' + dungeon.instanceName + 'NameKey'] || t('Dungeon betreten','Enter dungeon');
  }
  if(b.class==='GameFlowEventsMenuItem') {
    const events=Array.isArray(b.enterEvents) ? b.enterEvents : [b.enterEvents];
    if(events.some(e => e?.arguments?.file?.includes('Tavern')))return t('Taverne','Tavern');
    const first=events.find(e => e?.arguments?.imageFilename || e?.arguments?.file || e?.arguments?.chatKey);
    const image=first?.arguments?.imageFilename || b.iconSpriteFile || first?.arguments?.file;
    if(/castl|court|wall/i.test(image))return t('Burg','Castle');
    if(/outpost/i.test(image))return t('Außenposten','Outpost');
    if(/house/i.test(first?.arguments?.file || ''))return t('Haus','House');
    return t('Geschichte','Story') + ' · ' + (index+1);
  }
  return t(...(labels[b.class] || [b.class,b.class]));
}
function direction(v,from,to) {
  const dx=to.x-from.x,dy=to.y-from.y;
  const horizontal=dx>0?v.t('Osten','East'):v.t('Westen','West');
  const vertical=dy>0?v.t('Süden','South'):v.t('Norden','North');
  return Math.abs(dx)>Math.abs(dy)?horizontal:vertical;
}

export async function placeScreen(v,area) {
  const {c,g,t,act,s,assets}=v, id=g.place.poi, here=c.world.points.get(id);
  const map=el('div',null,'map-stage'),canvas=el('canvas'),box=section(),title=el('div',null,'panel-title'),controls=el('div',null,'grid');
  canvas.tabIndex=0;
  const hero=c.heroes[g.story.heroType] || (['girl','female'].includes(g.story.heroType)?c.heroes.female_01:c.heroes.male_01);
  const opts={artwork:assets.artwork,hero,faceRight:v.faceRight};
  map.append(canvas);
  if(v.frame){
    place(v.frame,map,0,0,1024,768);map.classList.add('ipad-map');
  }else area.append(map);
  area.append(box);box.append(title,controls);
  let release;
  if(s.kind==='town') {
    title.append(el('h2',placeName(c,id)));
    const rows=await visibleBuildings(c,g), ids=new Set(rows.map(row=>row.index));
    for (const {index,b} of rows) controls.append(action(v,await buildingTitle(v,b,index),{kind:'building',index}));
    controls.append(action(v,t('Stadt verlassen','Leave town'),{kind:'leave'}));
    canvas.setAttribute('aria-label',placeName(c,id));
    release=await renderTown(canvas,c.world,id,{...opts,flags:g.story.flags,
      visible:(_,i)=>ids.has(i),onBuilding:index=>act({kind:'building',index}),onExit:()=>act({kind:'leave'})});
  } else if(s.kind==='world') {
    title.append(el('h2',t('Weltkarte','World map')),el('small',placeName(c,id)));
    const route=v.destination && c.world.route(id,v.destination);
    if(here.town || here.args.zoneChange) controls.append(action(v,t('Betreten','Enter') + ' · ' + placeName(c,id),{kind:'enter'},true));
    for(const to of c.world.neighbors(id)) {
      controls.append(action(v,(route?.[1]===to?'➜ ':'') + direction(v,here,c.world.points.get(to)) + ' · ' + placeName(c,to),{kind:'walk',id:to},route?.[1]===to));
    }
    canvas.setAttribute('aria-label',t('Wege und benachbarte Orte','Roads and neighboring locations'));
    release=await renderOverworld(canvas,c.world,id,{...opts,overlays:g.story.overlays.Overworld || [],
      onMove:id=>act({kind:'walk',id}),onEnter:()=>{if(here.town || here.args.zoneChange)act({kind:'enter'});}});
    if(v.frame){
      await worldCloudLayer(v,map,here);
      await sprite(v,v.frame,'buttonBrace.png',145,622,265,265);
      const brace=await sprite(v,v.frame,'buttonBrace.png',879,622,265,265);
      if(brace)brace.style.transform='scaleX(-1)';
      await sprite(v,v.frame,'onlineButton.png',88,678,150,150);
      await sprite(v,v.frame,'townWarpButton.png',52,528,80,80);
      const journal=spriteButton(v.frame,t('Questbuch öffnen','Open journal'),v.showJournal,195,663,85,87);
      await sprite(v,journal,'questButton.png',42,44,83,88);
      const count=Object.keys(g.story.active).length;
      if(count)journal.append(el('span',String(count),'ipad-notice'));
      const team=spriteButton(v.frame,t('Team ansehen','View party'),v.showTeam,855,586,156,165);
      await sprite(v,team,'monstersButton.png',78,82.5,156,165);
      const menu=spriteButton(v.frame,t('Spielmenü öffnen','Open game menu'),v.showOptions,748,675,80,80);
      await sprite(v,menu,'menuButton.png',40,40,80,80);
      await sprite(v,v.frame,'shopButton.png',972,529,80,81);
    }
  } else {
    const {layout,dungeon,saved}=await dungeonView(c,g), room=layout.rooms[g.place.room];
    title.append(el('h2',c.strings['Renderable'+dungeon.instanceName+'NameKey'] || dungeon.instanceName),
      el('small',t('Ebene ','Floor ')+g.place.floor));
    const challenge=dungeonCatchStatus(dungeon,g);
    if(challenge){
      controls.append(button(t('Fangauftrag','Capture challenge'),()=>v.showCatch(challenge)));
      const prompt=dungeonCatchPrompt(dungeon,g,v.catchSession);
      if(prompt)v.showCatch(prompt);
    }
    if(room.zone)controls.append(action(v,t('Übergang benutzen','Use passage'),{kind:'stairs'},true));
    if(room.waypoint)controls.append(action(v,t('Wegpunkt benutzen','Use waypoint'),{kind:'openWaypoint'},true));
    if(room.treasure&&!saved.looted.includes(room.id)&&(!room.encounter||saved.cleared.includes(room.id)))
      controls.append(action(v,t('Schatz öffnen','Open chest'),{kind:'treasure'},true));
    for(const next of room.links) controls.append(action(v,direction(v,room,layout.rooms[next])+' · '+t('Raum ','Room ')+(next+1),{kind:'room',id:next}));
    canvas.setAttribute('aria-label',t('Erkundete Räume und Durchgänge','Explored rooms and passages'));
    release=await renderDungeon(canvas,layout,room.id,{...opts,explored:saved.visited,taken:saved.looted,
      onMove:id=>act({kind:'room',id}),onZone:()=>act({kind:'stairs'}),onTreasure:()=>act({kind:'treasure'}),onWaypoint:()=>act({kind:'openWaypoint'})});
  }
  return release;
}

export async function buildingScreen(v,area) {
  const {c,g,t,act}=v,b=building(c,g);
  const box=section(await buildingTitle(v,b,g.menu.index)),grid=el('div',null,'stack');
  function offer(text,cmd,disabled=false) {
    const btn=action(v,text,cmd);btn.disabled=disabled;grid.append(btn);
  }
  switch(b.class) {
    case 'TavernMenuItem':case 'ChallengeQuestMenuItem':
      for(const key of b.arguments.quests) {
        const progress=questProgress(c.scripts,g.story,key);
        if(canTurnInQuest(c.scripts,g.story,key))offer(questName(c,key)+' · '+t('Abgeben','Turn in'),{kind:'turnIn',key});
        else if(canOfferQuest(c.scripts,g.story,key,facts(c,g)))offer(questName(c,key)+' · '+t('Annehmen','Accept'),{kind:'offer',key});
        else if(!g.story.finished.includes(key) && (Object.hasOwn(g.story.active,key)||b.class==='ChallengeQuestMenuItem'))
          grid.append(el('p',questName(c,key)+' · '+progress.current+'/'+progress.target));
      }
      if(!grid.childElementCount)grid.append(el('p',t('Hier ist zurzeit kein Auftrag verfügbar.','There are no quests available here.')));
      if(b.class==='TavernMenuItem'){
        const {next,license,available,types,quests}=guildEligibility(c,g);
        if(next) {
          grid.append(el('p',t('Gefangene Familien','Captured families')+' '+types+'/'+license.monsterTypesRequired+' · '+
            t('Nebenaufträge','Side quests')+' '+quests+'/'+license.completedQuestsRequired));
          offer(t('Rangprüfung','Rank test')+' · '+(c.strings['Renderable'+next+'NameKey'] || next),{kind:'license'},!available);
        }
      }
      break;
    case 'StoreMenuItem': {
      for(const [index,entry] of offers(c,g).entries()) {
        const cur=entry.price.type.toLowerCase(), owned=entry.itemType.startsWith('Gems.Uniques.') && g.inventory[entry.itemType] || g.recipes.includes(entry.itemArguments?.combineName);
        const label=[itemName(c,entry.itemType),c.combat.monsters.get(entry.itemArguments?.combineName)?.name,
          entry.itemArguments?.amount, '·',entry.price.amount,cur==='silver'?t('Silber','silver'):t('Gold','gold')].filter(Boolean).join(' ');
        const type=byPath(c.items,entry.itemType);
        if(type.class==='Egg'||Object.hasOwn(g.wallet,type.class.toLowerCase())){
          const row=el('div',null,'buttons'),quantity=el('input');quantity.type='number';quantity.value='1';quantity.min='1';quantity.step='1';
          quantity.className='quantity';quantity.setAttribute('aria-label',t('Menge','Quantity')+' · '+itemName(c,entry.itemType));
          const amount=el('small'),buy=button(label,()=>act({kind:'buy',index,quantity:Number(quantity.value)}));
          function total(){
            const count=Number(quantity.value),cost=count*Number(entry.price.amount);
            amount.textContent=count>1?'= '+cost+' '+(cur==='silver'?t('Silber','silver'):t('Gold','gold')):'';
            buy.disabled=!Number.isSafeInteger(count)||count<=0||g.wallet[cur]<cost;
          }
          quantity.oninput=total;total();row.append(quantity,buy,amount);grid.append(row);
        }else offer(label,{kind:'buy',index},g.wallet[cur]<Number(entry.price.amount)||Boolean(owned));
      }
      break;
    }
    case 'TownWarpMenuItem':
      for(const id of warpDestinations(c,g))offer(placeName(c,id),{kind:'warp',id});
      if(!grid.childElementCount)grid.append(el('p',t('Besuche eine zweite Stadt, um hierhin zurückzureisen.','Visit another town to unlock a destination.')));
      break;
    case 'ArenaMenuItem': {
      const tournament=tournamentStatus(c,g);
      if(tournament.phase==='prize')offer(t('Turnierpreis abholen','Claim tournament prize'),{kind:'prize'});
      else if(tournament.phase==='wait'){
        const next=new Date(Date.now()+tournament.remainingMs);
        grid.append(el('p',t('Die nächste Runde beginnt am ','The next round opens on ')+next.toLocaleString(c.language)));
      } else if(tournament.phase==='fight')offer(t('Turnier','Tournament')+' '+tournament.name+' · '+(tournament.round+1)+'/'+tournament.rounds,{kind:'arena'});
      break;
    }
    case 'AskQuestionMenuItem':{
      const form=el('form',null,'buttons'),input=el('input');input.required=true;
      input.setAttribute('aria-label',t('Antwort','Answer'));input.placeholder=t('Antwort','Answer');
      const submit=el('button',t('Antworten','Answer'));form.append(input,submit);
      form.onsubmit=e=>{e.preventDefault();act({kind:'answer',value:input.value});};grid.append(form);break;
    }
    case 'MonsterCombineMenuItem':
      for(const card of fusionCards(c,g)) {
        const recipe=card.id;
        const parts=c.combines[recipe],row=el('div',null,'stack');
        row.append(el('h3',card.result ? c.combat.monsters.get(recipe).name : '???'));
        if(!card.learned || !card.canFuse) {
          row.append(el('span',card.ingredients.map(part=>(part.id ? c.combat.monsters.get(part.id).name : '???')+' × '+part.quantity).join(' + ')));
          row.append(el('small',c.strings[card.messageKey+'MessageKey'] || (card.learned?t('Zutaten fehlen','Missing ingredients'):t('Rezept fehlt','Recipe required'))));
          grid.append(row);continue;
        }
        const picks=parts.map((part,index)=>{
          const members=g.roster.filter(m=>m.monsterId===part);
          const name=c.combat.monsters.get(part)?.name || part;
          const list=select(members.length?members.map(m=>[m.id,name+' · Lv. '+m.level]):[['',name+' · '+t('fehlt','missing')]]);
          list.selectedIndex=Math.min(members.length-1,parts.slice(0,index).filter(id=>id===part).length);
          list.setAttribute('aria-label',name);row.append(list);return list;
        });
        const make=button(t('Verschmelzen','Fuse'),()=>act({kind:'fuse',recipe,ids:picks.map(list=>list.value)}));
        make.disabled=picks.some(list=>!list.value);row.append(make);grid.append(row);
      }
      if(!grid.childElementCount)grid.append(el('p',t('Noch keine Rezepte entdeckt.','No recipes discovered yet.')));
      break;
    case 'BlackMarketMenuItem': {
      const {title,message}=offlineBazaar(c);
      grid.append(el('h3',title),el('p',message));break;
    }
  }
  box.append(grid,action(v,t('Zurück in die Stadt','Return to town'),{kind:'leave'}));area.append(box);
}
