import { scriptRef } from './events.mjs';

function inDungeon(dungeon, game) {
  const place = game.place;
  return place.mode === 'dungeon' && place.file === dungeon.file &&
    Number.isInteger(place.floor) && place.floor >= 1 && place.floor <= dungeon.lastFloor;
}

// CatchQuestDisplay.showCatchQuestDisplayForDungeon: (0x1297d4). Each
// named monster is looked up in the player's lifetime highest-level table,
// keyed by its exact species (UserSavedData, 0xdf0b4).
export function dungeonCatchStatus(dungeon, game) {
  if (!dungeon.catchQuestData) return null;
  const key = 'CatchQuest.' + dungeon.instanceName;
  const targets = dungeon.catchQuestData.types.map(id => ({ id, found: game.story.highestLevels[id] >= 1 }));
  const ready = targets.every(target => target.found);
  const claimed = game.story.claimed.includes(key) || Boolean(game.catchQuestsDone?.includes(dungeon.instanceName));
  return { key, targets, ready, claimed, canClaim: ready && !claimed && inDungeon(dungeon, game) };
}

// DungeonNode.finishEnter (0x12bbc2–0x12bde8). On floor entry and return
// from battle the native code compares a set with Player.transientProperties.
// The same transient set is shared between dungeons during one play session.
export function dungeonCatchPrompt(dungeon, game, transient) {
  const status = dungeonCatchStatus(dungeon, game);
  if (!status || status.claimed || !inDungeon(dungeon, game)) return null;
  const found = status.targets.filter(target => target.found).map(target => target.id);
  const previous = transient.tempCatchQuestFound;
  if (previous && previous.length === found.length && found.every(id => previous.includes(id))) return null;
  transient.tempCatchQuestFound = found;
  return status;
}

// CatchQuestDisplay.rejectFromTouchEnded:withEvent: (0x12a1d8–0x12a518).
// Reserve the native reward key together with the pending IPA loot in the
// campaign transaction, so reopening the chest cannot dispense a second egg.
export function claimDungeonCatch(dungeon, game) {
  const status = dungeonCatchStatus(dungeon, game);
  if (!status?.canClaim) throw new Error('Die Fangbelohnung ist hier nicht abholbar.');
  const loot = { kind: 'loot', ref: scriptRef(dungeon.file, 'catchQuestData', 'treasureData'),
    level: dungeon.catchQuestData.challengeLevel };
  game.story.claimed.push(status.key);
  (game.catchQuestsDone ??= []).push(dungeon.instanceName);
  return loot;
}
