import {combatActions, combatResult, fieldHP} from './combat.mjs';
import {livingOnField} from './lib/engine/reserves.mjs';
import {translate} from './language.mjs';

const words = {
  de: {enemy:'Gegner', player:'Deine Arkadions', turn:'Am Zug', reserve:'Reserve', delay:'Zug verzögern',
    retreat:'Flucht versuchen', capture:'Fangen', move:'Fähigkeit einsetzen', skill:'Fähigkeit', target:'Ziel',
    gold:'Gold', silver:'Silber', card:'Fangkarte', owned:'im Inventar', next:'Weiter', enemyTurn:'Gegnerzug',
    ongoing:'Kampf', win:'Sieg', loss:'Niederlage', retreatEnd:'Entkommen', abort:'Kampf beendet', draw:'Unentschieden',
    captured:'Gefangen', failed:'Fang misslungen', escaped:'Flucht misslungen', xp:'Erfahrung', last:'Letzte Aktionen',
    queue:'Zugfolge', noTarget:'Kein Fangziel', wait:'Deine Arkadions warten.', story:'Kampfereignis', auto:'Automatischer Zug',
    cardLabels:['Bronze','Silber','Gold'], health:'KP', statusSleep:'Schlaf', statusPoison:'Gift', statusHaste:'Haste',
    guard:'Wache', gained:'gefangen', heal:'Heilung', used:'setzt ein', missed:'Verfehlt', ko:'besiegt', ability:'Fähigkeit',
    summon:'Geist beschwören',energy:'Energie',empty:'Keine Reserve',spent:'Auf dieser Reise beschworen'},
  en: {enemy:'Opponents', player:'Your Arkadions', turn:'Taking action', reserve:'Reserves', delay:'Delay turn',
    retreat:'Try to retreat', capture:'Capture', move:'Use ability', skill:'Ability', target:'Target',
    gold:'Gold', silver:'Silver', card:'Capture card', owned:'in inventory', next:'Continue', enemyTurn:'Enemy turn',
    ongoing:'Battle', win:'Victory', loss:'Defeat', retreatEnd:'Escaped', abort:'Battle ended', draw:'Draw',
    captured:'Captured', failed:'Capture failed', escaped:'Retreat failed', xp:'Experience', last:'Recent actions',
    queue:'Turn order', noTarget:'No capture targets', wait:'Your Arkadions are waiting.', story:'Battle event', auto:'Automatic turn',
    cardLabels:['Bronze','Silver','Gold'], health:'HP', statusSleep:'Sleep', statusPoison:'Poison', statusHaste:'Haste',
    guard:'Guardian', gained:'captured', heal:'Healing', used:'uses', missed:'Miss', ko:'defeated', ability:'Ability',
    summon:'Summon spirit',energy:'Energy',empty:'No reserves',spent:'Summoned this trip'},
};

const style = `
.hi-combat{display:grid;gap:.8rem;color:inherit;width:100%;margin-inline:auto}
.hi-combat .hc-field{isolation:isolate;position:relative;display:grid;gap:clamp(.65rem,2vw,1.4rem);padding:clamp(.7rem,2vw,1.5rem);border-radius:.7rem;overflow:hidden;background:linear-gradient(150deg,#314549,#1a3731);color:white}
.hc-field>.hc-landscape{position:absolute;inset:0;object-fit:cover;width:100%;height:100%;z-index:-2}
.hc-field:before{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(180deg,#07181370,#0e211824 43%,#0b181dba)}
.hc-field h3,.hc-detail h3{margin:0 0 .45rem;font-size:1rem}
.hc-formation{display:flex;flex-wrap:wrap;gap:.5rem}.hc-side.enemy .hc-formation{justify-content:flex-end}
.hc-side.enemy h3{text-align:right}.hc-slot{flex:1 1 4.8rem;max-width:13rem;min-width:0;display:grid;grid-template-rows:minmax(0,1fr) auto;align-content:end;align-items:end;justify-items:stretch}
.hc-slot img{justify-self:center;object-fit:contain;max-height:clamp(4rem,11vh,9rem);width:100%;filter:drop-shadow(0 3px 4px #0007)}
.hc-slot .hc-stats{display:grid;gap:.15rem;background:#102123eb;padding:.32rem .48rem;border:1px solid #ffffff3b;border-radius:.33rem;line-height:1.2}
.hc-slot.active .hc-stats{border:2px solid #f8d48c}.hc-name{font-weight:bold;overflow-wrap:anywhere}.hc-meta{font-size:.875rem}
.hc-stats progress{width:100%;height:.5rem;accent-color:#69d89d}.hc-side.enemy progress{accent-color:#f1ae72}
.hc-queue,.hc-tools,.hc-controls,.hc-cards{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem}
.hc-queue{font-size:.875rem}.hc-queue span{padding:.12rem .45rem;border:1px solid currentColor;border-radius:.3rem}
.hc-controls select{max-width:100%;min-width:7rem}.hc-controls label{display:grid;gap:.18rem}
.hi-combat button,.hi-combat select{min-height:2.5rem}.hc-cards button{display:grid}.hc-cards small{display:block;font-size:.875rem}
.hc-detail{display:grid;gap:.6rem}.hc-details summary{cursor:pointer}.hc-detail h2,.hc-result h2,.hc-result p{margin:0}.hc-events{margin:.4rem 0 0;padding-inline-start:1.5rem}
@media(max-width:34rem){.hc-field{padding:.5rem}.hc-slot .hc-stats{padding:.25rem}.hc-name,.hc-meta{font-size:.875rem}.hc-controls{align-items:end}}
`;

function node(tag, value = '', cls = '') {
  const element = document.createElement(tag);
  if (value) element.textContent = value;
  if (cls) element.className = cls;
  return element;
}

function button(text, fn) {
  const b = node('button', text);
  b.type = 'button';
  b.addEventListener('click', fn);
  return b;
}

function select(label, rows) {
  const wrapper = node('label',label);
  const control = node('select');
  for (const [value,name] of rows) {
    const option = node('option',name);
    option.value = value;
    control.append(option);
  }
  wrapper.append(control);
  return [wrapper,control];
}

function imageAt(parent, file, imageURL, className = '') {
  if (!file || !imageURL) return;
  const img = node('img','',className);
  img.alt = '';
  parent.prepend(img);
  Promise.resolve(imageURL(file)).then(asset => {
    const url = typeof asset === 'string' ? asset : asset?.url;
    if (url) img.src = url;
    else img.remove();
  }).catch(() => img.remove());
}

export function renderCombat(host,{content,battle,onAction,onContinue,imageURL,language = 'de'}) {
  const localized=word=>translate(language,word,word);
  const t = words[language] ?? Object.fromEntries(Object.entries(words.en).map(([key,word])=>
    [key,Array.isArray(word)?word.map(localized):localized(word)])), state = battle.state;
  const field = livingOnField(state);
  const root = node('section','','hi-combat');
  const css = node('style',style);
  const arena = node('div','','hc-field');
  root.append(css,arena);
  imageAt(arena,battle.encounter.background,imageURL,'hc-landscape');
  const memberName = id => {
    const member = state.combatants.find(row => row.id === id);
    return member ? content.monsters.get(member.monsterId)?.name ?? member.monsterId : '';
  };
  const targetName = id => {
    const member = state.combatants.find(row => row.id === id);
    const duplicates = field.filter(row => row.side === member.side && row.monsterId === member.monsterId);
    const name = memberName(id);
    return duplicates.length > 1 ? name + ' ' + (duplicates.indexOf(member) + 1) : name;
  };
  for (const side of ['enemy','player']) {
    const group = node('div','','hc-side ' + side), slots = node('div','','hc-formation');
    const count = state.reserveIds?.[side]?.length ?? 0;
    group.append(node('h3',t[side] + (count ? ' · ' + t.reserve + ' ' + count : '')),slots);
    for (const m of field.filter(row => row.side === side)) {
      const card = node('div','','hc-slot' + (state.actorId === m.id ? ' active' : ''));
      card.dataset.combatant=m.id;
      imageAt(card,m.monsterId + '.png',imageURL);
      const stats = node('div','','hc-stats'), bar = node('progress');
      bar.max = m.maxHP;
      bar.value = fieldHP(m);
      bar.setAttribute('aria-label',targetName(m.id) + ' ' + t.health);
      stats.append(node('span',targetName(m.id),'hc-name'),bar,
        node('span','Lv. ' + m.level + ' ' + (m.rank ?? '') + ' · ' + fieldHP(m) + '/' + m.maxHP + ' ' + t.health,'hc-meta'));
      const statuses = [['sleepEffects','statusSleep'],['poisonEffects','statusPoison'],['hasteEffects','statusHaste'],['guardEffects','guard']]
        .filter(([key]) => m[key]?.length).map(([,label]) => t[label]);
      if (statuses.length) stats.append(node('span',statuses.join(' · '),'hc-meta'));
      card.append(stats);
      slots.append(card);
    }
    arena.append(group);
  }
  const details = node('div','','hc-detail');
  root.append(details);
  const actor = state.combatants.find(member => member.id === state.actorId);
  const choose = action => {
    for (const b of root.querySelectorAll('button')) b.disabled = true;
    try {
      const promise = onAction(action);
      if (promise?.catch) promise.catch(() => { if (root.isConnected) renderCombat(host,{content,battle,onAction,onContinue,imageURL,language}); });
    } catch (error) {
      renderCombat(host,{content,battle,onAction,onContinue,imageURL,language});
      throw error;
    }
  };
  if (state.phase === 'finished') {
    const result = combatResult(content,battle);
    const pane = node('div','','hc-result');
    pane.append(node('h2',result.outcome === 'retreat' ? t.retreatEnd : t[result.outcome]));
    if (result.xp) pane.append(node('p',t.xp + ' +' + result.xp));
    if (result.captures.length) pane.append(node('p',t.captured + ' · ' + result.captures.map(m => content.monsters.get(m.monsterId).name).join(', ')));
    if (onContinue) pane.append(button(t.next, () => onContinue(result)));
    details.append(pane);
  } else if (battle.script) {
    details.append(node('h2',t.story + ' · ' + battle.script.time + ' TU'));
  } else {
    details.append(node('h2',t.turn + ' · ' + targetName(actor.id)));
    const line = node('div','','hc-queue');
    line.setAttribute('aria-label',t.queue);
    for (const upcoming of state.queue.entries.slice(0,6)) {
      line.append(node('span',targetName(upcoming.id) + ' · ' + (upcoming.time - state.queue.clock) + ' TU'));
    }
    details.append(line);
    if (actor.side !== 'player' || actor.berserk || actor.spirit) {
      details.append(button(t.auto,() => choose({kind:'enemy',turn:state.turn,actorId:actor.id})));
    } else {
      const actions = combatActions(content,battle);
      const skills = actions.filter(a => a.kind === 'skill');
      const controls = node('div','','hc-controls');
      if (skills.length) {
        const bySlot = new Map(skills.map(a => [a.slot,a]));
        const [skillLabel,skillSelect] = select(t.skill,[...bySlot].map(([slot,skill]) => [slot,skill.name + ' · ' + skill.cost + ' TU']));
        const [targetLabel,target] = select(t.target,[]);
        function retarget() {
          target.replaceChildren();
          for (const action of skills.filter(row => row.slot === skillSelect.value)) {
            const option = node('option',action.targetIds.map(targetName).join(' + '));
            option.value = String(skills.indexOf(action));
            target.append(option);
          }
        }
        skillSelect.addEventListener('change',retarget);
        retarget();
        controls.append(skillLabel,targetLabel,button(t.move,() => choose(skills[Number(target.value)])));
      }
      details.append(controls);
      const tools = node('div','','hc-tools');
      const delay = actions.find(a => a.kind === 'delay'), retreat = actions.find(a => a.kind === 'retreat');
      if (delay) tools.append(button(t.delay,() => choose(delay)));
      if (retreat) tools.append(button(t.retreat,() => choose(retreat)));
      details.append(tools);
      if (battle.totems?.length && !battle.encounter.blockSpirits) {
        const block = node('details','','hc-details');
        block.append(node('summary',t.summon + ' · ' + t.energy + ' ' + battle.energy + '/' + battle.maxEnergy));
        const spirits = node('div','','hc-tools');
        for (const id of battle.totems) {
          const action = actions.find(a => a.kind === 'summon' && a.monsterId === id);
          const name = content.monsters.get(id)?.name ?? id;
          const caption = action ? name + ' · Lv. ' + action.level : name + ' · ' +
            (battle.usedTotems.includes(id) ? t.spent : t.energy + ' ' + battle.energy + '/' + battle.maxEnergy);
          const control = button(caption,() => choose(action));
          control.disabled = !action;
          spirits.append(control);
        }
        block.append(spirits);
        details.append(block);
      }
      if (state.reserveIds?.player?.length) {
        const block = node('details','','hc-details');
        block.append(node('summary',t.reserve + ' · ' + state.reserveIds.player.length));
        const list = node('ol');
        for (const id of state.reserveIds.player) {
          const m = state.combatants.find(row => row.id === id);
          list.append(node('li',memberName(id) + ' · Lv. ' + m.level + ' · ' + fieldHP(m) + '/' + m.maxHP + ' ' + t.health));
        }
        block.append(list);
        details.append(block);
      }
      const captures = actions.filter(a => a.kind === 'capture');
      if (captures.length) {
        const block = node('details','','hc-details');
        block.append(node('summary',t.capture));
        const [label,target] = select(t.target,[...new Set(captures.map(a => a.targetId))].map(id => [id,targetName(id)]));
        const cards = node('div','','hc-cards');
        function prices() {
          cards.replaceChildren();
          for (const a of captures.filter(o => o.targetId === target.value)) {
            const buy = button(t.cardLabels[a.card - 1] + ' · ' + Math.round(100 * a.chance) + ' %',() => choose(a));
            buy.append(node('small',a.owned ? t.owned : String(a.amount) + ' ' + t[a.currency]));
            buy.disabled = !a.affordable;
            cards.append(buy);
          }
        }
        target.addEventListener('change',prices);
        prices();
        block.append(label,cards,node('span',battle.wallet.gold+' '+t.gold+' · '+battle.wallet.silver+' '+t.silver));
        details.append(block);
      }
    }
  }
  const events = state.events.flatMap(e => {
    if (e.kind === 'attack') return [memberName(e.actorId) + ' · ' + e.abilityName + ' · ' + memberName(e.targetId) + ' −' + e.damage + ' ' + t.health];
    if (e.kind === 'heal') return [memberName(e.actorId) + ' · ' + e.abilityName + ' · ' + memberName(e.targetId) + ' +' + e.healed + ' ' + t.health];
    if (e.kind === 'captured') return [t.captured + ' · ' + memberName(e.actorId)];
    if (e.kind === 'captureFailed') return [t.failed + ' · ' + memberName(e.targetId)];
    if (e.kind === 'retreatFailed') return [t.escaped];
    if (e.kind === 'died') return [memberName(e.actorId) + ' · ' + t.ko];
    if (e.abilityName && e.actorId && !['bonusAction','sacrificeCheck'].includes(e.kind)) return [memberName(e.actorId) + ' · ' + e.abilityName];
    return [];
  }).slice(-4);
  if (events.length) {
    const list = node('ul','','hc-events');
    for (const message of events) list.append(node('li',message));
    const log = node('details','','hc-details');
    log.append(node('summary',t.last),list);
    details.append(log);
  }
  host.replaceChildren(root);
}
