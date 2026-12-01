// The save holds source locations, player decisions and counters. Script bodies
// and dialogue lines are resolved against the imported IPA when they are used.
export function scriptRef(file, ...path) {
  return { file, path };
}

function childRef(ref, ...keys) {
  return scriptRef(ref.file, ...ref.path, ...keys);
}

function keyPath(root, path) {
  let node = root;
  for (const part of path) {
    if (node == null || !Object.hasOwn(node, part)) return undefined;
    node = node[part];
  }
  return node;
}

function at(ref) {
  return ref.file ? [ref.file, ...ref.path].join(' / ') : ref.key;
}

function invalid(ref, message) {
  throw new Error(`${message} (${at(ref)}).`);
}

const QUEST_FILE = 'Quests.plist';
const EVENT_FILE = 'Events.plist';
const CHAT_FILE = 'Chats.plist';
const EVENTS = new Set([
  'AbortCombat', 'AddMapOverlay', 'AddMonster', 'AddQuest', 'Chat', 'CompleteQuest',
  'Flurry', 'GiveItems', 'MoveToTown', 'MoveToWorldMap', 'Music', 'Plot',
  'ScreenColorLayer', 'SetFlags', 'SetHeroType', 'Shake', 'ShowBackground',
  'ShowBattingOrder', 'ShowCanvas', 'Sound', 'StartBattle', 'Wait', 'YesNoQuestion',
].map(name => name + 'GameFlowEvent'));

export async function loadScripts(archive) {
  const [events, quests, chats, settings, monsters] = await Promise.all(
    [EVENT_FILE, QUEST_FILE, CHAT_FILE, 'GameSettings.plist', 'Monsters.plist'].map(file => archive.readPlist(file))
  );
  const definitions = {};
  const parentOf = new Map();
  const monsterGroups = new Map();
  for (const [group, entries] of Object.entries(quests)) {
    for (const [name, quest] of Object.entries(entries)) definitions[group + '.' + name] = quest;
  }
  for (const [group, entries] of Object.entries(monsters)) {
    for (const [name, monster] of Object.entries(entries)) {
      if (!Number.isFinite(monster?.quality)) continue;
      monsterGroups.set(name, group);
      if (monster.evolveData?.newType) parentOf.set(monster.evolveData.newType, name);
    }
  }
  const families = new Map();
  for (const id of monsterGroups.keys()) {
    const visited = new Set();
    let root = id;
    while (parentOf.has(root)) {
      if (visited.has(root)) throw new Error('Zyklische Entwicklungsreihe bei ' + id);
      visited.add(root);
      root = parentOf.get(root);
    }
    families.set(id, root);
  }
  return { archive, events, quests: definitions, chats, settings, families, monsterGroups };
}

export function newStory() {
  return {
    active: {}, finished: [], chats: [], flags: {}, heroType: null,
    claimed: [], overlays: {}, highestLevels: {},
    queue: [], pending: null, serial: 0,
    view: { background: null, backgrounds: [], canvases: [] },
  };
}

function addOnce(list, value) {
  if (!list.includes(value)) list.push(value);
}

export function notifyStory(story, notification) {
  story.view.canvases = story.view.canvases.filter(canvas => !canvas.closeEvents.includes(notification));
}

function matchesTerms(value, has) {
  const terms = Array.isArray(value) ? value : [value];
  return terms.every(term => {
    if (typeof term !== 'string' || !term) throw new Error('Ungültiger Schlüssel in einer IPA-Bedingung.');
    return term.startsWith('!') ? !has(term.slice(1)) : has(term);
  });
}

// Conditions.areMet (ARMv7 0x762c4) tests the mandatory nested condition
// first, then short circuits a successful alternative before its own fields.
export function checkConditions(conditions, story, facts = {}) {
  if (!conditions) return true;
  if (conditions.andCondition && !checkConditions(conditions.andCondition, story, facts)) return false;
  if (conditions.orCondition && checkConditions(conditions.orCondition, story, facts)) return true;
  for (const [key, value] of Object.entries(conditions)) {
    let ok;
    switch (key) {
      case 'andCondition': case 'orCondition': continue;
      case 'chats': ok = matchesTerms(value, id => story.chats.includes(id)); break;
      case 'inProgressQuests': ok = matchesTerms(value, id => Object.hasOwn(story.active, id)); break;
      case 'finishedQuests': ok = matchesTerms(value, id => story.finished.includes(id)); break;
      case 'recipeCount': ok = (facts.recipeCount ?? 0) >= value; break;
      // These five localization codes take the game's alternate character selection path.
      case 'languageFilter': ok = !value || !['fr', 'es', 'de', 'it', 'ja'].includes((facts.language ?? 'de').split('-')[0]); break;
      default: throw new Error('Unbekannte IPA-Bedingung ' + key + '.');
    }
    if (!ok) return false;
  }
  return true;
}

function questDefinition(content, name) {
  if (!Object.hasOwn(content.quests, name)) throw new Error('Unbekannte IPA-Quest ' + name + '.');
  return content.quests[name];
}

function isChallenge(quest) {
  return ['LevelUpMonstersQuest', 'CollectMonstersQuest'].includes(quest.class);
}

export function canOfferQuest(content, story, name, facts = {}) {
  const quest = questDefinition(content, name);
  return !isChallenge(quest) && !Object.hasOwn(story.active, name) && !story.finished.includes(name) &&
    Object.keys(story.active).length < content.settings.maxQuests &&
    checkConditions(quest.arguments.conditions, story, facts);
}

export function questProgress(content, story, name) {
  const quest = questDefinition(content, name);
  const args = quest.arguments;
  if (isChallenge(quest)) {
    const families = new Set();
    for (const [id, level] of Object.entries(story.highestLevels)) {
      if (args.level && level < args.level) continue;
      if (args.typeFilter && content.monsterGroups.get(id) !== args.typeFilter) continue;
      families.add(content.families.get(id) ?? id);
    }
    return { current: families.size, target: args.num, ready: families.size >= args.num };
  }
  if (!['VisitTownQuest', 'CatchMonstersQuest', 'WinBattleQuest'].includes(quest.class)) {
    throw new Error('Unbekannte IPA-Questklasse ' + quest.class + ' (' + name + ').');
  }
  const target = args.quantity ?? 1;
  const current = story.finished.includes(name) ? target : story.active[name] ?? 0;
  return { current, target, ready: current >= target };
}

export function canTurnInQuest(content, story, name) {
  if (story.finished.includes(name)) return false;
  return (Object.hasOwn(story.active, name) || isChallenge(questDefinition(content, name))) &&
    questProgress(content, story, name).ready;
}

// Quest notifications only change eligibility. The original turn-in events
// and tavern/challenge interactions decide when to run the end script.
export function recordQuestAction(content, story, action) {
  if (action.kind === 'monster') {
    const id = action.id?.split('.').at(-1);
    if (!content.monsterGroups.has(id) || !Number.isInteger(action.level) || action.level < 1) {
      throw new Error('Unbekannter Archedion oder ungültiges Level für das Monsterbuch.');
    }
    story.highestLevels[id] = Math.max(action.level, story.highestLevels[id] ?? 0);
    return;
  }
  for (const name of Object.keys(story.active)) {
    const quest = questDefinition(content, name);
    const args = quest.arguments;
    const capture = action.kind === 'capture' && quest.class === 'CatchMonstersQuest' &&
      (!args.type || action.id === args.type);
    const visit = action.kind === 'visit' && quest.class === 'VisitTownQuest' && args.townName === action.town;
    const victory = action.kind === 'victory' && quest.class === 'WinBattleQuest' && action.questKey === name;
    if (capture || visit || victory) story.active[name] = Math.min(args.quantity ?? 1, story.active[name] + 1);
  }
}

function normalized(ref) {
  if (typeof ref === 'string') {
    if (ref.startsWith('chat:')) return { op: 'chat', key: ref.slice(5) };
    return scriptRef(EVENT_FILE, ...ref.split('.'));
  }
  if (ref?.file && Array.isArray(ref.path)) return ref;
  if (ref?.op && typeof ref.key === 'string') return ref;
  throw new Error('Eine Skriptreferenz mit IPA-Datei und Schlüsselpfad wird benötigt.');
}

async function nodeAt(content, ref) {
  switch (ref.op) {
    case 'chat': return { class: 'ChatGameFlowEvent', arguments: { chatKey: ref.key } };
    case 'offer': return { class: 'AddQuestGameFlowEvent', arguments: { questName: ref.key } };
    case 'turnIn': return { class: 'CompleteQuestGameFlowEvent', arguments: { questName: ref.key } };
  }
  const node = keyPath(await content.archive.readPlist(ref.file), ref.path);
  if (node == null) invalid(ref, 'Skriptverweis fehlt in der IPA');
  return node;
}

function questRef(name, ...path) {
  return scriptRef(QUEST_FILE, ...name.split('.'), 'arguments', ...path);
}

function chatEntry(content, key) {
  return keyPath(content.chats, key.split('.')) ?? {};
}

// findNextEventInEventValues: chooses one entry. GameFlowEvent.canExecute
// also checks its children; the engine does not play an introductory chat
// for a turn-in whose final CompleteQuest cannot execute. Freeze the chosen
// chain before it can modify its own flags or quest state.
async function plan(content, story, input, facts, depth = 0) {
  const ref = normalized(input);
  if (depth > 128) invalid(ref, 'Zyklischer oder zu tief verschachtelter Skriptverweis');
  const node = await nodeAt(content, ref);
  if (typeof node === 'string') return plan(content, story, node, facts, depth + 1);
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) {
      const branch = await plan(content, story, childRef(ref, i), facts, depth + 1);
      if (branch) return branch;
    }
    return null;
  }
  if (!EVENTS.has(node.class)) invalid(ref, 'Unbekannte IPA-Ereignisklasse ' + node.class);
  const args = node.arguments ?? {};
  if (!checkConditions(args.conditions, story, facts)) return null;
  if (node.class === 'ChatGameFlowEvent' && chatEntry(content, args.chatKey).alwaysShow === false &&
      story.chats.includes(args.chatKey)) return null;
  if (node.class === 'AddQuestGameFlowEvent' && !canOfferQuest(content, story, args.questName, facts)) return null;
  if (node.class === 'CompleteQuestGameFlowEvent' && !canTurnInQuest(content, story, args.questName)) return null;
  if (!args.nextEvent) return [ref];
  const next = await plan(content, story, childRef(ref, 'arguments', 'nextEvent'), facts, depth + 1);
  return next ? [ref, ...next] : null;
}

export async function canRunEvent(content, story, ref, facts = {}) {
  return Boolean(await plan(content, story, ref, facts));
}

export function queueEvent(story, ref, { front = false } = {}) {
  const job = { step: 'select', ref: normalized(ref) };
  if (front) story.queue.unshift(job);
  else story.queue.push(job);
}

export function queueQuestOffer(story, name) {
  queueEvent(story, { op: 'offer', key: name });
}

export function queueQuestTurnIn(story, name) {
  queueEvent(story, { op: 'turnIn', key: name });
}

function beginChain(story, refs) {
  if (!refs?.length) return;
  const scope = ++story.serial;
  story.queue.unshift(...refs.map(ref => ({ step: 'run', ref, scope })), { step: 'cleanup', scope });
}

function syncBackground(story) {
  story.view.background = story.view.backgrounds.at(-1)?.file ?? null;
}

function cleanScope(story, scope) {
  story.view.backgrounds = story.view.backgrounds.filter(layer => layer.scope !== scope || layer.keep);
  story.view.canvases = story.view.canvases.filter(layer => layer.scope !== scope || !layer.autoremove);
  syncBackground(story);
}

export function clearStoryScene(story) {
  delete story.view.showBattingOrder;
  story.view.backgrounds = [];
  story.view.background = null;
  story.view.canvases = story.view.canvases.filter(layer => layer.notification);
}

function textVariable(story, value) {
  return typeof value === 'string' ? value.replace(/\$\$(\w+)\$\$/g, (original, name) => story.flags[name] ?? original) : null;
}

function dialogue(content, story, key) {
  const entry = chatEntry(content, key);
  const messages = entry.messages?.length ? entry.messages : [key + 'ChatKey'];
  return messages.map((textKey, index) => {
    const images = entry.images ?? [];
    const data = images[Math.min(index, images.length - 1)];
    return {
      textKey, image: textVariable(story, typeof data === 'string' ? data : data?.image),
      side: data?.forceSide == null ? null : Number(data.forceSide), scale: Number(data?.scale ?? 1),
    };
  });
}

async function canvasData(content, file) {
  const canvas = await content.archive.readPlist(file);
  const choices = [];
  async function visit(children, path) {
    for (const [name, child] of Object.entries(children ?? {})) {
      const childPath = [...path, name];
      if (child.touchEvent) {
        let image = child.spriteFile ?? child.spriteFrame ?? null;
        if (child.plistFilenameLookup) {
          const lookup = child.plistFilenameLookup;
          image = keyPath(await content.archive.readPlist(lookup.filename), lookup.keypath.split('.'));
        }
        const prompt = child.touchEvent.arguments?.nextEvent?.arguments;
        choices.push({
          id: childPath.filter((_, i) => i % 2 === 1).join('/'), image,
          labelKey: prompt?.titleKey ?? child.localizationKey ?? child.children?.text?.localizationKey ?? null,
          closes: child.touchEvent === 'close', stay: child.leaveOnTouch === true,
          ref: scriptRef(file, ...childPath, 'touchEvent'),
        });
      }
      if (child.children) await visit(child.children, [...childPath, 'children']);
    }
  }
  await visit(canvas.children, ['children']);
  return { children: canvas.children ?? {}, context: canvas.context ?? {}, choices };
}

function removeCanvas(story, id) {
  story.view.canvases = story.view.canvases.filter(layer => layer.id !== id);
}

function rewardIdentity(args, facts, ref) {
  if (args.forceNotUnique) return null;
  if (!args.uniqueIdentifier) invalid(ref, 'Kennung für einmalige Beute fehlt');
  if (!args.appendLocationToIdentifier) return args.uniqueIdentifier;
  if (!facts.locationId) invalid(ref, 'Ortskennung für ortsgebundene Beute fehlt');
  return args.uniqueIdentifier + '@' + facts.locationId;
}

function finishQuest(story, name) {
  delete story.active[name];
  addOnce(story.finished, name);
}

async function runEvent(content, story, job, facts) {
  const { ref, scope } = job;
  const node = await nodeAt(content, ref);
  const args = node.arguments ?? {};
  switch (node.class) {
    case 'ChatGameFlowEvent':
      addOnce(story.chats, args.chatKey);
      return { kind: 'chat', ref, key: args.chatKey, index: 0 };
    case 'AddQuestGameFlowEvent': {
      const { questName } = args;
      if (!canOfferQuest(content, story, questName, facts)) return null;
      story.active[questName] = 0;
      if (questDefinition(content, questName).arguments.startEvent) {
        queueEvent(story, questRef(questName, 'startEvent'), { front: true });
      }
      return null;
    }
    case 'CompleteQuestGameFlowEvent': {
      const { questName } = args;
      if (!canTurnInQuest(content, story, questName)) return null;
      const endEvent = questDefinition(content, questName).arguments.endEvent;
      const end = endEvent ? { step: 'select', ref: questRef(questName, 'endEvent') } : null;
      const turnIn = { step: 'turnIn', key: questName };
      story.queue.unshift(...(args.rewardLast ? [end, turnIn] : [turnIn, end]).filter(Boolean));
      return null;
    }
    case 'SetFlagsGameFlowEvent':
      Object.assign(story.flags, args.flags);
      return null;
    case 'SetHeroTypeGameFlowEvent':
      story.heroType = args.type;
      return null;
    case 'AddMapOverlayGameFlowEvent': {
      const overlays = story.overlays[args.world] ??= [];
      addOnce(overlays, args.overlay);
      return null;
    }
    case 'FlurryGameFlowEvent':
      // Original analytics have no game-state effect.
      return null;
    case 'GiveItemsGameFlowEvent': {
      const claim = rewardIdentity(args, facts, ref);
      if (claim && story.claimed.includes(claim)) return null;
      return { kind: 'reward', ref, claim, locationId: facts.locationId ?? null };
    }
    case 'ShowCanvasGameFlowEvent': {
      const { context } = await canvasData(content, args.file);
      if (args.newScene) clearStoryScene(story);
      const id = ++story.serial;
      story.view.canvases.push({ id, scope, file: args.file, closeEvents: context.closeEvents ?? [],
        autoremove: Boolean(args.autoremoveOnComplete), notification: Boolean(args.onNotificationLayer) });
      return { kind: 'canvas', ref, canvasId: id };
    }
    case 'ShowBackgroundGameFlowEvent':
      if (args.newScene) clearStoryScene(story);
      story.view.backgrounds.push({ file: args.file, scope, keep: Boolean(args.leaveBehind) });
      syncBackground(story);
      return { kind: 'presentation', ref };
    case 'MoveToTownGameFlowEvent': case 'MoveToWorldMapGameFlowEvent':
      return { kind: 'move', ref };
    case 'MusicGameFlowEvent':
      if(args.blockMusic)story.musicBlocked=true;
      if(args.unblockMusic)story.musicBlocked=false;
      return { kind:'presentation', ref };
    case 'SoundGameFlowEvent': case 'ShakeGameFlowEvent':
    case 'WaitGameFlowEvent': case 'ScreenColorLayerGameFlowEvent': case 'PlotGameFlowEvent':
      if (args.newScene) clearStoryScene(story);
      return { kind: 'presentation', ref };
    case 'ShowBattingOrderGameFlowEvent': return { kind: 'party', ref };
    case 'AddMonsterGameFlowEvent': return { kind: 'monster', ref };
    case 'YesNoQuestionGameFlowEvent': return { kind: 'question', ref };
    case 'StartBattleGameFlowEvent': return { kind: 'battle', ref };
    case 'AbortCombatGameFlowEvent': return { kind: 'abortBattle', ref };
    default: invalid(ref, 'Unbekannte IPA-Ereignisklasse ' + node.class);
  }
}

async function describe(content, story, pending) {
  if (pending.kind === 'chat') {
    return { ...pending, lines: dialogue(content, story, pending.key) };
  }
  if (pending.kind === 'reward' && pending.quest) {
    const args = questDefinition(content, pending.quest).arguments;
    return { ...pending, source: pending.quest, treasureData: args.treasureData, challengeLevel: args.challengeLevel };
  }
  const node = await nodeAt(content, pending.ref);
  const { nextEvent, ...args } = node.arguments ?? {};
  switch (pending.kind) {
    case 'reward': return { ...pending, source: args.uniqueIdentifier, treasureData: args.treasureData,
      challengeLevel: Number(args.challengeLevel ?? 0) };
    case 'canvas': return { ...pending, file: args.file, ...await canvasData(content, args.file) };
    case 'move': return { ...pending, to: node.class === 'MoveToTownGameFlowEvent' ? 'town' : 'world',
      town: args.town, world: args.world, poi: args.poi };
    case 'presentation': return { ...pending, type: node.class.replace('GameFlowEvent', ''), ...args };
    case 'monster': return { ...pending, creationData: args.creationData };
    case 'question': return { ...pending, titleKey: args.titleKey, messageKey: args.messageKey };
    case 'battle': return { ...pending, ...args };
    default: return { ...pending };
  }
}

export async function nextEffect(content, story, facts = {}) {
  for (let steps = 0; steps < 1024; steps++) {
    if (story.pending) return describe(content, story, story.pending);
    const job = story.queue[0];
    if (!job) return { kind: 'idle' };
    // Keep an unreadable job in place so a diagnostic or transient reader
    // failure never silently skips part of a quest.
    if (job.step === 'select') {
      const refs = await plan(content, story, job.ref, facts);
      story.queue.shift();
      beginChain(story, refs);
    } else if (job.step === 'run') {
      // runEvent may prepend a subevent before returning.
      const result = await runEvent(content, story, job, facts);
      story.queue.splice(story.queue.indexOf(job), 1);
      story.pending = result;
    } else if (job.step === 'turnIn') {
      const args = questDefinition(content, job.key).arguments;
      story.queue.shift();
      if (story.finished.includes(job.key)) continue;
      if (args.treasureData) story.pending = { kind: 'reward', quest: job.key, claim: null };
      else finishQuest(story, job.key);
    } else if (job.step === 'cleanup') {
      cleanScope(story, job.scope);
      story.queue.shift();
    } else if (job.step === 'resumeCanvas') {
      story.queue.shift();
      if (story.view.canvases.some(layer => layer.id === job.pending.canvasId)) story.pending = job.pending;
    } else {
      throw new Error('Unbekannte Skriptposition im Spielstand.');
    }
  }
  throw new Error('Das IPA-Skript erreicht innerhalb von 1024 Schritten keinen Haltepunkt.');
}

export async function resolveEffect(content, story, response = {}) {
  const pending = story.pending;
  if (!pending) throw new Error('Kein offener Skriptschritt.');
  const effect = await describe(content, story, pending);
  switch (pending.kind) {
    case 'chat':
      if (pending.index + 1 < effect.lines.length) {
        pending.index++;
        return;
      }
      break;
    case 'canvas': {
      if (!effect.choices.length && response.choice == null) break;
      const choice = effect.choices.find(option => option.id === response.choice);
      if (!choice) throw new Error('Eine der sichtbaren Originaloptionen auswählen.');
      if (choice.stay && !choice.closes) story.queue.unshift({ step: 'resumeCanvas', pending });
      else removeCanvas(story, pending.canvasId);
      if (!choice.closes) queueEvent(story, choice.ref, { front: true });
      break;
    }
    case 'question':
      if (typeof response.yes !== 'boolean') throw new Error('Eine ausdrückliche Ja-/Nein-Antwort wird benötigt.');
      queueEvent(story, childRef(pending.ref, 'arguments', response.yes ? 'yesEvent' : 'noEvent'), { front: true });
      break;
    case 'reward': case 'monster':
      if (response.applied !== true) throw new Error('Die Vergabe an Team oder Inventar ist noch offen.');
      if (pending.quest) finishQuest(story, pending.quest);
      if (pending.claim) addOnce(story.claimed, pending.claim);
      break;
    case 'battle':
      if (!['win', 'loss', 'abort', 'noEncounter'].includes(response.outcome)) throw new Error('Der Kampf benötigt ein tatsächliches Ergebnis.');
      break;
    case 'move':
      clearStoryScene(story);
      break;
  }
  story.pending = null;
}
