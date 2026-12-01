import { loadScripts } from './events.mjs';
import { createWorld } from './world.mjs';
import { loadCombatContent } from './combat.mjs';

export async function loadContent(archive, language='de') {
  const strings = await archive.readPlist(language + '.lproj/Localizable.strings');
  const files = ['GameSettings','Items','Licenses','Heroes','Combines','Tournaments'];
  const [[settings,items,licenses,heroes,combines,tournaments],scripts,world,combat] = await Promise.all([
    Promise.all(files.map(name => archive.readPlist(name + '.plist'))),
    loadScripts(archive),createWorld(archive),loadCombatContent(archive,strings),
  ]);
  const eggDefinitions = Object.fromEntries(combat.definitions);
  return {archive,hash:archive.sourceSha256,language,strings,settings,items,licenses,heroes,combines,tournaments,
    eggDefinitions,world,combat,scripts};
}

export function placeName(catalog,id) {
  const point = catalog.world.points.get(id);
  const name = point?.args.instanceName ?? id;
  return catalog.strings['Renderable' + name + 'NameKey'] || catalog.strings['Renderable' + id + 'NameKey'] ||
    (point ? (point.region ? point.region + ' · ' : '') + point.x + ', ' + point.y : id);
}
export function questName(catalog,key) {
  const name = key.split('.').at(-1);
  return catalog.strings['Quest' + name + 'TitleKey'] || name;
}
export function localText(catalog,story,key) {
  const text = catalog.strings[key] ?? key ?? '';
  return String(text).replace(/\$\$([A-Za-z0-9_]+)\$\$/g, (original,flag) => {
    const value = story.flags[flag];
    return catalog.strings[value] ?? value ?? original;
  });
}
export function lineText(catalog,story,key) {
  const raw = localText(catalog,story,key);
  const parts = raw.split('&@');
  if (parts.length >= 3) {
    const speaker = parts[1];
    return {speaker:catalog.strings['ChatName' + speaker + 'Key'] ?? catalog.strings[speaker + 'NameKey'] ?? speaker,
      text:parts.slice(2).join('')};
  }
  return {speaker:'',text:raw};
}
