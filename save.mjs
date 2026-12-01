import {languages} from './language.mjs';

export const FORMAT = 'hunter-island-offline-campaign';
export const VERSION = 1;
const DB_NAME = 'hunter-island-basegame-web';

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('slots');
      request.result.createObjectStore('files');
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Bitte den anderen Spiel-Tab schließen.'));
  });
}

// Keep the read/check/write in the same IndexedDB transaction so two tabs cannot overwrite one another.
export async function storageAction(store, key, change) {
  const db = await openDatabase();
  try {
    return await new Promise((resolve,reject) => {
      const transaction = db.transaction(store, change ? 'readwrite' : 'readonly');
      const bucket = transaction.objectStore(store);
      const read = bucket.get(key);
      let result, failure;
      read.onsuccess = () => {
        try {
          result = read.result;
          if (change) {
            result = change(result);
            if (result === null) bucket.delete(key);
            else bucket.put(result, key);
          }
        } catch (error) {
          failure = error;
          transaction.abort();
        }
      };
      transaction.oncomplete = () => resolve(result);
      transaction.onerror = transaction.onabort = () => reject(failure || transaction.error || new Error('Speichern abgebrochen.'));
    });
  } finally { db.close(); }
}

export const readSlot = (hash,slot) => storageAction('slots', [hash,slot]);
export const readFile = () => storageAction('files','archive');
export const cacheFile = file => storageAction('files','archive',() => file);
export function writeSlot(hash,slot,expected,game) {
  return storageAction('slots',[hash,slot],previous => {
    if ((previous?.revision ?? 0) !== expected) {
      throw new Error('Dieser Spielstand wurde in einem anderen Tab gespeichert. Bitte den Spielstand neu öffnen.');
    }
    return {revision:expected + 1, savedAt:new Date().toISOString(), game};
  });
}

export function validateSave(value, catalog) {
  if (!value || value.format !== FORMAT || value.version !== VERSION || value.source !== catalog.hash)
    throw new Error('Spielstandformat oder IPA stimmen nicht überein.');
  if (value.sceneRandom != null && (![null,'town','world'].includes(value.sceneRandom.layer) ||
      !Number.isInteger(value.sceneRandom.tables?.seed) || value.sceneRandom.tables.seed<0 ||
      value.sceneRandom.tables.seed>0xffffffff))
    throw new Error('Der gespeicherte Zufallszustand der Szene ist ungültig.');
  if(value.sceneRandom){
    const {cloudSeed,cloudOrigin,cloudFrames,cloudBirths}=value.sceneRandom;
    const word=n=>Number.isInteger(n) && n>=0 && n<=0xffffffff;
    if((cloudSeed!=null && !word(cloudSeed)) ||
       (cloudOrigin!=null && !catalog.world.points.has(cloudOrigin)) ||
       (cloudFrames!=null && (!Number.isSafeInteger(cloudFrames) || cloudFrames<0)) ||
       (cloudBirths!=null && (!Array.isArray(cloudBirths) || cloudBirths.length>7300 || !cloudBirths.every(b=>
         b && word(b.seed) && Number.isSafeInteger(b.frame) && b.frame>=0 && b.frame<=cloudFrames && catalog.world.points.has(b.poi)))))
      throw new Error('Die gespeicherten Wolken der Weltkarte sind ungültig.');
  }
  if (value.referenceOrder != null) {
    const {tiers,abilities} = value.referenceOrder;
    if (!Array.isArray(tiers) || tiers.length!==6 || new Set(tiers).size!==6 ||
        !tiers.every(t=>Number.isInteger(t) && t>=0 && t<=5) || !abilities || typeof abilities!=='object' ||
        Array.isArray(abilities) || !Object.entries(abilities).every(([species,slots])=>
          catalog.combat.monsters.has(species) && Array.isArray(slots) && new Set(slots).size===slots.length &&
          slots.every(slot=>catalog.combat.monsters.get(species).skills.some(skill=>skill.slot===slot)))) {
      throw new Error('Ungültige Reihenfolge der aufgezeichneten Spieltabellen.');
    }
  }
  if (!Number.isSafeInteger(value.seed) || value.seed < 0 || value.seed > 0xffffffff ||
      !Array.isArray(value.roster) || !Array.isArray(value.team) || !value.story ||
      !Array.isArray(value.story.chats) || !Array.isArray(value.story.finished) ||
      !['town','world','dungeon'].includes(value.place?.mode) || !catalog.world.points.has(value.place.poi) ||
      !catalog.licenses[value.license] || !value.inventory || !value.wallet ||
      !Array.isArray(value.visited) || !Array.isArray(value.known) || !Array.isArray(value.recipes) ||
      !Array.isArray(value.eggQueue) || !Array.isArray(value.tasks))
    throw new Error('Die Kampagnendaten sind beschädigt.');
  const record=obj=>obj!==null && typeof obj==='object' && !Array.isArray(obj);
  const count=n=>Number.isSafeInteger(n) && n>=0;
  const list=(array,valid)=>Array.isArray(array) && array.every(valid);
  const memberType=id=>catalog.combat.monsters.has(id);
  for (const source of [value.referenceOrder,value.sceneRandom].filter(Boolean)) {
    if (source.eggSpecies!=null && (!list(source.eggSpecies,memberType) ||
        new Set(source.eggSpecies).size!==source.eggSpecies.length))
      throw new Error('Ungültige Artenreihenfolge für das Ei.');
    if (source.eggTiers!=null && (!record(source.eggTiers) || !Object.entries(source.eggTiers).every(([name,order])=>{
      const table=catalog.settings.spawnTierTables[name];
      return table && list(order,id=>Object.hasOwn(table,id)) &&
        new Set(order.map(String)).size===order.length && order.length===Object.keys(table).length;
    }))) throw new Error('Ungültige Rangreihenfolge für das Ei.');
  }
  for (const egg of value.eggQueue) {
    if (!record(egg)) throw new Error('Ungültiges Ei im Spielstand.');
    if (egg.brake!=null) {
      const {word,origin,position,speed,drag}=egg.brake;
      if (!egg.reel?.length || !count(word) || word>0xffffffff || !Number.isFinite(origin) || origin<0 ||
          !Number.isFinite(position) || position<origin || !Number.isFinite(speed) || speed>7 ||
          !(Number.isFinite(drag) && drag>0 && drag<7))
        throw new Error('Ungültiger Bremszustand der Walze.');
    }
  }
  const hasTown=id=>Object.hasOwn(catalog.world.towns,id);
  const hasQuest=id=>Object.hasOwn(catalog.scripts.quests,id);
  if(![value.story.active,value.story.flags,value.story.highestLevels,value.story.overlays,value.story.view,
      value.wallet,value.inventory,value.notes,value.fought,value.poiRefresh,value.floors,value.arena].every(record) ||
      !hasTown(value.lastTown) || !list(value.visited,hasTown) || !list(value.traveled,id=>catalog.world.points.has(id)) ||
      !list(value.story.finished,hasQuest) || !Object.entries(value.story.active).every(([key,n])=>hasQuest(key)&&count(n)) ||
      !list(value.known,memberType) || !list(value.recipes,id=>Object.hasOwn(catalog.combines,id)) ||
      !list(value.totems,memberType) || !Array.isArray(value.uniques) || !Array.isArray(value.story.queue) ||
      !Array.isArray(value.story.claimed) || !Array.isArray(value.story.view.canvases) || !Array.isArray(value.story.view.backgrounds) ||
      !['silver','gold','tickets','diamonds'].every(type=>count(value.wallet[type])) ||
      !Object.hasOwn(languages,value.language) || !count(value.story.serial) ||
      !count(value.nextMember) || value.nextMember<1 || !count(value.nextNote) || value.nextNote<1)
    throw new Error('Das Spielprofil enthält ungültige Orts-, Quest- oder Inventardaten.');
  if(value.place.mode==='dungeon'){
    const saved=value.floors[value.place.file+'/'+value.place.floor];
    if(!catalog.world.dungeonFiles.has(value.place.file) || !count(value.place.room) || !count(value.place.floor) ||
        !saved || !count(saved.seed) || ![saved.visited,saved.cleared,saved.used,saved.looted].every(Array.isArray))
      throw new Error('Die gespeicherte Dungeon-Etage fehlt.');
  }
  if((value.place.mode==='town' && !hasTown(value.place.poi)) || (value.menu && (value.place.mode!=='town' ||
      catalog.world.towns[value.place.poi]?.buildings[value.menu.index]?.class!==value.menu.kind)))
    throw new Error('Das gespeicherte Gebäude ist ungültig.');
  if(value.fight && (!record(value.fight.battle?.state) || !record(value.fight.battle.encounter) ||
      !Array.isArray(value.fight.battle.state.combatants) || !record(value.fight.flow) || !record(value.fight.context)))
    throw new Error('Der gespeicherte Kampf ist beschädigt.');
  const ids = new Set();
  for (const member of value.roster) {
    if (!member || typeof member.id !== 'string' || ids.has(member.id) || !catalog.combat.monsters.has(member.monsterId) ||
        !Number.isSafeInteger(member.level) || member.level < 1 || member.level > 99 ||
        !Number.isInteger(member.tier) || member.tier < 0 || member.tier > 5 ||
        !count(member.xp ?? 0) || (member.hp!=null && (!Number.isFinite(member.hp) || member.hp<0)) ||
        !/^m[1-9]\d*$/.test(member.id) || Number(member.id.slice(1))>=value.nextMember)
      throw new Error('Ungültiger Eintrag in der Monsterbank.');
    ids.add(member.id);
  }
  if (new Set(value.team).size !== value.team.length || value.team.some(id => !ids.has(id)))
    throw new Error('Das gespeicherte Team ist ungültig.');
  for (const amount of [...Object.values(value.wallet), ...Object.values(value.inventory)]) {
    if (!Number.isSafeInteger(amount) || amount < 0) throw new Error('Ungültiger Inventarbestand.');
  }
  // Earlier snapshots from this independent port predate persistent waypoints and journey spirits.
  value.waypoints ??= {};value.spiritXp ??= {};value.energy ??= 0;value.usedTotems ??= [];
  if(!record(value.waypoints) || !record(value.spiritXp) || !Number.isFinite(value.energy) || value.energy<0 ||
      !list(value.usedTotems,memberType) || !Object.entries(value.waypoints).every(([file,floors])=>
        catalog.world.dungeonFiles.has(file) && list(floors,n=>count(n)&&n>0)))
    throw new Error('Ungültige Wegpunkte oder Geistdaten.');
  return value;
}
