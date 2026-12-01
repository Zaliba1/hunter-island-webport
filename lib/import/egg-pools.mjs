export const EGG_CATEGORIES = Object.freeze({ Normal: 0, Summon: 1, Combine: 2, Egg: 3, Collection: 4 });
// Original monsterValidForEgg: uses the evolution root if a chain exists, then (enum & ~2) == 0.
export function randomEggCategoryAllowed(category, rootCategory = null) {
  const code = rootCategory ?? category;
  return Number.isInteger(code) && (code & ~2) === 0;
}
export function eggKind(source, path) {
  if (source === 'GameSettings.plist') {
    const table = /\.eggTable\.([^.]+)/.exec(path)?.[1];
    if (table === 'silverEgg') return 'standard';
    if (table === 'firstEgg') return 'starter';
    // The offline 2.02 egg initializer uses the item generators, not these named gold tables.
    if (['defaultSpin', 'noLuckSpin', 'finalFallback'].includes(table)) return 'inactiveGold';
  }
  const item = /\.DestroyOnPickup\.([^.]+)/.exec(path)?.[1];
  if (item === 'Egg') return 'standard';
  if (item === 'FirstEgg') return 'starter';
  if (['MonsterEgg', 'MonsterEggStore', 'MonsterEggAlwaysFever'].includes(item)) return 'gold';
  return 'unknown';
}
export function eggMembership(generator, monsterId, definitions, rootMemo = new Map()) {
  const args = generator.arguments || {}, definition = definitions[monsterId];
  if (generator.method === 'explicit') return args.monsters?.includes(monsterId) ? 'explicit' : null;
  if (!definition || !Number.isFinite(Number(args.minQuality)) || !Number.isFinite(Number(args.maxQuality))) return 'unresolved';
  if (definition.quality < Number(args.minQuality) || definition.quality > Number(args.maxQuality)) return null;
  if (Array.isArray(args.excludeList) && args.excludeList.includes(monsterId)) return null;
  if (args.excludeList != null && !Array.isArray(args.excludeList)) return 'unresolved';
  const roots = (id, seen = new Set()) => {
    if (rootMemo.has(id)) return rootMemo.get(id);
    if (seen.has(id)) return [null];
    const next = new Set(seen); next.add(id);
    const parents = Object.keys(definitions).filter(key => definitions[key].evolveData?.newType === id);
    const result = parents.length ? parents.flatMap(parent => roots(parent, next)) : [EGG_CATEGORIES[definitions[id]?.category] ?? null];
    rootMemo.set(id, result); return result;
  };
  const categories = roots(monsterId), valid = categories.map(code => code == null ? null : randomEggCategoryAllowed(code));
  if (valid.every(value => value === false)) return null;
  return valid.every(value => value === true) ? 'filtered' : 'unresolved';
}
