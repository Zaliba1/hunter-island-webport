import * as Scripts from './events.mjs';
import * as Combat from './combat.mjs';
import { allowWildSpawn, pickFixed, entryRoom, stepRoom } from './world.mjs';
import { random, unique, byPath, addMember, healParty, creditItem, rollTreasure, purchase,
  prepareEgg, startEggBrake, spinEgg, collectEgg, setParty, updateFormation, equip, fuse } from './inventory.mjs';
import { learnedRecipeCount,warpDestinations } from './bazaar.mjs';
import {claimDungeonCatch} from './dungeon-catches.mjs';
import { beginLicenseBattle,beginTournamentRound,finishTournamentRound,claimTournamentPrize,tournamentStatus,licenseEligibility } from './tournaments.mjs';
import { FORMAT, VERSION } from './save.mjs';
import { questName, placeName } from './content.mjs';
import {enterMapScene,permuteTable} from './scene-random.mjs';

const cards = ['Usables.Card','Usables.CardSilver','Usables.CardGold'];
const extend = (source,...path) => Scripts.scriptRef(source.file,...source.path,...path);
const townRef = (id,...path) => Scripts.scriptRef('Towns.plist',id,...path);
const selectedParty = game => game.team.map(id => game.roster.find(member => member.id === id));
export function newCampaign(catalog, seed=0) {
  const start = catalog.world.start;
  const story = Scripts.newStory();
  Scripts.queueEvent(story,'NewGame');
  return {
    format:FORMAT, version:VERSION, source:catalog.hash, seed, rngVersion:1, language:catalog.language,
    story, place:{mode:'town',poi:start}, lastTown:start, visited:[start], traveled:[start], tasks:[],
    roster:[], team:[], known:[], nextMember:1, nextNote:1, inventory:{}, equipped:null,
    notes:{}, recipes:[], totems:[], spiritXp:{}, energy:0, usedTotems:[], license:catalog.settings.startingLicense, eggQueue:[],
    wallet:{silver:1000,gold:250,tickets:0,diamonds:0},
    fought:{}, uniques:[], poiRefresh:{}, floors:{}, waypoints:{}, arena:{bracket:0,round:0},
    fight:null,menu:null,notice:null,
  };
}
export function facts(c,g) {
  const place = g.place;
  return {language:g.language,recipeCount:learnedRecipeCount(g),
    locationId:place.mode === 'dungeon' ? [place.file,place.floor,place.room].join('/') : place.poi};
}
function record(c,g,action) { Scripts.recordQuestAction(c.scripts,g.story,action); }
function recordRoster(c,g) {
  for (const member of g.roster) record(c,g,{kind:'monster',id:member.monsterId,level:member.level});
}
// Player.canUseQuestKey: keeps a formation available up to the actual quest turn-in.
const activeQuest = (c,g,key) => Object.hasOwn(g.story.active,key);
const eligible = (c,g,conditions) => Scripts.checkConditions(conditions,g.story,facts(c,g));
async function sourceValue(c,ref) {
  let node = await c.archive.readPlist(ref.file);
  for (const part of ref.path) node = node!=null && Object.hasOwn(node,part) ? node[part] : undefined;
  if (node == null) throw new Error('Daten fehlen: ' + [ref.file,...ref.path].join(' / '));
  return node;
}

function detach(g) {
  const flow = {queue:g.story.queue,pending:g.story.pending,view:g.story.view,tasks:g.tasks};
  g.story.queue = []; g.story.pending = null;
  g.story.view = {background:null,backgrounds:[],canvases:[]};
  g.tasks = [];
  return flow;
}
function restore(g,flow) {
  g.story.queue = flow.queue; g.story.pending = flow.pending;
  g.story.view = flow.view; g.tasks = flow.tasks;
}
function scriptTask(ref) { return {kind:'script',ref}; }
function appendHooks(g,fixed,source,keys) {
  if (!fixed || !source) return;
  for (const key of keys) if (fixed[key]) g.tasks.push(scriptTask(extend(source,key)));
}
function townArrival(c,g,id,runEntry=true) {
  if (!c.world.towns[id]) throw new Error('Unbekannte Stadt: ' + id);
  g.place = {mode:'town',poi:id}; g.lastTown = id; g.menu = null;
  enterMapScene(g,'town');
  unique(g.visited,id); unique(g.traveled,id);
  healParty(g,c);
  g.poiRefresh = {};
  g.floors = {};
  g.energy = 0;
  g.usedTotems = [];
  record(c,g,{kind:'visit',town:id});
  if (runEntry && c.world.towns[id].enterEvents?.length)
    Scripts.queueEvent(g.story,townRef(id,'enterEvents'));
}
function worldArrival(c,g,id,scripted) {
  const point = c.world.points.get(id);
  if (!point) throw new Error('Unbekannter Wegpunkt: ' + id);
  unique(g.traveled,id); g.menu = null;
  g.place = {mode:'world',poi:id};
  enterMapScene(g,'world');
  Scripts.notifyStory(g.story,'movedToPOI');
  if (point.town && !scripted) { townArrival(c,g,id); return; }
  if (point.args.enterEvents?.length) Scripts.queueEvent(g.story,extend(point.source,'arguments','enterEvents'));
  if (point.args.encounters) g.tasks.unshift({kind:'poiEncounter',id});
}
function refreshKey(g,id) { return g.poiRefresh.cleared?.includes(id) ?? false; }
async function encounterAt(c,g,table,context,force=false) {
  if (!table?.monsterPopulator || !g.team.length) return;
  const picked = pickFixed(table, {random:() => random(g), eligible:condition => eligible(c,g,condition),
    completed:key => g.uniques.includes(key), active:key => activeQuest(c,g,key),
    used:new Set(context.used || [])});
  if (!picked && (!table.monsterPopulator.arguments.types?.length ||
      (!force && !allowWildSpawn(c.world,g.poiRefresh,g.place.poi,() => random(g))))) return;
  await startFight(c,g,table,picked,context);
}
async function startFight(c,g,table,picked,context) {
  const fixed = picked?.fixed, source = picked?.fixedSource;
  const treasure = fixed?.treasureData ?? table.treasurePopulator?.arguments?.treasureData;
  let items;
  const tableStream=g.sceneRandom?.tables;
  const tierOrder=g.referenceOrder?.tiers ?? (tableStream && permuteTable(c.combat.wildTiers.map(row=>row.tier),tableStream));
  const encounter = Combat.createEncounter(c.combat,table.monsterPopulator,{
    fixed,challengeLevel:table.challengeLevel,blockCapture:table.blockCapture,seed:g.seed,tierOrder,
    blockSpirits:context.blockSpirits,allowRetreat:context.allowRetreat,
    background:context.background || c.world.points.get(g.place.poi)?.background || c.settings.defaultCombatBackground,
    beforeTiers(encounter,word) {
      items = rollTreasure(treasure,table.challengeLevel,()=>word()/4294967296);
      const boss = encounter.enemies.some(enemy=>enemy.boss);
      encounter.music = (boss?'BossBattle':'Battle')+(1+word()%(boss?3:6))+'.mp3';
    },
  });
  const abilityOrder=g.referenceOrder?.abilities ?? (tableStream && Object.fromEntries(encounter.enemies.map(enemy=>{
    const slots=c.combat.monsters.get(enemy.monsterId).skills.map(skill=>skill.slot).filter(slot=>/^usable\d+$/.test(slot));
    return [enemy.id,permuteTable(slots,tableStream)];
  })));
  const battle = Combat.beginCombat(c.combat,encounter,selectedParty(g),{
    visitedTownCount:g.visited.length, abilityOrder, wallet:g.wallet, cards:Object.fromEntries(cards.map((id,i) => [i+1,g.inventory[id] || 0])),
    highestBenchLevel:Math.max(...g.roster.map(member => member.level)),
    ocarina:byPath(c.items,g.equipped || ''),
    hero:g.story.heroType || 'male_01', energy:g.energy, usedTotems:g.usedTotems, spiritXp:g.spiritXp, totems:g.totems,
  });
  g.seed = battle.seed;
  g.menu = null;
  const flow = detach(g);
  g.fight = {battle,flow,context,fixedSource:source || null,uniqueKey:picked?.uniqueKey,
    index:picked?.index,questKey:fixed?.questKey,level:table.challengeLevel,items,
    treasure:!fixed?.treasureData && table.treasurePopulator?.arguments?.treasureData
      ? extend(table.treasureSource,'arguments','treasureData') : null, handledScript:null};
  appendHooks(g,fixed,source,['preBattleEvent','startEvent']);
}
async function explicitFight(c,g,source,level,background,context) {
  const monsterPopulator = await sourceValue(c,source);
  const table = {ordinal:1,challengeLevel:level,monsterPopulator,monsterSource:source,blockCapture:false};
  await encounterAt(c,g,table,{...context,background},true);
  return Boolean(g.fight);
}
function combatStep(c,g,action) {
  const battle = {...g.fight.battle,seed:g.seed,visitedTownCount:g.visited.length};
  let performed=action;
  const next = action.kind === 'enemy' ? Combat.takeEnemyTurn(c.combat,battle,choice=>{performed=choice;}) : Combat.takeCombatAction(c.combat,battle,action);
  g.fight.battle = next;
  g.seed = next.seed;
  return performed;
}
function finishPlace(g,context,index) {
  if (context.kind === 'poi') {
    g.fought[context.id] = (g.fought[context.id] || 0) + 1;
    unique(g.poiRefresh.cleared ??= [],context.id);
  }
  if (context.kind === 'dungeon') {
    const visit = g.floors[context.key];
    unique(visit.cleared,context.room);
    if (Number.isInteger(index)) unique(visit.used,index);
  }
}
async function finishCombat(c,g) {
  const fight = g.fight;
  const report = Combat.combatResult(c.combat,fight.battle);
  if (!report?.outcome) throw new Error('Der Kampf ist noch nicht entschieden.');
  const win = report.outcome === 'win', ctx = fight.context;
  g.energy=report.energy;g.spiritXp=report.spiritXp;g.usedTotems=report.usedTotems;
  for (const [currency,cost] of Object.entries(report.spent)) g.wallet[currency] -= cost;
  cards.forEach((card,i) => { if (report.consumedCards?.[i+1]) g.inventory[card] -= report.consumedCards[i+1]; });
  for (const after of report.party) {
    const member = g.roster.find(m => m.id === after.id);
    if (!member) throw new Error('Kampfergebnis enthält einen unbekannten Teilnehmer.');
    Object.assign(member,after); unique(g.known,member.monsterId);
  }
  const fixed = fight.fixedSource ? await sourceValue(c,fight.fixedSource) : null;
  Scripts.notifyStory(g.story,'battleOver');
  g.fight = null;
  if (win) {
    if (fight.uniqueKey) unique(g.uniques,fight.uniqueKey);
    finishPlace(g,ctx,fight.index);
    record(c,g,{kind:'victory',questKey:fight.questKey});
    for (const capture of report.captures || []) {
      addMember(g,c,capture.monsterId,capture.level,capture.tier);
      record(c,g,{kind:'capture',id:capture.monsterId});
    }
    if (ctx.kind === 'license') {g.license = ctx.license;updateFormation(g,c);}
    if (ctx.kind === 'arena') finishTournamentRound(c,g,ctx,report.outcome);
    appendHooks(g,fixed,fight.fixedSource,['winEvent']);
    const loot = fixed?.treasureData ? extend(fight.fixedSource,'treasureData') : fight.treasure;
    if(loot && (fight.items == null || fight.items.length))
      g.tasks.push({kind:'loot',ref:loot,level:fight.level,items:fight.items});
    appendHooks(g,fixed,fight.fixedSource,['postBattleWinEvent']);
  } else {
    appendHooks(g,fixed,fight.fixedSource,['loseEvent','lossEvent','postBattleLoseEvent']);
  }
  recordRoster(c,g);
  appendHooks(g,fixed,fight.fixedSource,['postBattleCommonEvent']);
  g.tasks.push({kind:'returnFight',flow:fight.flow,outcome:report.outcome,context:ctx.kind});
}

export async function dungeonView(c,g) {
  const place = g.place;
  const dungeon = await c.world.dungeon(place.file), floor = dungeon.floor(place.floor);
  const key = place.file + '/' + place.floor, saved = g.floors[key];
  // The deterministic geometry is reconstructed from one seed per floor.
  c.layouts ??= new Map();
  const cacheKey = key + '/' + saved.seed;
  let layout = c.layouts.get(cacheKey);
  if (!layout) {
    if (c.layouts.size > 24) c.layouts.clear();
    layout = floor.layout(saved.seed); c.layouts.set(cacheKey,layout);
  }
  return {dungeon,floor,layout,key,saved};
}
async function useZone(c,g,zone) {
  const args = zone?.arguments;
  if (!args || !eligible(c,g,args.conditions)) throw new Error('Der Übergang ist gesperrt.');
  if (args.town) { townArrival(c,g,args.town.type); return; }
  if (args.world) { worldArrival(c,g,args.targetZoneChange,true); return; }
  if (!args.dungeon) throw new Error('Unbekanntes Übergangsziel.');
  const dungeon = await c.world.dungeon(args.dungeon), n = Number(args.dungeon.dungeonLevel || 1);
  const known=g.waypoints?.[dungeon.file] || [];
  if(g.place.mode!=='dungeon' && known.some(floor=>floor!==n)){
    g.menu=null;
    g.notice={kind:'waypoint',file:dungeon.file,entryFloor:n,target:args.targetZoneChange,
      options:[...new Set([n,...known.filter(f=>f<=dungeon.lastFloor)])].sort((a,b)=>a-b)};
    return;
  }
  await enterFloor(c,g,dungeon,n,args.targetZoneChange);
}
async function enterFloor(c,g,dungeon,n,target,viaWaypoint=false) {
  enterMapScene(g,null);
  const key = dungeon.file + '/' + n;
  const isNew = !g.floors[key];
  const saved = g.floors[key] ??= {seed:g.seed || 1,visited:[],cleared:[],looted:[],used:[]};
  g.place = {mode:'dungeon',poi:g.place.poi,file:dungeon.file,floor:n,room:0};
  g.menu = null;
  const view = await dungeonView(c,g);
  if (isNew) g.seed = view.layout.endSeed;
  const marker=viaWaypoint && view.layout.rooms.find(room=>room.waypoint);
  g.place.room = marker ? marker.id : entryRoom(view.layout,target);
  unique(saved.visited,g.place.room);
  for (const event of view.floor.floorEvents) g.tasks.push(scriptTask(event.source));
  if (view.floor.enterEvents.length) Scripts.queueEvent(g.story,view.floor.enterSource);
  Scripts.notifyStory(g.story,'dungeonLoaded');
}
async function moveRoom(c,g,to) {
  const {floor,layout,key,saved,dungeon} = await dungeonView(c,g);
  const move = stepRoom(layout,{room:g.place.room,visited:saved.visited},to);
  g.place.room = move.room; saved.visited = move.visited;
  Scripts.notifyStory(g.story,'dungeonRoomChanged');
  const room = layout.rooms[to];
  if(room.waypoint){
    g.waypoints ??= {};
    unique(g.waypoints[dungeon.file] ??= [],g.place.floor);
  }
  if (room.encounter && !saved.cleared.includes(to)) {
    await encounterAt(c,g,floor,{kind:'dungeon',key,room:to,used:saved.used,background:dungeon.rendererData?.combatBackground},true);
  }
  // Treasure is collected in the room after combat, or directly in an unguarded room.
}
async function roomTreasure(c,g) {
  const {floor,layout,saved} = await dungeonView(c,g);
  const room = layout.rooms[g.place.room];
  if (!room.treasure || saved.looted.includes(room.id) || room.encounter && !saved.cleared.includes(room.id))
    throw new Error('Hier ist kein zugänglicher Schatz.');
  if (!floor.treasurePopulator?.arguments?.treasureData) throw new Error('Die Beutedefinition fehlt.');
  g.tasks.push({kind:'loot',ref:extend(floor.treasureSource,'arguments','treasureData'),level:floor.challengeLevel});
  unique(saved.looted,room.id);
}

export async function visibleBuildings(c,g) {
  const town = c.world.towns[g.place.poi];
  if (!town || g.place.mode !== 'town') return [];
  const result = [];
  for (const [index,b] of town.buildings.entries()) {
    if (!b.class || !eligible(c,g,b.conditions)) continue;
    const ref = townRef(g.place.poi,'buildings',index,'enterEvents');
    let hasEvent = false;
    if (b.enterEvents?.length) hasEvent = await Scripts.canRunEvent(c.scripts,g.story,ref,facts(c,g));
    if (b.class === 'GameFlowEventsMenuItem' && !hasEvent) continue;
    result.push({index,b,hasEvent,ref});
  }
  return result;
}
async function openBuilding(c,g,index) {
  const found = (await visibleBuildings(c,g)).find(row => row.index === index);
  if (!found) throw new Error('Das Gebäude ist noch geschlossen.');
  const {b,ref,hasEvent} = found;
  if (hasEvent) { Scripts.queueEvent(g.story,ref); return; }
  if (b.class === 'ArenaMenuItem' && tournamentStatus(c,g).phase === 'complete') {
    Scripts.queueEvent(g.story,tournamentStatus(c,g).event); return;
  }
  if (b.class === 'ZoneChangeMenuItem') { await useZone(c,g,b.arguments.zoneChange); return; }
  if (b.class === 'AskQuestionMenuItem' && b.arguments.promptEvent)
    Scripts.queueEvent(g.story,townRef(g.place.poi,'buildings',index,'arguments','promptEvent'));
  g.menu = {kind:b.class,index};
}
export function building(c,g) {
  return c.world.towns[g.place.poi]?.buildings[g.menu?.index];
}
export function offers(c,g) {
  const original = building(c,g)?.arguments?.shopInventory || {};
  const global = c.settings.globalStore;
  return [global.preTown,original.town,global.postTown,global.recipes].flatMap(list => list || []);
}
export const guildEligibility = licenseEligibility;
async function guildBattle(c,g,kind) {
  const encounter = kind === 'license' ? beginLicenseBattle(c,g) : beginTournamentRound(c,g);
  await explicitFight(c,g,encounter.ref,encounter.level,encounter.background,encounter.context);
}
async function runTask(c,g,task) {
  switch (task.kind) {
    case 'script': Scripts.queueEvent(g.story,task.ref); break;
    case 'poiEncounter': {
      if (g.place.mode !== 'world' || g.place.poi !== task.id || refreshKey(g,task.id)) break;
      const table = await c.world.encounterTable(task.id,(g.fought[task.id] || 0) + 1);
      await encounterAt(c,g,table,{kind:'poi',id:task.id}); break;
    }
    case 'loot':
      g.notice = {kind:'loot',ref:task.ref,level:task.level,items:task.items}; break;
    case 'returnFight':
      restore(g,task.flow);
      if (g.story.pending?.kind === 'battle') {
        await Scripts.resolveEffect(c.scripts,g.story,{outcome:['retreat','draw'].includes(task.outcome) ? 'loss' : task.outcome});
      }
      if (task.outcome === 'loss' || task.outcome === 'draw') {
        // A defeat abandons the encounter chain. The player can return and attempt it again.
        detach(g); townArrival(c,g,g.lastTown,false);
      } else if (['license','arena'].includes(task.context)) townArrival(c,g,g.lastTown);
      break;
    default: throw new Error('Unbekannter Kampagnenschritt: ' + task.kind);
  }
}

// Advance autonomous consequences but pause on every choice, line of dialogue and player turn.
// Callers commit the entirety of a command and this pump together.
export async function advance(c,g,present=() => {}) {
  for (let steps=0; steps<1024; steps++) {
    if (g.notice) {
      if (g.notice.kind === 'loot') {
        g.notice.items ??= rollTreasure(await sourceValue(c,g.notice.ref),g.notice.level ?? 1,()=>random(g));
        if (!g.notice.items.length) {g.notice=null;continue;}
        return g.notice;
      }
      return g.notice;
    }
    if (g.eggQueue.length) return {kind:'egg',egg:prepareEgg(g,c)};
    if (g.levelUps>0) return {kind:'levelItem',eligible:g.roster.filter(m=>m.level<99).map(m=>m.id)};
    const effect = await Scripts.nextEffect(c.scripts,g.story,facts(c,g));
    switch (effect.kind) {
      case 'reward':
        g.story.pending.items ??= rollTreasure(effect.treasureData,effect.challengeLevel || 1,()=>random(g));
        return {...effect,items:g.story.pending.items};
      case 'presentation':
        present(effect);
        await Scripts.resolveEffect(c.scripts,g.story); continue;
      case 'party':
        // ShowBattingOrder adds the living party to the current scene and calls next immediately.
        g.story.view.showBattingOrder=true;
        await Scripts.resolveEffect(c.scripts,g.story); continue;
      case 'monster': {
        const {type,arguments:args} = effect.creationData;
        const member = addMember(g,c,type,Number(args?.jobArguments?.level || 1),Number(args?.tier ?? 0));
        updateFormation(g,c,[member.id,...g.team]);
        record(c,g,{kind:'monster',id:member.monsterId,level:member.level});
        await Scripts.resolveEffect(c.scripts,g.story,{applied:true}); continue;
      }
      case 'move':
        await Scripts.resolveEffect(c.scripts,g.story);
        delete g.story.view.showBattingOrder;
        if (effect.to === 'town') townArrival(c,g,effect.town || g.lastTown);
        else worldArrival(c,g,effect.poi || g.lastTown,true);
        present({type:'PlaceScene',place:{...g.place},view:structuredClone(g.story.view)});
        continue;
      case 'battle': {
        const level = Number(effect.challengeLevel ?? 1);
        const src = extend(effect.ref,'arguments','monsterPopulator');
        // StartBattleGameFlowEvent calls next when the population has no eligible encounter.
        if (!await explicitFight(c,g,src,level,effect.combatBackground,{kind:'script'}))
          await Scripts.resolveEffect(c.scripts,g.story,{outcome:'noEncounter'});
        continue;
      }
      case 'abortBattle':
        if (!g.fight) throw new Error('Das Skript erwartet einen laufenden Kampf.');
        combatStep(c,g,{kind:'abort'});
        await Scripts.resolveEffect(c.scripts,g.story); continue;
      case 'idle': break;
      default: return effect;
    }
    if (g.tasks.length) { await runTask(c,g,g.tasks.shift()); continue; }
    if (g.fight) {
      const fight = g.fight, battle = fight.battle;
      if (battle.state.phase === 'finished' && battle.state.winner === 'player' &&
          battle.encounter.enemies.every(enemy=>battle.state.combatants.some(m=>m.id===enemy.id && m.captured))) {
        await finishCombat(c,g);continue;
      }
      if (battle.script && fight.handledScript !== battle.script.time) {
        fight.handledScript = battle.script.time;
        Scripts.queueEvent(g.story,extend(fight.fixedSource,'tuEvents',String(battle.script.time))); continue;
      }
      if (battle.script) {
        combatStep(c,g,{kind:'resume'}); continue;
      }
      return {kind:'combat'};
    }
    if (g.menu) return {kind:'building',menu:g.menu};
    return {kind:g.place.mode};
  }
  throw new Error('Die Kampagne hat innerhalb von 1024 Schritten keine Eingabe erreicht.');
}

async function actInBuilding(c,g,a) {
  const b = building(c,g), args = b?.arguments ?? {};
  if (a.kind === 'leave') { g.menu = null; return; }
  switch (g.menu.kind) {
    case 'StoreMenuItem': {
      const offer = offers(c,g)[a.index];
      if (a.kind !== 'buy' || !offer) break;
      purchase(g,c,offer,a.quantity); return;
    }
    case 'TownWarpMenuItem':
      if (a.kind === 'warp' && warpDestinations(c,g).includes(a.id)) { townArrival(c,g,a.id); return; }
      break;
    case 'MonsterCombineMenuItem':
      if (a.kind === 'fuse') { fuse(g,c,a.recipe,a.ids);recordRoster(c,g);return; }
      break;
    case 'AskQuestionMenuItem':
      if (a.kind === 'answer') {
        const answer = String(a.value).trim().toLocaleLowerCase();
        const correct = Object.keys(args.answerEvents || {}).find(key => c.strings[key]?.toLocaleLowerCase() === answer);
        Scripts.queueEvent(g.story,townRef(g.place.poi,'buildings',g.menu.index,'arguments',
          ...(correct ? ['answerEvents',correct] : ['defaultAnswerEvent'])));
        g.menu=null;return;
      }
      break;
    case 'ArenaMenuItem':
      if (a.kind === 'arena') {await guildBattle(c,g,a.kind);return;}
      if (a.kind === 'prize') {
        const loot=claimTournamentPrize(c,g);
        if(loot)g.tasks.push(loot);
        g.menu=null;return;
      }
      break;
    case 'ChallengeQuestMenuItem': case 'TavernMenuItem':
      if (a.kind === 'license' && g.menu.kind === 'TavernMenuItem') {await guildBattle(c,g,a.kind);return;}
      if (!args.quests?.includes(a.key)) break;
      if (a.kind === 'offer' && Scripts.canOfferQuest(c.scripts,g.story,a.key,facts(c,g))) {
        Scripts.queueQuestOffer(g.story,a.key);g.menu=null;return;
      }
      if (a.kind === 'turnIn' && Scripts.canTurnInQuest(c.scripts,g.story,a.key)) {
        Scripts.queueQuestTurnIn(g.story,a.key);g.menu=null;return;
      }
      break;
  }
  throw new Error('Diese Gebäudeaktion steht nicht zur Verfügung.');
}

async function respond(c,g,screen,a) {
  if(a.kind==='abandon' && ['town','world','dungeon','building'].includes(screen.kind)){
    if(!Object.hasOwn(g.story.active,a.key) || c.scripts.quests[a.key].arguments.plot)
      throw new Error('Dieser Auftrag kann nicht abgebrochen werden.');
    delete g.story.active[a.key];return;
  }
  switch (screen.kind) {
    case 'waypoint':
      if(a.kind==='waypoint' && screen.options.includes(a.floor)){
        g.notice=null;
        if(screen.inRoom && a.floor===screen.entryFloor)return;
        const dungeon=await c.world.dungeon(screen.file);
        await enterFloor(c,g,dungeon,a.floor,screen.target,a.floor!==screen.entryFloor);return;
      }
      break;
    case 'question': case 'chat': case 'canvas': case 'party':
      if (a.kind === 'respond') { await Scripts.resolveEffect(c.scripts,g.story,a); return; }
      break;
    case 'loot': case 'reward':
      if (a.kind === 'take') {
        for(const item of screen.items)creditItem(g,c,item.type,item.args);
        if (screen.kind === 'reward') await Scripts.resolveEffect(c.scripts,g.story,{applied:true});
        recordRoster(c,g);
        g.notice=null;
        return;
      }
      break;
    case 'received': if (a.kind === 'continue') { g.notice=null;return; } break;
    case 'levelItem':
      if(a.kind==='levelUp' && screen.eligible.includes(a.id)){
        const member=g.roster.find(m=>m.id===a.id);
        Object.assign(member,Combat.levelUpFromItem(c.combat,member,byPath(c.items,g.equipped || '')));
        unique(g.known,member.monsterId);recordRoster(c,g);g.levelUps--;return;
      }
      if(a.kind==='continue' && !screen.eligible.length){g.levelUps--;return;}
      break;
    case 'egg':
      if (a.kind === 'brakeEgg') {startEggBrake(g,c,a.elapsed,a.position);return;}
      if (a.kind === 'spin') {spinEgg(g,c,a.slot);return;}
      if (a.kind === 'feed') {
        const egg=g.eggQueue[0],member=g.roster.find(m=>m.id===a.id);
        if(!egg.prize?.monsterId || !member || (egg.args?.blockFeed ?? byPath(c.items,egg.type).blockFeed))
          throw new Error('Dieses Ei kann nicht verfüttert werden.');
        Object.assign(member,Combat.feedEggMonster(c.combat,member,egg.prize,byPath(c.items,g.equipped || '')));
        unique(g.known,egg.prize.monsterId);unique(g.known,member.monsterId);
        record(c,g,{kind:'monster',id:egg.prize.monsterId,level:egg.prize.level});
        recordRoster(c,g);g.eggQueue.shift();return;
      }
      if (a.kind === 'keep' || a.kind === 'sell') {collectEgg(g,c,a.kind);recordRoster(c,g);return;}
      break;
    case 'combat':
      if (a.kind === 'combatEnd') {await finishCombat(c,g);return;}
      if (a.kind === 'combatAction') {
        const performed=combatStep(c,g,a.action);
        if(a.action.kind==='skill')Scripts.notifyStory(g.story,'enemyOrderSet');
        if (a.action.kind === 'capture' && g.fight.battle.state.combatants.some(m=>m.id===a.action.targetId && m.captured))
          Scripts.notifyStory(g.story,'captureSuccess');
        if(a.action.kind==='summon'){
          Scripts.notifyStory(g.story,'spiritSummoned');
          const first='1Summon'+a.action.monsterId;
          const key=g.story.chats.includes('Spirits.'+first)?'2Summon'+a.action.monsterId:first;
          if(c.scripts.chats.Spirits[key])Scripts.queueEvent(g.story,'chat:Spirits.'+key);
        }
        return performed;
      }
      break;
    case 'building': await actInBuilding(c,g,a);return;
    case 'town':
      if (a.kind === 'building') {await openBuilding(c,g,a.index);return;}
      if (a.kind === 'leave') {worldArrival(c,g,g.place.poi,true);return;}
      if (a.kind === 'setParty') {setParty(g,c,a.ids);return;}
      if (a.kind === 'equip') {equip(g,c,a.type);return;}
      if (a.kind === 'release' && g.roster.length>=2 && g.roster.some(m=>m.id===a.id)) {
        g.roster=g.roster.filter(m=>m.id!==a.id);updateFormation(g,c);return;
      }
      break;
    case 'world': {
      const point = c.world.points.get(g.place.poi);
      if (a.kind === 'walk' && c.world.neighbors(point.id).includes(a.id)) {worldArrival(c,g,a.id,false);return;}
      if (a.kind === 'enter' && point.town) {townArrival(c,g,point.id);return;}
      if (a.kind === 'enter' && point.args.zoneChange) {await useZone(c,g,point.args.zoneChange);return;}
      break;
    }
    case 'dungeon': {
      if(a.kind==='claimCatch'){
        const dungeon=await c.world.dungeon(g.place.file);
        g.tasks.push(claimDungeonCatch(dungeon,g));return;
      }
      if(a.kind==='openWaypoint'){
        const {layout,dungeon}=await dungeonView(c,g);
        if(!layout.rooms[g.place.room].waypoint)break;
        g.notice={kind:'waypoint',inRoom:true,file:dungeon.file,entryFloor:g.place.floor,
          options:[...new Set([g.place.floor,...(g.waypoints?.[dungeon.file] || [])])].sort((a,b)=>a-b)};
        return;
      }
      if (a.kind === 'room') {await moveRoom(c,g,a.id);return;}
      if (a.kind === 'treasure') {await roomTreasure(c,g);return;}
      if (a.kind === 'stairs') {
        const {layout} = await dungeonView(c,g);
        await useZone(c,g,layout.rooms[g.place.room].zone);return;
      }
      break;
    }
  }
  throw new Error('Diese Aktion ist an der aktuellen Spielposition nicht möglich.');
}

export async function play(c,previous,action,present=() => {}) {
  const game = structuredClone(previous);
  if (game.rngVersion == null) {
    if (game.fight) {
      game.seed = game.fight.battle.seed;
      game.fight.battle.visitedTownCount = game.visited.length;
    }
    // Older floors used this fallback for a saved zero. Preserve their existing room IDs.
    for (const floor of Object.values(game.floors)) if (floor.seed === 0) floor.seed = 0x9e3779b9;
    game.rngVersion = 1;
  }
  const screen = await advance(c,game,present);
  const resolvedAction=action ? await respond(c,game,screen,action) : null;
  // Advancing the story can finish this battle and open the next scene immediately.
  const resolvedBattle = action?.kind === 'combatAction' ? game.fight.battle : null;
  return {game,screen:action ? await advance(c,game,present) : screen,resolvedBattle,resolvedAction};
}
export async function checkResume(c,game,screen){
  if(game.place.mode==='dungeon'){
    const {layout}=await dungeonView(c,game);
    if(!layout.rooms[game.place.room])throw new Error('Der gespeicherte Raum fehlt.');
  }
  if(screen.kind==='combat'){
    const battle=game.fight.battle;
    if(battle.state.phase==='finished')Combat.combatResult(c.combat,battle);
    else {
      if(!battle.state.combatants.some(m=>m.id===battle.state.actorId) || !battle.state.queue?.entries)
        throw new Error('Die gespeicherte Zugreihenfolge ist ungültig.');
      Combat.combatActions(c.combat,battle);
    }
  }
}
