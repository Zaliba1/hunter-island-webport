import { eggMembership } from './lib/import/egg-pools.mjs';
import { unbuffedStat } from './lib/engine/original-rules.mjs';
import { nextWord,random } from './random.mjs';
import {advanceWheel,brakeWheel,minimumSpinTime,wheelSlot} from './egg-wheel.mjs';
import {permuteTable} from './scene-random.mjs';
export { random };
export const byPath = (object,path) => path.split('.').reduce((value,key) =>
  value && Object.hasOwn(value,key) ? value[key] : undefined,object);
export const unique = (array,value) => { if (!array.includes(value)) array.push(value); };
const sum = list => list.reduce((a,b) => a + b, 0);

export function partyLimit(game,catalog) {
  const hero = catalog.heroes[game.story.heroType || 'male_01'];
  return (hero?.battingOrderSizeBonus || 0) + catalog.licenses[game.license].battingOrderSize +
    Object.keys(game.notes).length + (byPath(catalog.items,game.equipped || '')?.maxMonstersBonus || 0);
}
export function updateFormation(game,catalog,front=game.team) {
  const owned=new Map(game.roster.map(m=>[m.id,m]));
  const order=[...new Set([...front,...game.roster.map(m=>m.id)])].filter(id=>owned.has(id));
  game.roster=order.map(id=>owned.get(id));
  game.team=order.slice(0,partyLimit(game,catalog));
}
export function addMember(game,catalog,species,level=1,tier=0,extra={}) {
  const monsterId = species?.split('.').at(-1);
  const monster = catalog.combat.monsters.get(monsterId);
  if (!monster) throw new Error('Unbekannte Monsterspezies: ' + species);
  const member = {...extra, id:'m' + game.nextMember++, monsterId, level, tier, xp:extra.xp ?? 0};
  member.hp = extra.hp ?? unbuffedStat(monster,'MaxHP',level);
  game.roster.push(member);
  unique(game.known,monsterId);
  updateFormation(game,catalog);
  return member;
}
export function equip(game,catalog,type) {
  if (!game.inventory[type] || byPath(catalog.items,type)?.slot !== 'License1')
    throw new Error('Diese Okarina ist nicht im Inventar.');
  game.equipped = type;
  updateFormation(game,catalog);
}
export function setParty(game,catalog,ids) {
  if (game.place.mode !== 'town' || !ids.length || ids.length > partyLimit(game,catalog) ||
      new Set(ids).size !== ids.length || ids.some(id => !game.roster.some(member => member.id === id)))
    throw new Error('Ungültige Aufstellung für diese Stadt.');
  updateFormation(game,catalog,ids);
}
export function healParty(game,catalog) {
  for (const member of game.roster) {
    // The battle model calculates maximum HP including equipped bonuses on entry.
    delete member.hp;
  }
}

export function itemName(catalog,type) {
  const id = type.split('.').at(-1);
  return catalog.strings['Renderable' + id + 'NameKey'] || catalog.strings[id + 'Key'] || id;
}
export function creditItem(game,catalog,type,args={}) {
  const definition = byPath(catalog.items,type);
  if (!definition) throw new Error('Unbekannter Gegenstand: ' + type);
  const currency = definition.class.toLowerCase();
  if (Object.hasOwn(game.wallet,currency)) {
    const amount = Number(args.amount ?? 1);
    if (!Number.isSafeInteger(amount) || amount < 0) throw new Error('Ungültiger Währungsbetrag.');
    game.wallet[currency] += amount;
    return {type,amount};
  }
  switch (definition.class) {
    case 'MonsterJoin':
      addMember(game,catalog,args.shortType,Number(args.jobLevel ?? 1),Number(args.tier ?? 0));
      break;
    case 'Recipe': unique(game.recipes,args.combineName); break;
    case 'MonsterLevelUp': game.levelUps=(game.levelUps || 0)+1;break;
    case 'SpiritTotem':
      unique(game.totems,args.shortType);
      game.spiritXp ??= {};
      game.spiritXp[args.shortType] = (game.spiritXp[args.shortType] || 0) + 100;
      break;
    case 'PartySizeBonus':
      game.notes[args.bonusID || ('note-' + game.nextNote++)] = true;
      updateFormation(game,catalog);break;
    case 'Egg': game.eggQueue.push({type, args}); break;
    case 'SoulStone':
    case 'Gem':
    case 'Item':
      game.inventory[type] = (game.inventory[type] || 0) + 1;
      break;
    default: throw new Error('Gegenstandseffekt offen: ' + definition.class);
  }
  return {type,detail:args.shortType || args.combineName};
}

export function currencyPile(kind,level,draw) {
  // Gold.quantityForLevel: 0xb0fd8, Silver.quantityForLevel: 0xb2618 (ARMv7 2.02).
  if (kind === 'gold') return Math.min(50, Math.max(1,Math.trunc(level / 20)));
  const f = Math.fround;
  const base = Math.max(1, Math.trunc(Math.pow(f(level * 30), f(0.8))));
  return Math.trunc(f(f(base * f(0.9)) + f(base * f(f(draw) * f(0.2)))));
}
export function rollTreasure(data,challengeLevel,draw) {
  if (!data) return [];
  const level = Number(data.challengeLevelOverride ?? Math.trunc(challengeLevel * (data.levelScalor ?? 1)));
  const result = [];
  for (const item of data.items || []) {
    // TreasureData tests even guaranteed entries (0x80a24). Gold.quantityForLevel: is deterministic.
    if (Math.fround(draw()) >= Math.fround(item.chance ?? data.defaultItemSpawnChance ?? 1)) continue;
    if (item.spawnType === 'fixed') result.push({type:item.data.type,args:item.data.arguments ?? {}});
    else if (['silver','gold'].includes(item.spawnType)) {
      const type = item.spawnType === 'silver' ? 'DestroyOnPickup.Silver' : 'DestroyOnPickup.Gold';
      const amount = currencyPile(item.spawnType,level,item.spawnType === 'silver' ? draw() : 0);
      result.push({type,args:{amount}});
    } else throw new Error('Unbekannte Schatzregel: ' + item.spawnType);
  }
  // The original constructs the objects after it has generated every item
  // dictionary. Both metal constructors roll a default before reading amount.
  for (const row of result) materializeCoins(row,draw);
  return result;
}
function materializeCoins(row,draw) {
  const type=row.type ?? row.item;
  if (type!=='DestroyOnPickup.Silver' && type!=='DestroyOnPickup.Gold') return;
  const level=Number(row.args?.level ?? 1), value=draw();
  const amount=type==='DestroyOnPickup.Silver' ? currencyPile('silver',level,value) :
    Math.max(1,Math.trunc(level*5)+Math.trunc(value*4294967296)%Math.max(1,level*10));
  row.args={...row.args,amount:row.args?.amount ?? amount};
}
export function takeTreasure(game,catalog,data,challengeLevel=1) {
  return rollTreasure(data,challengeLevel,()=>random(game)).map(row=>creditItem(game,catalog,row.type,row.args));
}
export function purchase(game,catalog,offer,quantity=1) {
  const amount = Number(offer.price?.amount)*quantity;
  const currency = offer.price?.type?.toLowerCase();
  if (!Number.isSafeInteger(quantity) || quantity<1 || !Object.hasOwn(game.wallet,currency) || !Number.isSafeInteger(amount) || amount < 0 || game.wallet[currency] < amount)
    throw new Error('Das Guthaben reicht für diesen Kauf nicht aus.');
  if ((offer.itemType.startsWith('Gems.Uniques.') && game.inventory[offer.itemType]) ||
      (offer.itemType.endsWith('.Recipe') && game.recipes.includes(offer.itemArguments?.combineName)))
    throw new Error('Bereits in Besitz.');
  const type=byPath(catalog.items,offer.itemType);
  if(quantity>1 && type.class!=='Egg' && !Object.hasOwn(game.wallet,type.class.toLowerCase()))
    throw new Error('Dieser Gegenstand ist nur einzeln erhältlich.');
  const args=offer.itemArguments || {};
  const item = creditItem(game,catalog,offer.itemType,quantity>1 && type.class!=='Egg'?{...args,amount:Number(args.amount ?? 1)*quantity}:args);
  if(type.class==='Egg'&&quantity>1)game.eggQueue.at(-1).quantity=quantity;
  game.wallet[currency] -= amount;
  return item;
}

export function fuse(game,catalog,recipe,ids) {
  if (game.place.mode !== 'town' || !game.recipes.includes(recipe) || !Object.hasOwn(catalog.combines,recipe))
    throw new Error('Dieses Rezept ist noch nicht verfügbar.');
  const parts = catalog.combines[recipe];
  const members = ids.map(id => game.roster.find(member => member.id === id));
  if (members.length !== parts.length || new Set(ids).size !== ids.length || members.some((member,i) => member?.monsterId !== parts[i]))
    throw new Error('Für jede Zutat wird ein passendes Archedion benötigt.');
  const level = Math.max(1,Math.trunc(sum(members.map(m => m.level)) / members.length));
  const tier = Math.min(5,Math.round(sum(members.map(m => m.tier)) / members.length));
  // The fusion appends the new monster, then consumes each selected instance.
  // Earlier reserves fill openings in the original ordered roster first.
  const result = addMember(game,catalog,recipe,level,tier);
  game.roster = game.roster.filter(member => !ids.includes(member.id));
  updateFormation(game,catalog);
  return result;
}

function weighted(entries,draw) {
  const total = sum(entries.map(entry => entry[1]));
  if (!(total > 0)) throw new Error('Leere Eiertabelle.');
  let mark = Math.min(total,1+Math.trunc(Math.fround(Math.fround(draw)*total)));
  for (const [value,weight] of entries) {
    if (mark <= weight) return value;
    mark -= weight;
  }
  return entries.at(-1)[0];
}
const poolCache = new WeakMap();
function candidatesFor(catalog,generator) {
  const args=generator.arguments;
  if(generator.class==='MonsterListEggSlotGenerator')return args.monsters;
  if(generator.class!=='RandomMonsterEggSlotGenerator')throw new Error('Unbekannter Eigenerator: '+generator.class);
  let pools=poolCache.get(catalog);
  if(!pools){pools=new Map();poolCache.set(catalog,pools);}
  const key=JSON.stringify([args.minQuality,args.maxQuality,args.excludeList]);
  if(!pools.has(key)){
    const roots=new Map(), definitions=catalog.eggDefinitions;
    pools.set(key,Object.keys(definitions).filter(id=>eggMembership({method:'filter',arguments:args},id,definitions,roots)==='filtered')
      .sort((a,b)=>definitions[a].quality-definitions[b].quality));
  }
  return pools.get(key);
}
function eggTables(game,catalog) {
  const stream=game.sceneRandom?.tables;
  const saved=game.sceneRandom;
  const ids=game.referenceOrder?.eggSpecies ?? (stream &&
    (saved.eggSpecies ??= permuteTable(Object.keys(catalog.eggDefinitions),stream)));
  const order=new Map((ids || []).map((id,i)=>[id,i]));
  return {
    pool(entry) {
      const all=candidatesFor(catalog,entry);
      let pool=all;
      if (order.size && entry.class==='RandomMonsterEggSlotGenerator') {
        pool=all.slice().sort((a,b)=>catalog.eggDefinitions[a].quality-catalog.eggDefinitions[b].quality ||
          (order.get(a) ?? Infinity)-(order.get(b) ?? Infinity));
      }
      if (entry.arguments.allowRepeats) return pool;
      // generateMonsterNames prefers species absent from the roster. If all
      // species are owned it retries the full list. Picks are with replacement.
      const unowned=pool.filter(id=>!game.roster.some(member=>member.monsterId===id));
      return unowned.length ? unowned : pool;
    },
    tiers(name) {
      const table=catalog.settings.spawnTierTables[name];
      const source=Object.keys(table);
      const ids=game.referenceOrder?.eggTiers?.[name] ?? (stream ?
        ((saved.eggTiers ??= {})[name] ??= permuteTable(source,stream)) : source);
      return ids.map(id=>[id,table[id]]);
    },
  };
}
export function prepareEgg(game,catalog,now=Date.now(),previousTrack=null) {
  const egg = game.eggQueue[0];
  if (!egg || egg.reel || egg.prize) return egg;
  if(egg.quantity>1){game.eggQueue.splice(1,0,{type:egg.type,args:egg.args,quantity:egg.quantity-1});delete egg.quantity;}
  const definition = byPath(catalog.items,egg.type);
  const args=egg.args || {};
  const feverList=args.feverEggSlotGenerators || definition.feverEggSlotGenerators;
  if(feverList?.length && ((game.feverUntil || 0)>now || args.feverForced || random(game)<Number(args.feverChance ?? definition.feverChance ?? 0))){
    egg.fever=true;game.feverUntil=now+1000*catalog.settings.feverLength;
  }
  const list = (egg.fever && feverList) || args.eggSlotGenerators || definition.eggSlotGenerators || catalog.settings.eggTable[definition.defaultEggTable];
  if (!list?.length) throw new Error('Die Eiertabelle fehlt in der IPA.');
  const reel=[];
  const tables=eggTables(game,catalog);
  for(const entry of list){
    const a=entry.arguments, repeats=Number(a.repeat ?? 1);
    if (Math.fround(random(game))<Math.fround(a.skipChance ?? 0)) continue;
    if(entry.class==='ItemEggSlotGenerator'){
      for(let i=0;i<repeats;i++)reel.push({item:a.type,args:a.arguments || {}});
      continue;
    }
    const pool=tables.pool(entry);
    let quantity=Number(a.quantity ?? 1);
    if(quantity<=0)quantity=Math.fround(random(game))<quantity ? 1 : 0;
    const tiers=tables.tiers(a.tierTable);
    for(let i=0;i<quantity && pool.length;i++){
      const position=Math.min(pool.length-1,Math.trunc(Math.fround(Math.fround(random(game))*pool.length)));
      const monsterId=pool[position];
      const owned=game.roster.reduce((best,m)=>m.monsterId===monsterId ? Math.max(best,m.tier) : best,0);
      for(let j=0;j<repeats;j++){
        let tier=Number(weighted(tiers,random(game)));
        if(!a.ignorePlayerTier && tier<=owned)tier=Math.min(5,owned+1);
        reel.push({monsterId,level:1,tier,sellValue:a.sellValue});
      }
    }
  }
  if(!reel.length)throw new Error('Die Eiertabelle enthält keine Gewinne.');
  for(const entry of reel) materializeCoins(entry,()=>random(game));
  // NSArray.randomizedArray constructs a new array by drawing from the
  // shrinking source, including the final one-element choice.
  egg.reel=[];
  while(reel.length) egg.reel.push(reel.splice(nextWord(game)%reel.length,1)[0]);
  egg.track=egg.fever?'Fever1.mp3':'Casino1.mp3';
  if(egg.track!==previousTrack) nextWord(game);
  return egg;
}
export function startEggBrake(game,catalog,elapsed,position) {
  const egg=prepareEgg(game,catalog);
  if (!egg || egg.prize || egg.brake || !Number.isFinite(elapsed) || elapsed<=minimumSpinTime)
    throw new Error('Das Rad kann jetzt nicht angehalten werden.');
  egg.brake=brakeWheel(elapsed,nextWord(game),position);
}
export function spinEgg(game,catalog,slot) {
  const egg=prepareEgg(game,catalog);
  if(!egg || egg.prize)throw new Error('Dieses Ei wurde bereits geöffnet.');
  if(!egg.brake) {
    // Headless callers can supply a resolved slot. A stop still consumes its
    // native braking draw, including when a previously generated reel is resumed.
    startEggBrake(game,catalog,minimumSpinTime+1/60);
    while(!advanceWheel(egg.brake,1/60)) {}
  }
  if(egg.brake.speed>=Math.fround(.2)) throw new Error('Das Rad läuft noch.');
  const index=slot ?? wheelSlot(egg.brake.position,egg.reel.length);
  if(!Number.isInteger(index) || !egg.reel[index])throw new Error('Diese Walzenposition ist ungültig.');
  egg.prize=egg.reel[index];
  delete egg.reel;
  delete egg.brake;
  if(egg.prize.item && byPath(catalog.items,egg.prize.item)?.class==='Egg'){
    game.eggQueue[0]={type:egg.prize.item,args:egg.prize.args || {},sourceType:egg.sourceType || egg.type};
    prepareEgg(game,catalog,Date.now(),egg.track ?? (egg.fever?'Fever1.mp3':'Casino1.mp3'));
  } else nextWord(game); // leave the slot music when the prize is presented
  return egg.prize;
}
export function collectEgg(game,catalog,action='keep') {
  const egg = game.eggQueue[0], prize = egg?.prize;
  if (!prize) throw new Error('Das Ei muss erst geöffnet werden.');
  if (action === 'sell') {
    if ((egg.args?.blockSell ?? byPath(catalog.items,egg.type).blockSell) || !prize.sellValue) throw new Error('Dieses Ei kann nicht verkauft werden.');
    game.wallet[prize.sellValue.type.toLowerCase()] += Number(prize.sellValue.amount);
  } else if (action === 'keep') {
    if (prize.item) creditItem(game,catalog,prize.item,prize.args);
    else addMember(game,catalog,prize.monsterId,prize.level,prize.tier);
  } else throw new Error('Unbekannte Eiaktion.');
  game.eggQueue.shift();
}
