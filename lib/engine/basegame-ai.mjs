import { combatSkillOptions } from './combat-skills.mjs';
import { canUseElementCall } from './team-battle.mjs';
import { livingOnField } from './reserves.mjs';
import { ORIGINAL_ACTIVE_SIZE } from './team-limits.mjs';
import { teamAiActions } from './team-ai.mjs';
import { matchingEnemyTargets } from './team-targets.mjs';

function fullIpaAction(state, field, actor, plan, nextUint32, monsters) {
  const friends = field.filter(member => member.side === actor.side);
  const enemies = field.filter(member => member.side !== actor.side);
  const reserves = side => state.reserveIds?.[side]?.length ?? 0;
  const pick = pool => pool.splice(nextUint32() % pool.length, 1)[0];
  let targetIds;
  switch (plan.target) {
    case 'self': targetIds = [actor.id]; break;
    case 'team': targetIds = friends.map(member => member.id); break;
    case 'friend': {
      const others = friends.filter(member => member.id !== actor.id);
      targetIds = [others.length ? pick(others).id : actor.id];
      break;
    }
    case 'friends':
      targetIds = friends.filter(member => member.id !== actor.id).map(member => member.id);
      if(!targetIds.length && plan.effect==='heal')targetIds.push(actor.id);
      break;
    case 'enemy': targetIds = [pick(enemies).id]; break;
    case 'enemies': {
      if (plan.targetCount === 'all') targetIds = enemies.map(member => member.id);
      else if (plan.targetCount === 'matching') {
        const primary = enemies[nextUint32() % enemies.length];
        targetIds = matchingEnemyTargets(enemies, primary.id, monsters);
      } else targetIds = Array.from({ length: Math.min(plan.targetCount, enemies.length) }, () => pick(enemies).id);
      break;
    }
  }
  if (!targetIds?.length || (plan.escape && state.allowRetreat === false) ||
      (plan.reserveSacrifice && !reserves(actor.side)) ||
      (plan.reserveElement && !canUseElementCall(state, actor.side, plan.reserveElement, monsters)) ||
      (plan.scramble && reserves(field.find(member => member.side !== actor.side).side) < 2) ||
      (plan.rotation && targetIds.some(id => !reserves(field.find(member => member.id === id).side))) ||
      (plan.barrier && plan.target === 'self' && actor.buffs?.length) ||
      (plan.summon?.copy && (reserves(actor.side) || friends.filter(m => !m.spirit).length >= ORIGINAL_ACTIVE_SIZE))) return null;
  return { plan, targetIds };
}

// Projection of the original IPA policy onto the simulator's executable skills.
export function chooseBasegameTeamAction(state, monsters, { catalog, skillPlans, statuses, slotOrder }, nextUint32, history, full = true) {
  const field = livingOnField(state), actor = field.find(member => member.id === state.actorId);
  const monster = monsters.get(actor.monsterId);
  const reference = new Map(monster.skills.map(skill => [skill.slot, skill]));
  const grouped = new Map();
  const actions = full ? (skillPlans?.get(monster.id) ?? combatSkillOptions(monster, catalog, { statuses }))
    .filter(plan => plan.supported && /^usable[1-9]\d*$/.test(plan.slot)).map(plan => ({ plan }))
    : teamAiActions(field, actor, monsters, catalog, { statuses, skillPlans: skillPlans?.get(actor.monsterId) });
  for (const action of actions) {
    const slot = action.plan.slot;
    if (!grouped.has(slot)) {
      const def = catalog.abilities[action.plan.type], args = reference.get(slot)?.arguments;
      grouped.set(slot, { actions: [], chance: def?.aiChance ?? args?.aiChance ?? 1,
        once: def?.aiOncePerTarget ?? args?.aiOncePerTarget ?? false, name: args?.instanceName ?? slot,
        weight: action.plan.activation });
    }
    grouped.get(slot).actions.push(action);
  }
  // Job.rebuildAbilities enumerates a Foundation dictionary. A reference recording
  // can supply its enumeration without changing the weights or choosing an action.
  const entries = slotOrder ? [...new Set([...slotOrder,...grouped.keys()])].filter(slot=>grouped.has(slot)).map(slot=>grouped.get(slot)) : [...grouped.values()];
  let candidates = entries.filter(entry =>
    Math.fround(entry.chance) > Math.fround(Math.fround(nextUint32()) / 2 ** 32));
  if (!candidates.length) candidates = entries;
  while (candidates.length) {
    let index = 0;
    if (candidates.length > 1) {
      let roll = nextUint32() % candidates.reduce((sum, entry) => sum + entry.weight, 0);
      while (roll > candidates[index].weight) { roll -= candidates[index].weight; index++; }
    }
    const [entry] = candidates.splice(index, 1);
    const action = full ? fullIpaAction(state, field, actor, entry.actions[0].plan, nextUint32, monsters)
      : entry.actions[entry.actions.length === 1 ? 0 : nextUint32() % entry.actions.length];
    if (!action) continue;
    if (entry.once) {
      const key = `${actor.id}/${entry.name}`;
      const usedTargets = history.get(key) ?? new Set();
      if (action.targetIds.some(id => usedTargets.has(id))) continue;
      action.targetIds.forEach(id => usedTargets.add(id));
      history.set(key, usedTargets);
    }
    return action;
  }
  return null;
}

