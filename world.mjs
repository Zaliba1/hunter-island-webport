import { decompress } from './lib/import/archive.mjs';
import { xmlTree } from './lib/import/plist.mjs';
import { random as nextFraction } from './random.mjs';

const cardinal = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const coordinate = (x, y) => `over-${x}x${y}`;
const child = (source, ...keys) => ({ file: source.file, path: [...source.path, ...keys] });

export function pair(value) {
  const coordinates = String(value).match(/-?\d+(?:\.\d+)?/g)?.map(Number);
  if (coordinates?.length !== 2) throw new Error('Ungültige Kartenposition: ' + value);
  return coordinates;
}

// Editor materials are placed as 2-by-2 blocks. SmartTileMapInjector reads
// the unchanged layer and selects a separate tile for each quadrant, using
// five two-row groups above the marker in the same retail atlas.
export function resolveSmartTiles(source, width, height, materials) {
  let result = source;
  for (let y = 0; y < height; y += 2) for (let x = 0; x < width; x += 2) {
    const base = source[y * width + x], columns = materials.get(base);
    if (!columns) continue;
    if (result === source) result = source.slice();
    function different(tx, ty) {
      // Both native neighborhood helpers leave the material open at the
      // boundary. Off-map coordinates do not create an exterior edge.
      if (tx < 0 || ty < 0 || tx >= width || ty >= height) return false;
      const offset = source[ty * width + tx] - base;
      return offset !== 0 && offset !== 1 && offset !== columns && offset !== columns + 1;
    }
    for (let dy = 0; dy < 2 && y + dy < height; dy++) for (let dx = 0; dx < 2 && x + dx < width; dx++) {
      const tx = x + dx, ty = y + dy;
      const outsideX = tx + (dx ? 1 : -1), outsideY = ty + (dy ? 1 : -1);
      const horizontal = different(outsideX, ty), vertical = different(tx, outsideY);
      let rows = 2;
      if (horizontal && vertical) rows = 10;
      else if (horizontal) rows = 8;
      else if (vertical) rows = 6;
      else if (different(outsideX, outsideY)) rows = 4;
      result[ty * width + tx] = base + dx + dy * columns - rows * columns;
    }
  }
  return result;
}

export async function readTileMap(archive, file) {
  const tree = xmlTree(new TextDecoder('utf-8', { fatal: true }).decode(await archive.readBytes(file)));
  const width = Number(tree.attrs.width), height = Number(tree.attrs.height);
  if (tree.name !== 'map' || tree.attrs.orientation !== 'orthogonal' ||
      !Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width * height > 1000000) {
    throw new Error('Unbekanntes Kartenformat: ' + file);
  }
  const tilesets = [], layers = [], materials = new Map();
  let offset = [0, 0];
  for (const element of tree.children) {
    const a = element.attrs;
    if (element.name === 'properties') {
      const property = element.children.find(entry => entry.attrs.name === 'offset');
      if (property) offset = pair(property.attrs.value);
    } else if (element.name === 'tileset') {
      const image = element.children.find(entry => entry.name === 'image');
      if (!image) throw new Error('Tileset fehlt: ' + file);
      // Overlay maps refer to ../worldmap-hd.png in the author's map project.
      // All of this game's shipped atlases live directly in the app bundle.
      const filename = image.attrs.source.split('/').at(-1);
      tilesets.push({ first: Number(a.firstgid), image: filename,
        width: Number(image.attrs.width), height: Number(image.attrs.height),
        tileWidth: Number(a.tilewidth), tileHeight: Number(a.tileheight),
        spacing: Number(a.spacing || 0), margin: Number(a.margin || 0) });
      const set = tilesets.at(-1);
      const columns = Math.floor((set.width - 2 * set.margin + set.spacing) / (set.tileWidth + set.spacing));
      for (const tile of element.children.filter(node => node.name === 'tile')) {
        const properties = tile.children.find(node => node.name === 'properties');
        if (properties?.children.some(p => p.attrs.name === 'smart' && p.attrs.value === '1'))
          materials.set(set.first + Number(tile.attrs.id), columns);
      }
    } else if (element.name === 'layer') {
      const data = element.children.find(entry => entry.name === 'data');
      if (Number(a.width) !== width || Number(a.height) !== height ||
          data?.attrs.encoding !== 'base64' || data?.attrs.compression !== 'zlib') throw new Error('Unlesbare Kartenebene: ' + file);
      const compressed = Uint8Array.from(atob(data.text.replace(/\s/g, '')), c => c.charCodeAt(0));
      const bytes = await decompress(compressed, 'deflate', width * height * 4);
      if (bytes.byteLength !== width * height * 4) throw new Error('Kartenebene ist unvollständig: ' + file);
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const gids = Uint32Array.from({ length: width * height }, (_, i) => view.getUint32(i * 4, true));
      layers.push({ name: a.name, visible: a.visible !== '0', gids: resolveSmartTiles(gids, width, height, materials) });
    }
  }
  return { file, width, height, tileWidth: Number(tree.attrs.tilewidth), tileHeight: Number(tree.attrs.tileheight),
    tilesets, layers, offset };
}

function collectPoints(registry, tree, source, region = '') {
  for (const [key, value] of Object.entries(tree)) {
    const reference = child(source, key);
    if (/^over-\d+x\d+$/.test(key)) registry.set(key, { value, source: reference, region });
    else if (value && typeof value === 'object') collectPoints(registry, value, reference, /^A\d+$/.test(key) ? key : region);
  }
}

function buildGraph(map, definitions, pointTypes, towns) {
  const width = map.width / 2, height = map.height / 2;
  const markers = map.layers.find(layer => layer.name === 'pois');
  const paths = map.layers.find(layer => layer.name === 'connections');
  if (!markers || !paths) throw new Error('Wegenetz fehlt in ' + map.file);
  const points = new Map(), roads = new Set(), adjacency = new Map();
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const tile = y * 2 * map.width + x * 2, cell = y * width + x;
    if (paths.gids[tile] || markers.gids[tile]) roads.add(cell);
    if (!markers.gids[tile]) continue;
    const id = coordinate(x, y), definition = definitions.get(id);
    const type = definition?.value.type || 'Outdoor.Generic';
    const detail = type.split('.').reduce((value, part) => value?.[part], pointTypes);
    const args = definition?.value.arguments || {};
    points.set(id, { id, x, y, region: definition?.region || '', type, args, town: towns[id] || null,
      source: definition?.source, background: detail?.combatBackground || null });
  }
  // The original TiledWorldContentProvider flood-fills connections in the four
  // cardinal directions. A POI terminates this branch of the search. Including
  // intermediate POIs in a single move would skip gates and combat triggers.
  for (const point of points.values()) {
    const first = point.y * width + point.x, previous = new Map([[first, -1]]), queue = [first], targets = new Map();
    for (let i = 0; i < queue.length; i++) {
      const current = queue[i], cx = current % width, cy = Math.floor(current / width);
      for (const [dx, dy] of cardinal) {
        const x = cx + dx, y = cy + dy, next = y * width + x;
        if (x < 0 || y < 0 || x >= width || y >= height || !roads.has(next) || previous.has(next)) continue;
        previous.set(next, current);
        const id = coordinate(x, y);
        if (!points.has(id)) { queue.push(next); continue; }
        const path = [];
        for (let p = next; p !== -1; p = previous.get(p)) path.push([p % width, Math.floor(p / width)]);
        targets.set(id, path.reverse());
      }
    }
    adjacency.set(point.id, targets);
  }
  return { width, height, points, roads, adjacency };
}

function findDungeonDoors(value, registry) {
  if (!value || typeof value !== 'object') return;
  if (value.dungeon?.type && typeof value.dungeon.arguments === 'string') {
    registry.set(value.dungeon.arguments, value.dungeon.type);
  }
  for (const entry of Object.values(value)) findDungeonDoors(entry, registry);
}

function fieldAt(table, ordinal, key, exact = false) {
  const record = Object.keys(table).map(Number)
    .filter(n => n <= ordinal && (!exact || n === ordinal) && Object.hasOwn(table[n], key))
    .sort((a, b) => b - a)[0];
  return record === undefined ? null : { value: table[record][key], path: [String(record), key] };
}

async function population(archive, table, source, ordinal) {
  const result = {};
  for (const type of ['monster', 'treasure']) {
    const key = type + 'Populator', field = fieldAt(table, ordinal, key);
    if (!field) { result[key] = null; result[type + 'Source'] = null; continue; }
    const file = typeof field.value === 'string' ? field.value : null;
    result[key] = file ? await archive.readPlist(file) : field.value;
    result[type + 'Source'] = file ? { file, path: [] } : child(source, ...field.path);
  }
  return result;
}

function switchOn(flags, name) {
  const keys = [name, 'script.' + name];
  if (flags instanceof Set) return keys.some(key => flags.has(key));
  if (Array.isArray(flags)) return keys.some(key => flags.includes(key));
  return keys.some(key => Boolean(flags?.[key]));
}

export async function createWorld(archive) {
  const names = ['Overworld', 'PointsOfInterest', 'Towns', 'Dungeons', 'Rooms', 'GameSettings', 'ZoneChanges', 'Worlds'];
  const [config, pointTypes, towns, dungeonTypes, roomTypes, settings, zoneTypes, worlds] =
    await Promise.all(names.map(name => archive.readPlist(name + '.plist')));
  const definitions = new Map(), dungeonFiles = new Map(), tilemaps = new Map(), dungeons = new Map();
  function tileMap(file) {
    if (!tilemaps.has(file)) {
      const request = readTileMap(archive, file).catch(error => { tilemaps.delete(file); throw error; });
      tilemaps.set(file, request);
    }
    return tilemaps.get(file);
  }
  const [map, pointFiles] = await Promise.all([tileMap(config.contentProviderArguments.filename),
    Promise.all(config.poiFiles.map(name => archive.readPlist(name)))]);
  pointFiles.forEach((value, i) => {
    collectPoints(definitions, value, { file: config.poiFiles[i], path: [] });
    findDungeonDoors(value, dungeonFiles);
  });
  findDungeonDoors(towns, dungeonFiles);
  const graph = buildGraph(map, definitions, pointTypes, towns);
  const start = settings.startingCity;
  if (!graph.points.has(start)) throw new Error('Startort fehlt im Wegenetz.');
  const { points, roads, width, height, adjacency } = graph;
  function townMap(poi, flags) {
    const town = towns[poi];
    if (!town) throw new Error('Unbekannte Stadt: ' + poi);
    const data = town.tiledMapData;
    const alternative = data.flagBasedMapFiles?.find(entry => switchOn(flags, entry.flag));
    return tileMap(alternative?.mapFile || data.mapFile);
  }
  async function encounterTable(id, ordinal = 1) {
    const point = points.get(id), encounters = point?.args.encounters;
    if (!encounters?.table) return null;
    if (!Number.isSafeInteger(ordinal) || ordinal < 1) throw new Error('Ungültiger Begegnungszähler.');
    const source = child(point.source, 'arguments', 'encounters', 'table');
    const level = Math.fround(Number(config.challengeLevel) + Math.fround((ordinal - 1) * Number(encounters.itterationScalor ?? 0)));
    return { ...await population(archive, encounters.table, source, ordinal), ordinal,
      challengeLevel: Math.round(Math.fround(level * Number(encounters.levelScalor ?? 1))),
      defaultItemSpawnChance: Number(config.defaultItemSpawnChance ?? 0.25), blockCapture: false,
      enterEvents: point.args.enterEvents || [], enterSource: child(point.source, 'arguments', 'enterEvents'), zones: [] };
  }
  async function dungeon(descriptor) {
    const file = typeof descriptor === 'string' ? descriptor : descriptor?.arguments;
    const type = typeof descriptor === 'string' ? dungeonFiles.get(file) : descriptor?.type;
    if (!file || !dungeonTypes[type] || dungeonFiles.get(file) !== type) throw new Error('Unbekannter Dungeon: ' + file);
    if (!dungeons.has(file)) {
      const request = loadDungeon(archive, file, type, dungeonTypes[type], roomTypes, zoneTypes)
        .catch(error => { dungeons.delete(file); throw error; });
      dungeons.set(file, request);
    }
    return dungeons.get(file);
  }
  function route(from, to, canPass = () => true) {
    if (!points.has(from) || !points.has(to)) return null;
    const previous = new Map([[from, null]]), queue = [from];
    for (let i = 0; i < queue.length; i++) {
      const current = queue[i];
      if (current === to) {
        const path = [];
        for (let p = current; p !== null; p = previous.get(p)) path.push(p);
        return path.reverse();
      }
      if (current !== from && !canPass(current)) continue;
      for (const neighbor of adjacency.get(current).keys()) {
        if (previous.has(neighbor)) continue;
        previous.set(neighbor, current); queue.push(neighbor);
      }
    }
    return null;
  }
  return { start, width, height, towns, points, roads, dungeonFiles, tileMap, townMap, encounterTable, dungeon,
    image: worlds.Overworld.precannedImage, encounterChance: Number(config.encounterChance ?? 0.2),
    spawnIncrement: Number(settings.poiRandomSpawnChanceIncrament ?? 0),
    route,
    neighbors: id => [...(adjacency.get(id)?.keys() || [])],
    path: (from, to) => adjacency.get(from)?.get(to) || null };
}

// Keep this state in the campaign's save. A refresh starts a new cache.
export function allowWildSpawn(world, state, id, random = Math.random) {
  state.decisions ??= {};
  if (!Object.hasOwn(state.decisions, id)) {
    const bonus = Number(state.bonus || 0);
    const success = random() < Math.fround(world.encounterChance + bonus);
    state.decisions[id] = success;
    state.bonus = success ? 0 : Math.fround(bonus + world.spawnIncrement);
  }
  return state.decisions[id];
}

export function pickFixed(table, { random = Math.random, eligible = () => false, active = () => false,
  completed = () => false, used = new Set() } = {}) {
  const candidates = table?.monsterPopulator?.arguments?.fixedEncounters || [];
  for (const [index, fixed] of candidates.entries()) {
    if (used.has(index) || (fixed.conditions && !eligible(fixed.conditions)) || (fixed.questKey && !active(fixed.questKey))) continue;
    const exact = Number(fixed.exactFloor || 0), every = Number(fixed.everyXFloors || 0);
    // DefaultMonsterPopulator appends the repetition number for repeatable
    // unique encounters; a victory in one decade must not consume later ones.
    const repeat = every ? Math.trunc((table.ordinal - exact) / every) : null;
    const uniqueKey = fixed.uniqueKey && (every ? fixed.uniqueKey + repeat : fixed.uniqueKey);
    if (uniqueKey && completed(uniqueKey)) continue;
    if (random() > Number(fixed.chanceToAppear ?? 0)) continue;
    if (exact && exact !== table.ordinal && (!every || (table.ordinal - exact) % every !== 0)) continue;
    return { index, fixed, fixedSource: child(table.monsterSource, 'arguments', 'fixedEncounters', index), uniqueKey };
  }
  return null;
}

function automaticStairs(direction, floor, descriptor, creation) {
  const down = direction === 'Down';
  return {
    type: down ? creation.autoZoneChangeDownType : creation.autoZoneChangeUpType,
    arguments: { instanceName: direction, targetZoneChange: down ? 'Up' : 'Down',
      dungeon: { ...descriptor, dungeonLevel: floor + (down ? 1 : -1) } },
  };
}

// Dungeon.nextSavePointFromFloor: sums savePointEvery + i * the configured
// increment until the rounded cumulative floor exceeds the given floor.
function nextWaypoint(after, creation) {
  const first = Number(creation.savePointEvery || 0);
  if (!first) return 0;
  const increment = Number(creation.savePointItterationScalor || 0);
  let total = 0;
  for (let i = 0; i < 1000; i++) {
    total = Math.fround(total + Math.fround(first + Math.fround(i * increment)));
    if (Math.round(total) > after) return Math.round(total);
  }
  return 0;
}

async function loadDungeon(archive, file, type, base, roomTypes, zoneTypes) {
  const original = await archive.readPlist(file), descriptor = { arguments: file, type };
  const creationData = { ...base.creationData, ...original.creationData };
  const lastFloor = Number(creationData.lastFloor);
  const table = original.populatorData, source = { file, path: ['populatorData'] };
  const thresholds = Object.keys(table).map(Number).sort((a, b) => a - b);
  const populations = new Map(await Promise.all(thresholds.map(async n =>
    [n, await population(archive, table, source, n)])));
  const shapes = Object.entries(creationData.roomTypes).map(([name, override]) => {
    const definition = name.split('.').reduce((node, key) => node?.[key], roomTypes);
    if (!definition) throw new Error('Unbekannter Raumtyp in ' + file + ': ' + name);
    const values = { ...definition, ...override };
    const [width, height] = pair(values.dimensions);
    return { name, width, height, weight: Number(values.frequency || 1) };
  });
  function floor(ordinal) {
    if (!Number.isInteger(ordinal) || ordinal < 1 || ordinal > lastFloor) throw new Error('Ungültiges Stockwerk in ' + file);
    const threshold = thresholds.filter(n => n <= ordinal).at(-1);
    if (threshold === undefined) throw new Error('Fehlende Starttabelle in ' + file);
    // customizeRooms: requests monster/treasure with fallback, but zoneChanges
    // and enterEvents with exact matching (ARMv7 0x9021a–0x90290).
    const row = table[String(ordinal)] || {};
    const exits = row.zoneChanges || [...(ordinal > 1 ? ['Up'] : []), ...(ordinal < lastFloor ? ['Down'] : [])];
    const zones = exits.map((raw, i) => {
      const zone = typeof raw === 'string' ? automaticStairs(raw, ordinal, descriptor, creationData) : raw;
      return { ...zone, source: row.zoneChanges ? child(source, String(ordinal), 'zoneChanges', i) : null,
        sprite: zoneTypes[zone.type]?.rendererData?.spriteFile || null };
    });
    const floorEvents = [];
    for (const [level, data] of Object.entries(original.floorEvents || {})) {
      if (Number(level) === ordinal || (data.every && ordinal % Number(level) === 0)) {
        floorEvents.push({ events: data.events, source: { file, path: ['floorEvents', level, 'events'] } });
      }
    }
    const result = {
      ...populations.get(threshold), ordinal, file, type, instanceName: original.instanceName,
      blockCapture: Boolean(creationData.blockAllCapture), defaultItemSpawnChance: Number(creationData.defaultItemSpawnChance ?? 0.25),
      challengeLevel: Math.trunc(Number(creationData.monsterLevelBase)) +
        Math.round(Math.fround((ordinal - 1) * Number(creationData.monsterLevelFloorScalor ?? 0))),
      enterEvents: row.enterEvents || [], enterSource: child(source, String(ordinal), 'enterEvents'), floorEvents, zones,
      hasWaypoint: nextWaypoint(ordinal - 1, creationData) === ordinal,
    };
    return { ...result, layout: seed => generateLayout(seed, result, shapes, creationData, base.rendererData) };
  }
  return { file, type, instanceName: original.instanceName, creationData, rendererData: base.rendererData,
    lastFloor, floor, catchQuestData: original.catchQuestData || null };
}

// StandardDungeon builds room links, not a series of independent floor menus.
// The Web generator uses the bundle's dimensions, frequencies, spacing, bias,
// population and stairs. Its seeded placement is a reconstruction of the layout
// rules; native arc4random layouts are not interchangeable with these seeds.
export function floorRandom(seed) {
  const stream = {seed};
  return () => nextFraction(stream);
}

function drawShape(shapes, random) {
  let remaining = random() * shapes.reduce((sum, shape) => sum + shape.weight, 0);
  for (const shape of shapes) {
    remaining -= shape.weight;
    if (remaining < 0) return shape;
  }
  return shapes.at(-1);
}

function shuffled(values, random) {
  const copy = [...values];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const right = room => room.x + room.width;
const bottom = room => room.y + room.height;

function makeRoom(id, shape, x, y) {
  return { id, shape: shape.name, x, y, width: shape.width, height: shape.height,
    links: [], zone: null, encounter: false, packIndex: null, treasure: false };
}

function roomPosition(parent, shape, direction, gap, random) {
  const [dx, dy] = direction;
  if (dx) {
    const y = parent.y - shape.height + 1 + Math.floor(random() * (parent.height + shape.height - 1));
    return [dx < 0 ? parent.x - gap - shape.width : right(parent) + gap, y];
  }
  const x = parent.x - shape.width + 1 + Math.floor(random() * (parent.width + shape.width - 1));
  return [x, dy < 0 ? parent.y - gap - shape.height : bottom(parent) + gap];
}

function connector(a, b, gap) {
  if (a.x > b.x || (a.x === b.x && a.y > b.y)) return connector(b, a, gap);
  const top = Math.max(a.y, b.y), end = Math.min(bottom(a), bottom(b));
  if (right(a) + gap === b.x && end > top) {
    const y = Math.floor((top + end - 1) / 2);
    return [[right(a) - 1, y], [b.x, y]];
  }
  const left = Math.max(a.x, b.x), last = Math.min(right(a), right(b));
  if (last <= left) return null;
  const [above, below] = a.y < b.y ? [a, b] : [b, a];
  if (bottom(above) + gap !== below.y) return null;
  const x = Math.floor((left + last - 1) / 2);
  return [[x, bottom(above) - 1], [x, below.y]];
}

function generateLayout(seed, floor, shapes, creation, renderer) {
  const stream = {seed};
  const random = () => nextFraction(stream);
  const min = Number(creation.roomsMin), max = Number(creation.roomsMax);
  const count = min + Math.floor(random() * (max - min + 1));
  const gap = Number(creation.spacesBetweenRooms);
  const bias = pair(creation.roomChoiceBiasArguments?.biasDirection || '{0,0}');
  const rooms = [makeRoom(0, drawShape(shapes, random), 0, 0)], doors = [];
  function connect(a, b, passage) {
    a.links.push(b.id); b.links.push(a.id);
    doors.push({ from: a.id, to: b.id, path: passage });
  }
  while (rooms.length < count) {
    const shape = drawShape(shapes, random);
    let placed = false;
    for (const parent of shuffled(rooms, random)) {
      for (const direction of shuffled(cardinal, random)) {
        const [x, y] = roomPosition(parent, shape, direction, gap, random);
        const room = makeRoom(rooms.length, shape, x, y);
        const fits = rooms.every(other => right(room) + gap <= other.x || right(other) + gap <= x ||
          bottom(room) + gap <= other.y || bottom(other) + gap <= y);
        if (!fits) continue;
        const passage = connector(parent, room, gap);
        if (!passage) continue;
        connect(parent, room, passage);
        for (const other of rooms) {
          if (other === parent) continue;
          const extra = connector(other, room, gap);
          if (extra && random() < Number(creation.doorCycleAttempts || 0)) connect(other, room, extra);
        }
        rooms.push(room); placed = true; break;
      }
      if (placed) break;
    }
    if (!placed) throw new Error('Kein Anschluss für den nächsten Raum in ' + floor.file);
  }
  const coordinateAlongBias = room => (room.x + room.width / 2) * bias[0] + (room.y + room.height / 2) * bias[1];
  const byDirection = [...rooms].sort((a, b) => coordinateAlongBias(a) - coordinateAlongBias(b) || a.id - b.id);
  const used = new Set();
  for (const [index, zone] of floor.zones.entries()) {
    const descending = zone.arguments?.instanceName === 'Down' || zone.type.endsWith('StairsDown');
    const side = descending ? [...byDirection].reverse() : byDirection;
    const room = side.find(r => !used.has(r.id));
    if (!room) throw new Error('Eingangsraum fehlt in ' + floor.file);
    room.zone = index;
    used.add(room.id);
  }
  const candidates = shuffled(rooms.filter(r => !used.has(r.id)), random);
  if (floor.hasWaypoint) {
    // customizeRooms: locates the first room link of the first placed stairs
    // and marks its destination. When no link exists it uses that room itself.
    const firstZone = rooms.find(room => room.zone === 0) || candidates[0];
    const waypoint = rooms[firstZone.links[0]] || firstZone;
    waypoint.waypoint = true;
  }
  const density = Number(floor.monsterPopulator?.arguments?.density ?? 0.2);
  const packs = floor.monsterPopulator ? Math.round(Math.fround(candidates.length * density)) : 0;
  candidates.slice(0, packs).forEach((room, i) => { room.encounter = true; room.packIndex = i; });
  // DefaultTreasurePopulator reads unguardedTreasureChance, default 0.05.
  // The similarly named unguardedTreasureDensity in the 2.02 data is not read.
  const chance = Number(floor.treasurePopulator?.arguments?.unguardedTreasureChance ?? 0.05);
  for (const room of candidates) {
    if (!room.encounter && floor.treasurePopulator && random() <= chance) room.treasure = true;
  }
  // Store full transition data on rooms so a restored layout is usable without
  // retaining an archive reader, DOM nodes or an IndexedDB handle.
  for (const room of rooms) {
    if (room.zone !== null) room.zone = floor.zones[room.zone];
  }
  return { seed: Number(seed) >>> 0, endSeed:stream.seed, file: floor.file, floor: floor.ordinal, rooms, doors,
    tileset: renderer.tileset, fillColor: renderer.fillColor, background: renderer.combatBackground };
}

export function entryRoom(layout, target) {
  if (target) {
    const found = layout.rooms.find(room => room.zone?.arguments.instanceName === target);
    if (found) return found.id;
    throw new Error('Zieleingang fehlt in ' + layout.file + ': ' + target);
  }
  return layout.rooms.find(room => room.zone && room.zone.arguments?.instanceName !== 'Down')?.id ??
    layout.rooms.find(room => room.zone)?.id ?? 0;
}

export function stepRoom(layout, visit, next) {
  const current = layout.rooms[visit.room];
  if (!current?.links.includes(next)) throw new Error('Die Räume sind nicht miteinander verbunden.');
  const firstVisit = !visit.visited.includes(next);
  return { ...visit, room: next, visited: firstVisit ? [...visit.visited, next] : [...visit.visited], firstVisit };
}
