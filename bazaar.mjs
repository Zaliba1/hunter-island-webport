import { checkConditions } from './events.mjs';

// BlackMarketMenuItem.activate: (ARMv7 0xff4e4) builds its ordinary menu
// from news, deals and unclaimed news rewards. Town/building enterEvents run
// independently, and may start an offline battle or offer a quest first.
export function offlineBazaar(catalog) {
  return {
    title: catalog.strings.NoBlackMarketTitleKey,
    message: catalog.strings.NoBlackMarketMessageKey,
  };
}

// UserSavedData.numberOfRecipesKnown and Recipe.destroyFromPickup. Acquiring
// the ingredients, viewing the recipe list and producing a monster do not
// call learnCombineRecipeForMonsterSimpleType:.
export function learnedRecipeCount(game) {
  return new Set(game.recipes).size;
}

// TownWarpMenuItem.activate: (0x10103c) checks the source town's portal
// conditions. Both PrecannedBigMapNode and townPicked: check visitedTowns
// for destinations. The map also has a selectable marker for the origin.
export function warpDestinations(catalog, game) {
  if (game.place.mode !== 'town') return [];
  const towns = catalog.world.towns;
  const town = towns[game.place.poi];
  if (!town) return [];
  const facts = { language: game.language, recipeCount: learnedRecipeCount(game) };
  const eligible = conditions => checkConditions(conditions, game.story, facts);
  if (!eligible(town.portalConditions) || !town.buildings.some(building =>
    building.class === 'TownWarpMenuItem' && eligible(building.conditions))) return [];
  const visited = new Set(game.visited);
  return Object.keys(towns).filter(id => visited.has(id))
    .sort((left, right) => towns[left].sortOrder - towns[right].sortOrder);
}

// HIMonsterCombineNode.buildCombineMonsterGridWithGridSize:forPage:cardNodesOut:
// (0x19e628). Public recipes occupy a card before they are learned. The
// original displays question marks for unknown ingredient identities and
// for a result that the player has never owned. Hidden recipes have no
// card at all until their recipe item is acquired.
export function fusionCards(catalog, game) {
  const learned = new Set(game.recipes);
  const hidden = new Set(catalog.settings.hiddenRecipes);
  const known = new Set(game.known);
  const membersByType = new Map();
  for (const member of game.roster) {
    if (!membersByType.has(member.monsterId)) membersByType.set(member.monsterId, []);
    membersByType.get(member.monsterId).push(member.id);
  }
  const cards = [];
  for (const monster of catalog.combat.monsters.values()) {
    if (monster.category !== 'Combine') continue;
    const id = monster.id;
    const hasRecipe = learned.has(id);
    if (hidden.has(id) && !hasRecipe) continue;
    const parts = catalog.combines[id];
    if (!parts?.length) throw new Error('Zutaten fehlen für das IPA-Rezept ' + id);
    const quantities = new Map();
    for (const part of parts) quantities.set(part, (quantities.get(part) || 0) + 1);
    const ingredients = Array.from(quantities, ([part, quantity]) => ({
      id: hasRecipe ? part : null, quantity,
      members: hasRecipe ? [...(membersByType.get(part) || [])] : [],
    }));
    const canFuse = hasRecipe && ingredients.every(part => part.members.length >= part.quantity);
    cards.push({
      id, index: monster.index, learned: hasRecipe, result: hasRecipe && known.has(id) ? id : null,
      ingredients, canFuse, messageKey: hasRecipe ? (canFuse ? null : 'MakeMonsterFail') : 'NoRecipe',
    });
  }
  return cards.sort((left, right) => left.index - right.index);
}
