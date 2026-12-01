import {scriptRef} from './events.mjs';

// UserSavedData.beginTournamentBattle / timeToNextTournament both load
// the double 43200.0 (seconds). Dates in a browser save use milliseconds.
export const tournamentInterval = 43_200_000;

export function tournamentStatus(catalog,game,now = Date.now()) {
  const {bracket = 0,round = 0,lastVictoryAt = null} = game.arena ?? {};
  const tournament = catalog.tournaments[bracket];
  if (!tournament) return {phase:'complete', bracket, round, remainingMs:0,
    event:scriptRef('Events.plist','TournamentFinished')};
  const rounds = tournament.monsterPopulators.length;
  const remainingMs = lastVictoryAt === null ? 0 : Math.max(0,lastVictoryAt + tournamentInterval - now);
  const phase = round === rounds ? 'prize' : remainingMs > 0 ? 'wait' : 'fight';
  return {phase,bracket,round,rounds,name:tournament.name,remainingMs,
    prize:scriptRef('Tournaments.plist',bracket,'treasureData')};
}

export function beginTournamentRound(catalog,game,now = Date.now()) {
  const status = tournamentStatus(catalog,game,now);
  if (status.phase !== 'fight') throw new Error('Diese Turnierrunde ist noch nicht verfügbar.');
  const {bracket,round} = status;
  return {
    ref:scriptRef('Tournaments.plist',bracket,'monsterPopulators',round),
    level:catalog.tournaments[bracket].challengeLevel,background:'ArenaCombat.jpg',
    context:{kind:'arena',bracket,round,allowRetreat:false},
  };
}

export function finishTournamentRound(catalog,game,context,outcome,now = Date.now()) {
  const {bracket,round} = game.arena;
  // Finishing an already settled fight again must not award another round.
  if (context.kind !== 'arena' || context.bracket !== bracket || context.round !== round ||
      !catalog.tournaments[bracket]?.monsterPopulators[round]) return false;
  if (outcome !== 'win') return false;
  game.arena = {...game.arena,round:round+1,lastVictoryAt:now};
  return true;
}

export function claimTournamentPrize(catalog,game) {
  const status = tournamentStatus(catalog,game);
  if (status.phase !== 'prize') throw new Error('Es liegt kein Turnierpreis zur Abholung bereit.');
  // Tournament.rewardKey uses the Tournament object's index property. The
  // six retail dictionaries omit it (zero); their names distinguish prizes.
  const key = 'Tournament.' + status.name + '-' + (catalog.tournaments[status.bracket].index ?? 0);
  const alreadyClaimed = game.story.claimed.includes(key);
  if (!alreadyClaimed) game.story.claimed.push(key);
  game.arena = {...game.arena,bracket:status.bracket+1,round:0};
  return alreadyClaimed ? null : {kind:'loot',ref:status.prize,level:catalog.tournaments[status.bracket].challengeLevel};
}

export function licenseEligibility(catalog,game) {
  const next = catalog.licenses[game.license]?.nextLicense;
  const license = catalog.licenses[next];
  const families = new Set();
  for (const id of game.known) {
    const type = catalog.combat.definitions.get(id);
    if (type && type.category !== 'Summon' && type.canBeOwned !== false) {
      families.add(catalog.scripts.families.get(id) ?? id);
    }
  }
  const quests = new Set(game.story.finished.filter(key => {
    const q = catalog.scripts.quests[key];
    return q && !q.arguments?.plot;
  })).size;
  const heroLevel = game.heroLevel ?? 1;
  return {next,license,types:families.size,quests,heroLevel,
    available:Boolean(license && families.size >= license.monsterTypesRequired &&
      quests >= license.completedQuestsRequired && heroLevel >= license.heroLevelRequired)};
}

export function beginLicenseBattle(catalog,game) {
  const {next,license,available} = licenseEligibility(catalog,game);
  if (!available) throw new Error('Die Voraussetzungen für die Rangprüfung sind noch offen.');
  return {ref:scriptRef('Licenses.plist',next,'monsterPopulator'),level:license.challengeLevel,
    background:'ArenaCombat.jpg',context:{kind:'license',license:next,allowRetreat:false}};
}
