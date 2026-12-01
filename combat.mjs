import { buildBattleContent } from './lib/import/battle-content.mjs';
import { abilityActivation } from './lib/engine/abilities.mjs';
import { combatSkillOptions } from './lib/engine/combat-skills.mjs';
import { captureBaseChance, storedStars, unbuffedStat } from './lib/engine/original-rules.mjs';
import { campaignCommand, commandTeamBattle, createTeamBattle, canUseElementCall } from './lib/engine/team-battle.mjs';
import { teamActionCommand, teamAiActions } from './lib/engine/team-ai.mjs';
import { chooseBasegameTeamAction } from './lib/engine/basegame-ai.mjs';
import { EntryRandomRequired, livingOnField } from './lib/engine/reserves.mjs';
import { PassiveRandomRequired } from './lib/engine/passive-skills.mjs';
import { teamActionCost } from './lib/engine/status-skills.mjs';
import { nextWord } from './random.mjs';

const f = Math.fround;
const RANKS = ['E', 'D', 'C', 'B', 'A', 'S'];
const CARD_LEVELS = [1, 2, 3];
const MAX_LEVEL = 99; // MIXPFormula.maxLevel
const UINT_RANGE = 2 ** 32;

export async function loadCombatContent(archive, strings = {}) {
  const keys = ['Monsters', 'Jobs', 'Abilities', 'AbilityComponents', 'Buffs', 'BuffComponents', 'GameSettings','Items','Heroes'];
  const resources = Object.fromEntries(await Promise.all(keys.map(async key => [key, await archive.readPlist(key + '.plist')])));
  const { monsters: rows, catalog, monsterDefinitions, legacy } = buildBattleContent(resources, strings);
  const monsters = new Map(rows.map(row => [row.id, row]));
  const definitions = new Map(rows.map(row => [row.id, monsterDefinitions[row.path]]));
  const skillPlans = new Map(rows.map(row => [row.id, combatSkillOptions(row, catalog, { statuses: true })]));
  const settings = resources.GameSettings;
  const prices = settings.cardPrices.map(card => ({ currency: card.type.toLowerCase(), amount: Number(card.amount) }));
  if (settings.xpFormula?.class !== 'MIXPFormula' || prices.length !== 3 ||
      prices.some(price => !['silver','gold'].includes(price.currency) || !Number.isSafeInteger(price.amount) || price.amount < 0)) {
    throw new Error('Unbekannte Fangpreise oder Erfahrungsformel der IPA.');
  }
  const wildTiers = Object.entries(settings.spawnTierTables[settings.wildSpawnTableName]).map(([tier, chance]) => ({tier:Number(tier),chance}));
  const maxHp = (monsterId, level, ocarina) => {
    const monster = monsters.get(monsterId);
    if (!monster) throw new Error('Unbekanntes Monster: ' + monsterId);
    return Math.max(1, unbuffedStat(monster, 'MaxHP', level, [equipmentFor(ocarina, true).statBonuses.MaxHP ?? 0]));
  };
  return {monsters, definitions, catalog, legacy, skillPlans, prices, wildTiers, maxHp,
    soulStones:resources.Items.SoulStones, heroes:resources.Heroes};
}

function randomSource(seed) {
  return {seed:(seed ?? 0) >>> 0};
}

function weighted(rows, random) {
  const total = rows.reduce((sum,row) => sum + row.chance, 0);
  if (!(total > 0)) throw new Error('Leere oder ungültige Begegnungstabelle.');
  let position = Math.min(total, 1 + Math.trunc(f(f(random() / UINT_RANGE) * total)));
  for (const row of rows) {
    position -= row.chance;
    if (position <= 0) return row;
  }
  throw new Error('Ungültige Gewichtung in der IPA.');
}

function clampLevel(value) {
  if (!Number.isFinite(value)) throw new Error('Ungültiger Levelfaktor in der IPA.');
  return Math.max(1, Math.min(MAX_LEVEL, Math.trunc(value)));
}

function wildLevel(base, random) {
  // DefaultMonsterPopulator, 0x8cdf4–0x8ce3e. The upper endpoint is exclusive.
  const center = Math.trunc(base);
  const spread = Math.round(f(center * f(.1)));
  return clampLevel(spread < 2 ? center : center - spread + (random() % (2 * spread)));
}

function blocksDeath(buffs = []) {
  return buffs.some(buff => buff.arguments?.components?.some(part => part.type === 'Utility.BlockDeath'));
}

export function createEncounter(content, populator, options = {}) {
  if (populator?.class !== 'DefaultMonsterPopulator') throw new Error('Unbekannter Begegnungsgenerator.');
  const args = populator.arguments, fixed = options.fixed ?? null;
  const breeder = fixed?.breeder;
  if (breeder && breeder.type !== 'Normal') throw new Error('Unbekannter Trainer: ' + breeder.type);
  const trainer = breeder?.arguments ?? {};
  const draw = randomSource(options.seed);
  const random = options.random ?? (() => nextWord(draw));
  const base = f(f(options.challengeLevel ?? 1) * f(args.levelScalor ?? 1));
  let rows;
  if (fixed) {
    rows = fixed.monsters;
  } else {
    const min = args.minMonstersPerPack, max = args.maxMonstersPerPack;
    if (!Number.isInteger(min) || min < 1 || !Number.isInteger(max) || max < min || max > 255) {
      throw new Error('Die Begegnung hat keine freie Monstergruppe.');
    }
    const count = min === max ? min : min + (random() % (max - min + 1));
    rows = Array.from({length:count}, () => weighted(args.types, random));
  }
  if (!Array.isArray(rows) || !rows.length) throw new Error('Die gewählte Begegnung enthält keine Monster.');
  const encounter = {
    enemies: [], background: options.background ?? 'FieldCombat.jpg', seed:draw.seed,
    allowRetreat: !trainer.blocksRetreat && options.allowRetreat !== false,
    xpBonus: trainer.xpBonus ?? 1, stats: trainer.stats || {},
    playerBlockDeath: blocksDeath(trainer.playerBuffs), enemyBlockDeath: blocksDeath(trainer.buffs),
    tuEvents: fixed?.tuEvents ?? {}, rewardClaimed: Boolean(options.rewardClaimed), blockSpirits:Boolean(options.blockSpirits),
  };
  for (const [index, row] of rows.entries()) {
    const id = row.type.split('.').at(-1), monster = content.monsters.get(id);
    if (!monster) throw new Error('Unbekannte Gegnerart: ' + id);
    const living = row.extraLivingArguments ?? {};
    const level = fixed ? clampLevel(row.extraJobArguments?.level ?? f(base * f(row.levelScalor ?? 1))) : wildLevel(base, random);
    let blockedBy = null;
    if (options.blockCapture || fixed?.blockAllCapture || args.blockCapture || args.blockAllCapture) blockedBy = 'area';
    else if (breeder && trainer.allowCapture !== true) blockedBy = 'trainer';
    else if (monster.category === 'Summon' || living.capturable === false) blockedBy = 'monster';
    encounter.enemies.push({id:'enemy-' + (index + 1), monsterId:id, level, tier:living.tier, blockedBy,boss:living.boss === true,
      blockDeath: encounter.enemyBlockDeath, xpBonus: living.xpBonus ?? (fixed ? 1 : args.xpBonus ?? 1)});
  }
  options.beforeTiers?.(encounter,random);
  const tiers = options.tierOrder ? options.tierOrder.map(tier=>content.wildTiers.find(row=>row.tier===tier)) : content.wildTiers;
  for (const enemy of encounter.enemies) enemy.tier ??= weighted(tiers,random).tier;
  encounter.seed = draw.seed;
  return encounter;
}

function equipmentFor(item, player) {
  const stats = item?.stats ?? {}, level = item?.level ?? 1;
  const equipment = {statBonuses:{}, elementBoosts:{}, tierBonus: (stats.TierBonus ?? 0) * level};
  for (const key of ['MaxHP', 'Attack', 'Defense', 'Magic', 'Resist', 'Speed']) {
    // Breeder.applyToTeam uses a level-one StatOnly buff. Ocarina defense
    // and resistance get the separate Gem.applyBuffsToMonsters multiplier.
    const factor = player && ['Defense','Resist'].includes(key) ? 1.5 : 1;
    equipment.statBonuses[key] = f((stats[key] ?? 0) * level * factor);
  }
  for (const [key,value] of Object.entries(stats)) {
    if (key.endsWith('Boost')) equipment.elementBoosts[key.slice(0,-5)] = f(value * level * .01);
  }
  return equipment;
}

function checkedMoney(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Ungültiger Bestandswert im Spielstand.');
  return value;
}

function toolsOfBattle(options) {
  return {
    wallet: Object.fromEntries(['silver','gold'].map(key => [key, checkedMoney(options.wallet?.[key] ?? 0)])),
    cards: Object.fromEntries(CARD_LEVELS.map(key => [key, checkedMoney(options.cards?.[key] ?? 0)])),
    spent: {silver:0, gold:0}, consumedCards: {1:0,2:0,3:0},
  };
}

export function beginCombat(content, encounter, party, options = {}) {
  if (!Array.isArray(party) || !party.length) throw new Error('Kein Arkadion im Team.');
  const keySet = new Set(party.map(member => member.id));
  if (keySet.size !== party.length || encounter.enemies.some(enemy => keySet.has(enemy.id))) throw new Error('Doppelte Kampf-ID.');
  const partyOnField = party.filter(member => member.hp !== 0);
  if (!partyOnField.length) throw new Error('Deine Arkadions müssen sich erholen.');
  const draw = randomSource(options.seed ?? encounter.seed);
  const side = (rows, blockDeath) => rows.map(row => ({...row, blockDeath, rank:RANKS[row.tier ?? 0]}));
  const player = side(partyOnField, encounter.playerBlockDeath);
  const enemy = side(encounter.enemies, encounter.enemyBlockDeath);
  const state = createTeamBattle({
    player:player.slice(0,3), playerReserve:player.slice(3),
    enemy:enemy.slice(0,3), enemyReserve:enemy.slice(3), catalog:content.catalog, eventLimit:96,
    initialRolls: Array.from({length:Math.min(3, player.length) + Math.min(3, enemy.length)}, () => nextWord(draw)),
    campaignRules: {allowRetreat:encounter.allowRetreat,
      equipment: {player:equipmentFor(options.ocarina,true), enemy:equipmentFor({stats:encounter.stats},false)},
      scriptTimes:Object.keys(encounter.tuEvents).map(Number).sort((a,b) => a-b)},
  }, content.monsters);
  const battle = {
    state, encounter:structuredClone(encounter), party:structuredClone(party), seed:draw.seed,
    highestBenchLevel:options.highestBenchLevel ?? Math.max(...party.map(member => member.level)),
    visitedTownCount:options.visitedTownCount ?? 1,
    ...(options.abilityOrder ? {abilityOrder:options.abilityOrder} : {}),
    history:[], ...toolsOfBattle(options),
    energy: options.energy ?? 0, maxEnergy: options.maxEnergy ?? content.heroes[options.hero ?? 'male_01']?.maxEnergy ?? 400,
    totems:[...new Set(options.totems ?? [])], usedTotems:[...(options.usedTotems ?? [])], spiritXp:{...options.spiritXp},
  };
  return withScript(battle);
}

function withScript(battle) {
  battle.script = battle.state.phase === 'script'
    ? {time:battle.state.scriptTime, event:battle.encounter.tuEvents[battle.state.scriptTime]} : null;
  const actor = actorOf(battle.state);
  if (battle.state.phase === 'awaiting-command' && actor?.side === 'player' && !actor.berserk && !actor.spirit &&
      battle.panelTurn !== battle.state.turn) {
    // MonsterTurnPanel draws a delay for its animation (0xef3c0). Creating
    // the panel advances the same stream as dice. Redrawing the DOM does not.
    nextWord(battle);
    battle.panelTurn = battle.state.turn;
  }
  if (battle.state.phase==='finished' && battle.state.winner==='player' && !battle.resultMusic) {
    // The original chooses a numbered victory track even when only Win1 exists.
    nextWord(battle);
    battle.resultMusic='Win1.mp3';
  }
  return battle;
}

export function fieldHP(member) {
  return member.atZero && member.hp <= 1 ? 0 : member.hp;
}

function actorOf(state) {
  return state.combatants.find(member => member.id === state.actorId);
}

function usableWithState(content, state, actor, action) {
  const {plan, targetIds} = action;
  if (!plan.slot || !/^usable\d+$/.test(plan.slot)) return false;
  const enemySide = actor.side === 'player' ? 'enemy' : 'player';
  const reserves = side => state.reserveIds?.[side]?.length ?? 0;
  if (plan.escape && !state.allowRetreat || plan.reserveSacrifice && !reserves(actor.side)) return false;
  if (plan.reserveElement && !canUseElementCall(state, actor.side, plan.reserveElement, content.monsters)) return false;
  if (plan.scramble && reserves(enemySide) < 2) return false;
  if (plan.rotation && targetIds.some(id => !reserves(state.combatants.find(member => member.id === id).side))) return false;
  if (plan.summon?.copy && (reserves(actor.side) || livingOnField(state).filter(m => m.side === actor.side && !m.spirit).length >= 3)) return false;
  return !(plan.barrier && plan.target === 'self' && actor.buffs?.length);
}

export function captureOptions(content, battle) {
  const {state} = battle;
  if (state.phase !== 'awaiting-command' || actorOf(state)?.side !== 'player') return [];
  const options = [];
  for (const target of livingOnField(state).filter(member => member.side === 'enemy')) {
    const original = battle.encounter.enemies.find(enemy => enemy.id === target.id);
    if (!original || original.blockedBy || target.captureAttempted) continue;
    const stars = storedStars(content.monsters.get(target.monsterId).stars);
    for (const card of CARD_LEVELS) {
      // HICaptureChoiceNode checks the count of visitedTowns at 0x1a22c6.
      if (card > 1 && battle.visitedTownCount <= 1) break;
      const {amount,currency} = content.prices[card - 1];
      const owned = battle.cards[card] > 0;
      const chance = captureBaseChance({card, averageLevel:battle.highestBenchLevel, targetLevel:target.level,
        stars:stars.integer * 2 + Number(stars.half), health:fieldHP(target) / target.maxHP});
      options.push({kind:'capture', targetId:target.id, card, amount:owned ? 0 : amount, currency, owned, chance,
        affordable:owned || battle.wallet[currency] >= amount});
    }
  }
  return options;
}

export function combatActions(content, battle) {
  const {state} = battle, actor = actorOf(state);
  if (state.phase !== 'awaiting-command' || actor?.side !== 'player' || actor.berserk || actor.spirit) return [];
  const options = teamAiActions(livingOnField(state), actor, content.monsters, content.catalog,
    {statuses:true, allSupported:true, skillPlans:content.skillPlans.get(actor.monsterId)});
  const result = options.filter(action => usableWithState(content,state,actor,action)).map(({plan,targetIds}) => ({
    kind:'skill', slot:plan.slot, name:plan.name, targetIds,
    cost:teamActionCost(actor,state.queue.clock,plan.activation,plan.noHaste),
  }));
  result.push({kind:'delay'}, ...captureOptions(content,battle));
  if (!battle.encounter.blockSpirits && battle.energy === battle.maxEnergy) {
    for (const id of battle.totems ?? []) {
      if (content.monsters.get(id)?.category === 'Summon' && !battle.usedTotems.includes(id)) {
        result.push({kind:'summon',monsterId:id,name:content.monsters.get(id).name,level:spiritLevel(content,id,battle.spiritXp[id] ?? 100)});
      }
    }
  }
  if (state.allowRetreat) result.push({kind:'retreat'});
  return result.map(action => ({...action, actorId:actor.id, turn:state.turn}));
}

function applyCommand(content, battle, command, random, campaign = false) {
  const full = {...command, entryRolls:{}, passiveRolls:{}};
  for (;;) {
    try {
      return campaign ? campaignCommand(battle.state, full, content.monsters, content.legacy)
        : commandTeamBattle(battle.state, full, content.monsters, {legacy:content.legacy,catalog:content.catalog,statuses:true});
    } catch (error) {
      if (error instanceof EntryRandomRequired && !Object.hasOwn(full.entryRolls,error.combatantId)) {
        full.entryRolls[error.combatantId] = random();
      } else if (error instanceof PassiveRandomRequired && !Object.hasOwn(full.passiveRolls,error.key)) {
        full.passiveRolls[error.key] = random();
      } else throw error;
    }
  }
}

function runAbility(content, battle, action, random) {
  const command = teamActionCommand(battle.state, action, random);
  if (command.kind !== 'useSkill' && command.kind !== 'delay') throw new Error('Unbekannter ursprünglicher Kampfzug.');
  return applyCommand(content,battle,command,random);
}

function spiritLevel(content,id,xp) {
  const bonus = content.definitions.get(id).summonXpBonus ?? 0;
  return clampLevel(1 + Math.trunc((xp + bonus) / 100));
}

function energyAfter(previous,state) {
  let energy = previous.energy ?? 0;
  for (const event of state.events) {
    if (event.sequence < previous.state.eventSequence ||
        !['attack','poisonDamage','reflected'].includes(event.kind) || event.damage <= 0) continue;
    const source = state.combatants.find(m => m.id === event.actorId);
    const target = state.combatants.find(m => m.id === event.targetId);
    if (!source || !target || source.side === target.side) continue;
    // Both damage notifications stop while team 0 has its own summoned spirit.
    const activeSpirit = previous.state.combatants.some(m => m.spirit && m.hp > 0);
    if (activeSpirit) continue;
    const ratio = source.side === 'player' ? target.level / source.level : source.level / target.level;
    energy = Math.min(previous.maxEnergy ?? 400,energy + Math.max(1,Math.trunc(f(Math.min(1,f(ratio)) * 10))));
  }
  return energy;
}

export function takeEnemyTurn(content, battle, onChoice) {
  const actor = actorOf(battle.state);
  if (battle.state.phase !== 'awaiting-command' || !actor || actor.side === 'player' && !actor.berserk && !actor.spirit) throw new Error('Kein automatischer Zug.');
  const draw = randomSource(battle.seed);
  const random = () => nextWord(draw);
  const history = new Map(battle.history.map(([key,ids]) => [key,new Set(ids)]));
  let action = chooseBasegameTeamAction(battle.state,content.monsters,{catalog:content.catalog,
    skillPlans:content.skillPlans, statuses:true, slotOrder:battle.abilityOrder?.[actor.id] ?? battle.abilityOrder?.[actor.monsterId]},random,history,true);
  if (!action) {
    // BadguyAI exhausts its choices. Its final selection is Delay.
    action = {plan:{effect:'delay'},targetIds:[]};
  }
  const state = runAbility(content,battle,action,random);
  onChoice?.(action.plan.effect==='delay' ? {kind:'delay'} :
    {kind:'skill',slot:action.plan.slot,targetIds:action.targetIds});
  return withScript({...battle, state, energy:energyAfter(battle,state), seed:draw.seed, history:[...history].map(([key,ids]) => [key,[...ids]])});
}

export function takeCombatAction(content, battle, requested) {
  if (requested.kind === 'enemy') {
    if (requested.turn !== undefined && requested.turn !== battle.state.turn) throw new Error('Veralteter Kampfzug.');
    return takeEnemyTurn(content,battle);
  }
  const draw = randomSource(battle.seed), random = () => nextWord(draw);
  if (battle.script && ['resume','abort'].includes(requested.kind)) {
    return withScript({...battle, state:applyCommand(content,battle,requested,random,true),seed:draw.seed});
  }
  const choices = combatActions(content,battle);
  const action = choices.find(option => option.kind === requested.kind &&
    (requested.turn === undefined || option.turn === requested.turn) &&
    (requested.actorId === undefined || option.actorId === requested.actorId) &&
    (option.kind !== 'skill' || option.slot === requested.slot && JSON.stringify(option.targetIds) === JSON.stringify(requested.targetIds)) &&
    (option.kind !== 'capture' || option.card === requested.card && option.targetId === requested.targetId) &&
    (option.kind !== 'summon' || option.monsterId === requested.monsterId));
  if (!action || action.affordable === false) throw new Error('Dieser Kampfzug ist hier nicht verfügbar.');
  let state;
  const next = {...battle};
  if (action.kind === 'summon') {
    const id = action.monsterId;
    next.energy = 0;
    next.usedTotems = [...battle.usedTotems,id];
    next.spiritXp = {...battle.spiritXp,[id]:(battle.spiritXp[id] ?? 100) + 100};
    state = applyCommand(content,battle,{...action,id:'spirit-' + id,rank:'E',
      initialRoll:random(),catalog:content.catalog},random,true);
  } else if (action.kind === 'capture') {
    if (action.owned) {
      next.cards = {...battle.cards,[action.card]:battle.cards[action.card] - 1};
      next.consumedCards = {...battle.consumedCards,[action.card]:battle.consumedCards[action.card] + 1};
    } else {
      next.wallet = {...battle.wallet,[action.currency]:battle.wallet[action.currency] - action.amount};
      next.spent = {...battle.spent,[action.currency]:battle.spent[action.currency] + action.amount};
    }
    state = applyCommand(content,battle,{...action,success:f(f(random()) / UINT_RANGE) < action.chance,
      bonusRandomUint32:random(),activation:abilityActivation(null,content.catalog.abilities['Utility.Capture'].activationLength).length},random,true);
    // advanceQueWithCounter checks the living actor's zero sacrifice chance after a throw.
    random();
  } else if (action.kind === 'retreat') {
    state = applyCommand(content,battle,{kind:'retreat', success:random() % 100 < 50,
      activation:abilityActivation(null,content.catalog.abilities['Utility.LooseTurnQuiet'].activationLength).length},random,true);
  } else {
    const actor = actorOf(battle.state);
    const plan = action.kind === 'delay' ? {effect:'delay'} : content.skillPlans.get(actor.monsterId).find(plan => plan.slot === action.slot);
    state = runAbility(content,battle,{plan,targetIds:action.targetIds},random);
  }
  if (action.kind !== 'summon') next.energy = energyAfter(battle,state);
  return withScript({...next, state, seed:draw.seed});
}

// MIXPFormula (0x80d88, 0x80db8). This formula ignores the job's xpPenalty.
export function baseExperience(level, stars) {
  return Math.trunc(f(f(5 * level) * f(1 + f(stars / 30))));
}

export function experienceForNextLevel(level) {
  return level >= MAX_LEVEL ? null : xpCost(level);
}

function xpCost(level) {
  return Math.round(baseExperience(level + 1,2) * (Math.pow(level + 1, f(.47)) - .5));
}

// AwardingBattleNode checks the whole lineup after victory, also without a
// new level. Each evolved form is built at the old level and grade with fresh XP.
export function awardExperience(content, member, points) {
  let xp = (member.xp ?? 0) + points, level = member.level;
  while (level < MAX_LEVEL && xp >= xpCost(level)) {
    xp -= xpCost(level);
    level++;
  }
  let monsterId = member.monsterId;
  let evolution = content.monsters.get(monsterId).evolution;
  while (evolution?.newType && level >= evolution.levelReq) {
    monsterId = evolution.newType;
    xp = 0;
    evolution = content.monsters.get(monsterId).evolution;
  }
  return {...member,level,monsterId,xp};
}

function hpAfterLevelUp(content,member,next,ocarina) {
  if (member.hp > 0) {
    const before = content.maxHp(member.monsterId,member.level,ocarina);
    const after = content.maxHp(next.monsterId,next.level,ocarina);
    next.hp = Math.max(1,Math.min(after,member.hp + after - before));
  }
  return next;
}

// Reijin's Level Booster directly calls Job.increaseLevel on the first job.
export function levelUpFromItem(content,member,ocarina) {
  if (!content.monsters.has(member.monsterId) || !Number.isInteger(member.level) || member.level < 1 || member.level >= MAX_LEVEL) {
    throw new Error('Dieses Arkadion kann keinen weiteren Level-up erhalten.');
  }
  const xp = Math.max(0,(member.xp ?? 0) - xpCost(member.level));
  return hpAfterLevelUp(content,member,{...member,level:member.level+1,xp},ocarina);
}

export function feedEggMonster(content,recipient,eggMonster,ocarina) {
  if (!content.monsters.has(eggMonster.monsterId) || !Number.isInteger(eggMonster.tier) ||
      eggMonster.tier < 0 || eggMonster.tier > 5 || recipient.level >= MAX_LEVEL) {
    throw new Error('Dieses Arkadion kann diese Fütterung nicht erhalten.');
  }
  // Monster.eatMonster: pays the full next level cost before each increase.
  // The job stops leveling at 99, while unused feed steps still deposit XP.
  let level = recipient.level, xp = recipient.xp ?? 0;
  let hp = recipient.hp ?? content.maxHp(recipient.monsterId,level,ocarina);
  let cachedMaximum;
  const levels = 1 + Math.floor(eggMonster.tier / 2);
  for (let i=0; i<levels; i++) {
    if (level === MAX_LEVEL) {xp += xpCost(level);continue;}
    level++;
    // The party picker supplies a Living with a cold MaxHP cache. The first
    // level notification reads the new maximum twice. Later notifications
    // heal the difference from the preceding cached maximum (0xb6f4c).
    const maximum=content.maxHp(recipient.monsterId,level,ocarina);
    if (hp>0) hp=Math.min(maximum,hp+maximum-(cachedMaximum ?? maximum));
    cachedMaximum=maximum;
  }
  return {...recipient,level,xp,hp};
}

// The generic LivingInfoDisplay has a soul stone conversion option. The
// retail Hunter UI selects HILivingInfoDisplay. No offline reward names
// a SoulStones.* type. Expose the calculation to tools, not as a shop recipe.
export function makeSoulStone(content,member) {
  const monster = content.monsters.get(member.monsterId);
  const id = monster.element + 'SoulStone';
  const {integer,half} = storedStars(monster.stars);
  return {type:'SoulStones.' + id,level:integer + Number(half) + Math.trunc(member.level / 2),
    stats:{...content.soulStones[id].stats}};
}

export function combatResult(content,battle) {
  const {state} = battle;
  if (state.phase !== 'finished') throw new Error('Der Kampf läuft noch.');
  const cause = state.events.at(-1)?.cause;
  const outcome = cause === 'abort' ? 'abort' : cause === 'retreat' || cause === 'escape' && state.winner === 'enemy' ? 'retreat'
    : state.winner === 'player' ? 'win' : state.winner === 'draw' ? 'draw' : 'loss';
  const defeated = state.combatants.filter(m => m.side === 'enemy' && !m.hp && !m.captured && !m.summoned);
  const field = livingOnField(state);
  const eligible = state.combatants.filter(m => m.side === 'player' && !m.spirit && (!m.hp || field.includes(m)));
  const average = defeated.reduce((sum,enemy) => sum + enemy.level,0) / (defeated.length || 1);
  const total = defeated.reduce((sum,m) => {
    const enemy = battle.encounter.enemies.find(e => e.id === m.id);
    const stars = storedStars(content.monsters.get(m.monsterId).stars);
    return sum + Math.trunc(f(baseExperience(m.level,stars.integer + (stars.half ? .5 : 0)) * (enemy?.xpBonus ?? 1)));
  },0);
  const xp = outcome === 'win' && !battle.encounter.rewardClaimed ? Math.trunc(f(total * battle.encounter.xpBonus)) : 0;
  const gains = {}, evolutions = [];
  const party = battle.party.map(original => {
    const member = state.combatants.find(m => m.id === original.id);
    let gain = 0;
    if (xp && eligible.includes(member)) {
      const perMonster = f(xp / eligible.length);
      const softCap = f(f(average) + 5);
      gain = Math.round(Math.max(1, member.level > softCap ? f(perMonster * f(softCap / member.level)) : perMonster));
    }
    gains[original.id] = gain;
    const leveled = outcome === 'win' ? awardExperience(content,original,gain) : {...original};
    const maximum = unbuffedStat(content.monsters.get(leveled.monsterId),'MaxHP',leveled.level,
      [state.teamEquipment.player.statBonuses.MaxHP]);
    if (leveled.monsterId !== original.monsterId) {
      evolutions.push({id:original.id, from:original.monsterId,to:leveled.monsterId});
      return {...leveled,hp:maximum};
    }
    if (!member) return leveled;
    // Summons and sacrifices belong to this battle, the Arkadion remains owned.
    return {...leveled, hp:Math.min(maximum, member.hp > 0 ? Math.max(1, member.hp + maximum - member.maxHP) : 0)};
  });
  const captures = outcome === 'win' ? battle.encounter.enemies.filter(e => state.combatants.some(m => m.id === e.id && m.captured))
    .map(e => ({monsterId:e.monsterId,level:e.level,tier:e.tier,xp:0})) : [];
  return {outcome,party,captures,spent:{...battle.spent},consumedCards:{...battle.consumedCards},xp,gains,evolutions,
    energy:battle.energy ?? 0,usedTotems:[...(battle.usedTotems ?? [])],spiritXp:{...battle.spiritXp}};
}

export { renderCombat } from './combat-view.mjs';
