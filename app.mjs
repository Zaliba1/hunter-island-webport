import { openHunterArchive } from './archive.mjs';
import { LIMITS } from './lib/import/archive.mjs';
import { createAssets } from './assets.mjs';
import { loadContent,placeName,questName,localText } from './content.mjs';
import { newCampaign,play,checkResume } from './campaign.mjs';
import { readFile,cacheFile,readSlot,writeSlot,validateSave } from './save.mjs';
import { partyLimit,byPath,itemName } from './inventory.mjs';
import { questProgress } from './events.mjs';
import { renderCombat,experienceForNextLevel } from './combat.mjs';
import { el,button,picture,select } from './ui.mjs';
import { storyScreen,rewardScreen } from './scenes.mjs';
import {gameFrame,landscape} from './ipad-ui.mjs';
import {battleScene} from './ipad-battle.mjs';
import { buildingScreen,placeScreen } from './places.mjs';
import { animateMapMove } from './world-view.mjs';
import { playBattleEffects,playStoryEffects,sceneFade,continueBattleView,carryBattleEffects } from './presentation.mjs';
import { showBestiary,showMap } from './field-guide.mjs';
import { languages,translate } from './language.mjs';
import { fullscreenControls } from './fullscreen.mjs';
import {advanceMapFrame,createCloudLayer,createSlotSeeds,enterMapScene,startTitleStream,updateCloudLayer} from './scene-random.mjs';

const root=document.querySelector('#game'),status=document.querySelector('#status'),dialog=document.querySelector('#panel');
let language=navigator.language.split('-')[0], muted=false;
try {language=localStorage.getItem('hi-basegame-language') || language;muted=localStorage.getItem('hi-basegame-muted')==='true';} catch {}
if(!Object.hasOwn(languages,language))language='en';
let archive,assets,catalog,game,screen,slot,revision,remembered,records=[],busy=false,cleanMap,enemyTimer,epoch=0;
const t=(de,en)=>translate(language,de,en);
const fullscreenButton=fullscreenControls(t);
function savedVolume(key,fallback){
  try{const item=localStorage.getItem('hi-basegame-'+key);return item===null?fallback:Math.max(0,Math.min(1,Number(item)||0));}
  catch{return fallback;}
}
const music=new Audio();music.loop=true;music.volume=savedVolume('music',.32);
let effectVolume=savedVolume('effects',.5);
let song='',soundToken=0, transientTimer;
let destination=null,cleanFrame;
let catchSession={};
let titleStream=null,sceneFrames=0,sceneAnimation=0;
function trackSceneFrames() {
  const title=root.dataset.phase==='slots';
  if (!(title ? titleStream : !game?.fight && screen?.kind!=='egg' && game?.sceneRandom?.layer)) return;
  let last=-Infinity;
  function frame(time) {
    if (!document.hidden && !dialog.open && !busy && time-last>=16) {
      if (title) updateCloudLayer(titleStream,'title');
      else sceneFrames++;
      last=time;
    }
    sceneAnimation=requestAnimationFrame(frame);
  }
  sceneAnimation=requestAnimationFrame(frame);
}
function withSceneFrames(state) {
  if (!sceneFrames || !state.sceneRandom) return state;
  const result={...state};
  for (let i=0;i<sceneFrames;i++) advanceMapFrame(result);
  return result;
}
function newBrowserCampaign() {
  const holder={seed:titleStream.seed};
  createSlotSeeds(holder);
  const state=newCampaign(catalog,holder.seed);
  state.sceneRandom={layer:null,tables:{seed:crypto.getRandomValues(new Uint32Array(1))[0]}};
  enterMapScene(state,'town');
  return state;
}
function storeSetting(key,value){try{localStorage.setItem('hi-basegame-'+key,value);}catch{}}
function alertError(error) {
  status.hidden=false;status.textContent=error?.message || String(error);
  clearTimeout(transientTimer);transientTimer=setTimeout(()=>{status.hidden=true;},12000);
}
function loading(value) {
  busy=value;root.setAttribute('aria-busy',String(value));
}
function endView() {
  epoch++;cleanMap?.();cleanMap=null;cleanFrame?.();cleanFrame=null;clearTimeout(enemyTimer);cancelAnimationFrame(sceneAnimation);
}
async function soundtrack(name) {
  if(muted || !assets || !name) { music.pause();song='';soundToken++;return; }
  if(song===name && !music.paused)return;
  const token=++soundToken;song=name;
  const url=await assets.url(name);
  if(token!==soundToken||!url)return;
  if(music.src!==url)music.src=url;
  await music.play().catch(()=>{});
}
function sound(name) {
  if(muted || !name)return;
  assets.url(name).then(url=>{if(url){const audio=new Audio(url);audio.volume=effectVolume;audio.play().catch(()=>{});}}).catch(()=>{});
}
function languageSelect() {
  const input=select(Object.entries(languages));
  input.value=language;input.className='lang';input.setAttribute('aria-label','Sprache / Language');
  input.onchange=async()=>{
    if(busy)return;
    language=input.value;storeSetting('language',language);document.documentElement.lang=language;
    if(archive){loading(true);try{catalog=await loadContent(archive,language);}catch(e){alertError(e);}finally{loading(false);}}
    await titleScreen();
  };
  return input;
}
function hidePanel(){if(dialog.open)dialog.close();}
function launchPanel(title) {
  const heading=el('h2',title);heading.id='panelTitle';
  const head=el('div',null,'panelhead');
  head.append(heading,button(t('Schließen','Close'),hidePanel));
  const page=el('div',null,'panel-page');dialog.replaceChildren(head,page);
  if(!dialog.open)dialog.showModal();
  return page;
}
function exported() {
  const url=URL.createObjectURL(new Blob([JSON.stringify(withSceneFrames(game))],{type:'application/json'}));
  const link=el('a');link.href=url;link.download='Hunter-Island-'+slot+'.json';link.click();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}
async function apply(action) {
  if(busy)return false;
  loading(true);clearTimeout(enemyTimer);status.hidden=true;
  const previousControls=root.querySelectorAll(':scope > .topbar, :scope > .play-area');
  for(const node of previousControls)node.inert=true;
  try {
    const cues=[];
    const next=await play(catalog,withSceneFrames(game),action,effect=>cues.push(effect));
    const record=await writeSlot(catalog.hash,slot,revision,next.game), before=game;
    sceneFrames=0;
    revision=record.revision;records[slot-1]=record;game=next.game;screen=next.screen;
    const v={c:catalog,g:game,assets,t,showBackground:async(frame,cue)=>{
      if(!frame.classList.contains('ipad-frame'))return;
      if(cue.newScene)frame.replaceChildren();
      await landscape(v,frame,cue.file);
    }};
    let faceRight=false;
    if(action.kind==='walk' || action.kind==='room'){
      const canvas=root.querySelector('.map-stage canvas[aria-label]');
      try { faceRight=await animateMapMove(canvas,action.id); } catch(error) { alertError(error); }
    }
    if(action.kind==='combatAction')await playBattleEffects(root,v,before.fight?.battle,next.resolvedBattle,next.resolvedAction ?? action.action,sound).catch(alertError);
    if(action.kind==='respond' && before.story.pending?.kind==='chat' && before.story.pending.key!==game.story.pending?.key){
      for(const node of root.querySelectorAll('.ipad-dialog-layer'))node.hidden=true;
    }
    let stagedPlace=null;
    async function presentPlace(cue){
      const visible=root.querySelector('.ipad-frame');
      const sameMap=stagedPlace===cue.place.mode && cue.place.mode==='world';
      const area=el('div',null,'play-area');area.inert=true;
      const view=gameFrame(area);
      const state={...game,place:cue.place,fight:null,notice:null,story:{...game.story,view:cue.view}};
      const [prepared,transition]=await Promise.allSettled([
        placeScreen({...v,g:state,s:{kind:cue.place.mode},frame:view.frame,showJournal,showTeam,showOptions},area),
        sameMap?null:sceneFade(visible,false,.25),
      ]);
      if(prepared.status==='rejected' || transition.status==='rejected'){
        transition.value?.remove();prepared.value?.();view.dispose();
        throw prepared.reason ?? transition.reason;
      }
      endView();cleanFrame=view.dispose;cleanMap=prepared.value;
      root.replaceChildren(area);root.dataset.screen=cue.place.mode;
      view.resize();view.frame.dispatchEvent(new Event('gamepresented'));
      stagedPlace=cue.place.mode;
      if(!sameMap)await sceneFade(view.frame,true,.25);
      if(stagedPlace==='town' && !matchMedia('(prefers-reduced-motion: reduce)').matches)
        await new Promise(resolve=>setTimeout(resolve,100));
    }
    if(action.kind==='take' && before.notice?.kind==='loot' && before.place.mode==='world' && screen.kind==='chat'){
      // The battle panel closes onto the current map. The queued dialogue
      // starts after its scene transition and the Wait in the original script.
      await presentPlace({place:before.place,view:before.story.view});
    }
    await playStoryEffects(root,cues,v,sound,soundtrack,presentPlace).catch(alertError);
    const battleEntry=!before.fight && !!game.fight;
    const changedPlace=!stagedPlace && before.place.mode!==game.place.mode && ['world','dungeon','town'].includes(screen.kind);
    if(battleEntry || changedPlace)await sceneFade(root.querySelector('.ipad-frame'),false,.25);
    hidePanel();await showGame(faceRight,action.kind==='combatAction' && screen.kind==='combat');
    if(battleEntry || changedPlace || (stagedPlace && !['world','town','dungeon'].includes(screen.kind)))await sceneFade(root.querySelector('.ipad-frame'),true,.25);
    return true;
  } catch(error) {
    for(const layer of root.querySelectorAll('.scene-shade'))layer.remove();
    alertError(error);return false;
  } finally {
    for(const node of previousControls)node.inert=false;
    loading(false);
    resumeEnemy(epoch);
  }
}
async function start(number, replacement, expectedRevision) {
  if(busy)return;
  loading(true);
  try {
    slot=number;const record=await readSlot(catalog.hash,slot);revision=record?.revision || 0;
    if(expectedRevision!==undefined&&revision!==expectedRevision)throw new Error(t('Der Zielspielstand hat sich geändert. Bitte öffne die Spielstandauswahl erneut.','The destination slot changed. Reopen save selection.'));
    const state=replacement || (record?validateSave(record.game,catalog):newBrowserCampaign());
    // Keep the language of a running story branch until the next player selection.
    state.language=language;
    const cues=[],next=await play(catalog,state,null,cue=>cues.push(cue));
    await checkResume(catalog,next.game,next.screen);
    const saved=await writeSlot(catalog.hash,slot,revision,next.game);revision=saved.revision;records[slot-1]=saved;
    sceneFrames=0;game=next.game;screen=next.screen;destination=null;catchSession={};hidePanel();
    await playStoryEffects(root,cues,{c:catalog,g:game,assets,t},sound,soundtrack).catch(()=>{});
    await showGame();
  } catch(error){alertError(error);}
  finally{loading(false);}
}
async function refreshSlots() {
  records=await Promise.all([1,2,3].map(i=>readSlot(catalog.hash,i)));
}
function restoreDialog() {
  const page=launchPanel(t('Sicherung wiederherstellen','Restore a backup'));
  const input=el('input');input.type='file';input.accept='application/json,.json';
  const slots=select([1,2,3].map(n=>[n,t('Spielstand ','Save slot ')+n+(records[n-1]?' · '+t('belegt','occupied'):'')]));
  slots.value=String(Math.max(1,records.findIndex(x=>!x)+1));
  slots.setAttribute('aria-label',t('Zielspielstand','Destination slot'));
  page.append(input,slots);
  let replacement;
  const run=button(t('Sicherung einsetzen','Restore backup'),async()=>{
    if(!replacement)return;
    const id=Number(slots.value);
    if(records[id-1] && !confirm(t('Diesen Spielstand durch die Sicherung ersetzen?','Replace this save slot with the backup?')))return;
    await start(id,replacement,records[id-1]?.revision || 0);
  },'primary');
  run.disabled=true;
  input.onchange=async()=>{
    try {
      run.disabled=true;replacement=null;
      const file=input.files[0];if(!file)return;
      if(file.size>16*1024*1024)throw new Error(t('Die Sicherung ist zu groß.','The save is too large.'));
      replacement=validateSave(JSON.parse(await file.text()),catalog);
      run.disabled=false;
    }catch(error){alertError(error);}
  };
  page.append(run);
}
async function openFile(file,remember) {
  if(!file || busy)return;
  loading(true);status.hidden=true;
  const msg=root.querySelector('.instructions');
  try {
    if(file.size>LIMITS.archive)throw new Error(t('Die IPA ist größer als 256 MiB.','IPA exceeds 256 MiB.'));
    msg.textContent=t('IPA prüfen …','Checking IPA…');
    const opened=await openHunterArchive(await file.arrayBuffer());
    msg.textContent=t('Karten, Fähigkeiten und Questskripte lesen …','Reading maps, abilities and quest scripts…');
    const content=await loadContent(opened,language);
    const slots=await Promise.all([1,2,3].map(i=>readSlot(content.hash,i)));
    assets?.close();archive=opened;catalog=content;assets=createAssets(opened);records=slots;
    if(remember){try{await cacheFile(file);remembered=file;}catch{alertError(t('Die IPA konnte nicht für den nächsten Start gespeichert werden.','The IPA could not be cached for the next launch.'));}}
    await titleScreen();
  } catch(error){msg.textContent=t('Wähle die Hunter-Island-IPA 2.02 von deinem Gerät.','Choose the Hunter Island 2.02 IPA from your device.');alertError(error);}
  finally{loading(false);}
}
async function titleScreen() {
  const wasPlaying=root.dataset.phase==='playing';
  endView();hidePanel();document.documentElement.lang=language;
  document.title='Hunter Island · '+t('Das Grundspiel im Browser','The base game in your browser');
  const main=el('div',null,'landing'),card=el('div',null,'card');
  const titleTools=el('div',null,'title-tools');
  titleTools.append(fullscreenButton(),languageSelect());
  main.append(titleTools);root.dataset.phase=archive?'slots':'import';root.replaceChildren(main);
  if(archive) {
    if (wasPlaying && game) {
      titleStream={seed:withSceneFrames(game).seed};
      sceneFrames=0;
      createCloudLayer(titleStream,'title');
    } else titleStream??=startTitleStream(!records.some(Boolean));
    trackSceneFrames();
    const bg=await assets.url('mainscreenBackground-hd.jpg');if(bg){main.style.setProperty('--title-image','url("'+bg+'")');main.classList.add('has-art');}
    const img=await picture(assets,'hititle.png','Hunter Island','logo');
    main.append(img || el('h1','Hunter Island'),el('p',t('Spielstand wählen','Select a save slot'),'subtitle'),card);
    records.forEach((record,i)=>{
      const btn=button('',()=>start(i+1),'slot'),label=el('span',t('Spielstand ','Save slot ')+(i+1));
      const g=record?.game;
      label.append(el('small',g?(g.place?.poi&&Array.isArray(g.story?.finished)?placeName(catalog,g.place.poi)+' · '+t('Aufträge ','Quests ')+g.story.finished.length:t('Spielstand prüfen','Check save')):t('Neues Spiel','New game')));
      btn.append(label,el('em',g?t('Fortsetzen','Continue'):t('Beginnen','Begin')));card.append(btn);
    });
    const controls=el('div',null,'buttons');
    if(records.some(Boolean))controls.append(button(t('Neues Spiel','New game'),()=>{
      const page=launchPanel(t('Neues Spiel','New game'));
      [1,2,3].forEach(n=>page.append(button(t('Spielstand ','Save slot ')+n,()=>{
        const old=records[n-1];
        if(old && !confirm(t('Diesen Spielstand dauerhaft durch ein neues Spiel ersetzen?','Permanently replace this save slot with a new game?')))return;
        start(n,newBrowserCampaign(),old?.revision || 0);
      })));
    }));
    controls.append(button(t('Sicherung laden','Restore backup'),restoreDialog),button(t('IPA wechseln','Change IPA'),async()=>{
      await soundtrack(null);game=null;catalog=null;archive=null;titleStream=null;assets.close();assets=null;await titleScreen();
    }));
    main.append(controls);soundtrack('Opening1.mp3').catch(()=>{});return;
  }
  const badge=el('div',null,'emblem');badge.setAttribute('aria-hidden','true');
  main.append(badge,el('h1','Hunter Island'),el('p',t('Das Grundspiel im Browser','The base game in your browser'),'subtitle'),card);
  const msg=el('p',t('Wähle deine Hunter-Island-IPA 2.02. Grafiken, Musik und Spielstände bleiben auf diesem Gerät.',
    'Choose your Hunter Island 2.02 IPA. Artwork, music and save games stay on this device.'),'instructions');
  // iOS Files can report an IPA under a different document type. openFile validates its contents.
  const input=el('input');input.hidden=true;input.type='file';
  const remember=el('input');remember.type='checkbox';
  const label=el('label',null,'remember');label.append(remember,document.createTextNode(t('IPA für den nächsten Start merken','Remember the IPA for next time')));
  const pick=button(t('IPA auswählen','Choose IPA'),()=>input.click(),'primary');input.onchange=()=>openFile(input.files[0],remember.checked);
  card.append(msg,pick,input,label);
  if(remembered){
    card.append(button(t('Gemerkte IPA öffnen','Open remembered IPA'),()=>openFile(remembered,false)),
      button(t('Gemerkte IPA entfernen','Forget cached IPA'),async()=>{try{await cacheFile(null);remembered=null;await titleScreen();}catch(e){alertError(e);}}));
  }
}

function showJournal() {
  const page=launchPanel(t('Questbuch','Quest journal')),active=Object.keys(game.story.active);
  for(const key of active) {
    const title=questName(catalog,key),name=key.split('.').at(-1),q=questProgress(catalog.scripts,game.story,key);
    let text=catalog.strings['Quest'+name+'ProgressKey'] || '';
    const counts=[q.current,q.target];text=text.replace(/%d/g,()=>String(counts.shift() ?? q.target));
    const row=el('div',null,'sheet');row.append(el('h3',title));
    const summary=catalog.strings['SummaryQuest'+name+'DescriptionChatKey'];
    if(summary)row.append(el('p',localText(catalog,game.story,'SummaryQuest'+name+'DescriptionChatKey')));
    row.append(el('p',text||q.current+' / '+q.target));page.append(row);
    if(!catalog.scripts.quests[key].arguments.plot && ['town','world','dungeon','building'].includes(screen.kind))
      row.append(button(t('Quest abbrechen','Abandon quest'),async()=>{if(await apply({kind:'abandon',key}))showJournal();}));
  }
  if(!active.length)page.append(el('p',t('Zurzeit kein aktiver Auftrag.','No active quests.')));
  if(game.story.finished.length) {
    const completed=el('details');completed.append(el('summary',t('Abgeschlossen','Completed')+' · '+game.story.finished.length));
    for(const key of game.story.finished)completed.append(el('p',questName(catalog,key)));page.append(completed);
  }
}
async function showTeam() {
  const page=launchPanel(t('Team und Inventar','Party and inventory')),canEdit=screen.kind==='town';
  page.append(el('p',t('Team','Party')+' '+game.team.length+' / '+partyLimit(game,catalog)+' · '+game.license,'statline'));
  const ordered=[...game.team,...game.roster.filter(m=>!game.team.includes(m.id)).map(m=>m.id)];
  for(const id of ordered){
    const member=game.roster.find(m=>m.id===id),mon=catalog.combat.monsters.get(member.monsterId),row=el('div',null,'row');
    const img=await picture(assets,mon.id+'.png','','thumb');if(img)row.append(img);
    const index=game.team.indexOf(id),label=el('div');label.append(el('strong',mon.name),
      el('small',(index<0?t('Bank','Bank'):(index+1)+'. '+t('Platz','slot'))+' · Lv. '+member.level+' · '+['E','D','C','B','A','S'][member.tier]));
    const hp=catalog.combat.maxHp(member.monsterId,member.level,byPath(catalog.items,game.equipped || ''));
    label.append(el('small',(member.hp ?? hp)+' / '+hp+' '+t('KP','HP')+(member.level<99?' · '+(member.xp || 0)+' / '+experienceForNextLevel(member.level)+' XP':'')));
    const knownSkills=mon.skills.filter(skill=>/^(?:usable|passive)/.test(skill.slot));
    if(knownSkills.length){
      const moves=el('details');moves.append(el('summary',t('Fähigkeiten','Abilities')));
      for(const skill of knownSkills)moves.append(el('small',skill.name));label.append(moves);
    }
    row.append(label);
    if(canEdit){
      const swap=async ids=>{if(await apply({kind:'setParty',ids}))await showTeam();};
      if(index>0)row.append(button(t('Vorrücken','Move up'),()=>{const ids=[...game.team];[ids[index-1],ids[index]]=[id,ids[index-1]];swap(ids);}));
      const reserve=game.roster.find(m=>!game.team.includes(m.id));
      if(index>=0&&reserve)row.append(button(t('Zur Bank','Bench'),()=>swap([...game.team.filter(key=>key!==id),reserve.id])));
      if(index<0){
        const position=select(game.team.map((key,i)=>[i,(i+1)+'. '+catalog.combat.monsters.get(game.roster.find(m=>m.id===key).monsterId).name]));
        position.setAttribute('aria-label',t('Platz','slot'));row.append(position,button(t('Eintauschen','Swap in'),()=>{
          const ids=[...game.team];ids[Number(position.value)]=id;swap(ids);
        }));
      }
      if(game.roster.length>1){
        const release=button(t('Freilassen','Release'),async()=>{
          const warning=catalog.strings.ConfirmDestroyMessageKey || t('Dieses Archedion endgültig freilassen?','Permanently release this Arkadion?');
          if(confirm(mon.name+' · '+warning.replace(/%@/g,mon.name)) && await apply({kind:'release',id}))await showTeam();
        });row.append(release);
      }
    }
    page.append(row);
  }
  page.append(el('h3',t('Inventar','Inventory')),el('p',game.wallet.silver+' '+t('Silber','silver')+' · '+game.wallet.gold+' '+t('Gold','gold')));
  for(const [type,quantity] of Object.entries(game.inventory).filter(([,n])=>n>0)){
    const row=el('div',null,'row');row.append(el('span',itemName(catalog,type)+' × '+quantity));
    if(type===game.equipped)row.append(el('small',t('Angelegt','Equipped')));
    else if(canEdit && byPath(catalog.items,type)?.slot==='License1')row.append(button(t('Anlegen','Equip'),async()=>{if(await apply({kind:'equip',type}))await showTeam();}));
    page.append(row);
  }
  if(game.totems.length)page.append(el('p',t('Totems','Totems')+' · '+game.totems.join(', ')));
}
function showOptions() {
  const page=launchPanel(t('Spielmenü','Game menu'));
  const v={c:catalog,g:game,assets,t};
  function volume(label,key,value,change){
    const row=el('label',label,'row'),slider=el('input');slider.type='range';slider.min='0';slider.max='1';slider.step='.05';slider.value=String(value);
    slider.oninput=()=>{change(Number(slider.value));storeSetting(key,slider.value);};row.append(slider);return row;
  }
  page.append(button(t('Monsterbuch','Monsterpedia'),()=>showBestiary(v,launchPanel(t('Monsterbuch','Monsterpedia'))).catch(alertError)),
    button(t('Inselkarte','Island map'),()=>showMap(v,launchPanel(t('Inselkarte','Island map')),destination,id=>{
      destination=id;hidePanel();showGame().catch(alertError);
    }).catch(alertError)),
    fullscreenButton(),button(t('Spielstand exportieren','Export save'),exported),
    button(t('Zum Titelbild','Return to title'),async()=>{hidePanel();await refreshSlots();await titleScreen();}),
    button(muted?t('Ton einschalten','Enable sound'):t('Ton ausschalten','Mute sound'),async()=>{
      muted=!muted;storeSetting('muted',String(muted));await soundtrack(muted?null:songForScreen());showOptions();
    }),volume(t('Musik','Music'),'music',music.volume,value=>{music.volume=value;}),
    volume(t('Geräusche','Sound effects'),'effects',effectVolume,value=>{effectVolume=value;}));
}
async function showCatch(challenge){
  const page=launchPanel(t('Fangauftrag','Capture challenge'));
  for(const entry of challenge.targets){
    const monster=catalog.combat.monsters.get(entry.id),row=el('div',null,'row');
    const art=await picture(assets,entry.id+'.png','','thumb');
    if(art)row.append(art);
    row.append(el('span',monster.name),el('small',catalog.strings[entry.found?'HaveCatchQuestMonsterTitleKey':'NotHaveCatchQuestMonsterTitleKey']));
    page.append(row);
  }
  if(challenge.canClaim)page.append(button(t('Belohnung abholen','Claim reward'),()=>apply({kind:'claimCatch'}),'primary'));
  else page.append(el('p',challenge.claimed?t('Abgeschlossen','Completed'):catalog.strings.CatchQuestNotFinishedMessageKey));
}
function songForScreen() {
  if(game.story.musicBlocked)return null;
  if(screen.kind==='egg' && !screen.egg.prize)return screen.egg.fever?'Fever1.mp3':'Casino1.mp3';
  if(game.fight?.battle.state.phase==='finished'&&game.fight.battle.state.winner==='player')return 'Win1.mp3';
  if(game.fight)return game.fight.battle.encounter.music ?? (game.fight.battle.encounter.enemies.some(e=>e.boss)?'BossBattle1.mp3':'Battle1.mp3');
  if(game.place.mode==='town')return 'Town1.mp3';
  return game.place.mode==='dungeon'?'Dungeon1.mp3':'Field1.mp3';
}
function resumeEnemy(token) {
  const state=game?.fight?.battle.state,actor=state?.combatants.find(row=>row.id===state.actorId);
  if(root.dataset.phase!=='playing'||screen?.kind!=='combat'||state?.phase!=='awaiting-command'||
     !(actor?.side==='enemy'||actor?.berserk||actor?.spirit))return;
  clearTimeout(enemyTimer);
  enemyTimer=setTimeout(()=>{if(epoch===token&&!dialog.open&&!busy)apply({kind:'combatAction',action:{kind:'enemy'}});},600);
}
dialog.addEventListener('close',()=>resumeEnemy(epoch));
async function showGame(faceRight=false,continuingBattle=false) {
  const previous=continuingBattle?root.querySelector('.ipad-battle'):null;
  endView();
  const token=epoch;root.dataset.phase='playing';
  trackSceneFrames();
  const header=el('header',null,'topbar'),brand=el('div',null,'brand'),tools=el('nav',null,'tools');
  brand.append(document.createTextNode('Hunter Island'),el('span',placeName(catalog,game.place.poi),'crumb'));
  tools.append(button(t('Questbuch','Journal'),showJournal),button(t('Team','Party'),()=>showTeam().catch(alertError)),fullscreenButton(),button(t('Menü','Menu'),showOptions));
  header.append(brand,tools);
  const area=el('div',null,'play-area');
  const v={c:catalog,g:game,s:screen,slot,assets,t,act:apply,destination,catchSession,showOptions,showJournal,faceRight,
    showTeam:()=>showTeam().catch(alertError),showCatch:status=>showCatch(status).catch(alertError)};
  const view=['chat','question','canvas','egg','loot','reward','combat','world','town','dungeon'].includes(screen.kind)?gameFrame(area):null;
  if(view){v.frame=view.frame;cleanFrame=view.dispose;}
  if(screen.kind==='combat') {
    const details=el('div',null,'battle-controls');area.append(details);
    renderCombat(details,{content:catalog.combat,battle:game.fight.battle,onAction:action=>apply({kind:'combatAction',action}),
      onContinue:()=>apply({kind:'combatEnd'}),imageURL:assets.url,language});
    await battleScene(v,v.frame);
  } else if(screen.kind==='waypoint'){
    const box=el('section',null,'command-panel'),options=el('div',null,'buttons');
    box.append(el('h2',t('Wegpunkt wählen','Choose a waypoint')));
    for(const n of screen.options)options.append(button(t('Ebene ','Floor ')+n,()=>apply({kind:'waypoint',floor:n})));
    box.append(options);area.append(box);
  } else if(['world','town','dungeon'].includes(screen.kind))cleanMap=await placeScreen(v,area);
  else if(screen.kind==='building')await buildingScreen(v,area);
  else if(['egg','reward','loot','received','levelItem'].includes(screen.kind))await rewardScreen(v,area);
  else await storyScreen(v,area);
  if(['combat','world','dungeon','town'].includes(screen.kind)){
    const hints=[];
    for(const layer of game.story.view.canvases){
      if(layer.file==='TapToMoveCanvas.plist'){
        hints.push(t('Wähle einen benachbarten Wegpunkt auf der Karte.','Choose a neighboring waypoint on the map.'));continue;
      }
      if(layer.file==='TapToMoveDungeonCanvas.plist'){
        hints.push(t('Wähle einen benachbarten Raum, um weiterzugehen.','Choose an adjacent room to move.'));continue;
      }
      const def=await catalog.archive.readPlist(layer.file);
      for(const node of Object.values(def.children || {}))if(node.class==='CCLabelTTF' && node.localizationKey)
        hints.push(localText(catalog,game.story,node.localizationKey));
    }
    if(hints.length && screen.kind!=='combat')area.append(el('p',hints.join(' '),'tutorial-hint'));
  }
  const battlefield=view?.frame.querySelector('.ipad-battle');
  carryBattleEffects(previous,battlefield);
  root.dataset.screen=screen.kind;root.replaceChildren(...(view?[area,header]:[header,area]));
  continueBattleView(battlefield,previous,!!previous && !previous.querySelector('.ipad-fighter.ipad-acting'));
  if(view){view.resize();view.frame.dispatchEvent(new Event('gamepresented'));window.scrollTo(0,0);}
  if(screen.kind==='combat')resumeEnemy(token);
  soundtrack(songForScreen()).catch(()=>{});
}
async function boot() {
  try {remembered=await readFile();}catch{/* File selection still explains errors on opening a slot. */}
  await titleScreen();
}
boot().catch(alertError);
