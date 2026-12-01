import { pair } from './world.mjs';
import { mapHero } from './map-hero.mjs';

const active = new WeakMap(), tileCaches = new WeakMap();
const WIDTH = 1024, HEIGHT = 768;

function begin(canvas) {
  active.get(canvas)?.dispose();
  const controller = new AbortController();
  const handle = {
    signal: controller.signal,
    dispose() {
      controller.abort();
      if (active.get(canvas) === handle) active.delete(canvas);
    },
    get current() { return !controller.signal.aborted; },
    listen(name, callback) { canvas.addEventListener(name, callback, { signal: controller.signal }); },
  };
  active.set(canvas, handle);
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  canvas.tabIndex = 0;
  return handle;
}

export function animateMapMove(canvas, id) {
  return active.get(canvas)?.travel?.(id);
}

function position(canvas, event) {
  const bounds = canvas.getBoundingClientRect();
  return [(event.clientX - bounds.left) * canvas.width / bounds.width,
    (event.clientY - bounds.top) * canvas.height / bounds.height];
}

function arrows(handle, choices, origin, select) {
  const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  handle.listen('keydown', event => {
    const axis = direction[event.key];
    if (!axis || event.repeat) return;
    event.preventDefault();
    const ranked = choices.map(choice => {
      const dx = choice.x - origin.x, dy = choice.y - origin.y, distance = Math.hypot(dx, dy);
      return { choice, distance, dot: (axis[0] * dx + axis[1] * dy) / (distance || 1) };
    }).filter(value => value.dot > 0.45).sort((a, b) => b.dot - a.dot || a.distance - b.distance);
    if (ranked.length) select(ranked[0].choice);
  });
}

function ellipse(context, x, y, radius, fill, stroke) {
  context.beginPath();
  context.ellipse(x, y, radius, radius * 0.75, 0, 0, Math.PI * 2);
  if (fill) { context.fillStyle = fill; context.fill(); }
  if (stroke) { context.lineWidth = 2.5; context.strokeStyle = stroke; context.stroke(); }
}

function drawSprite(context, art, x, y, width, foot = 0.5) {
  if (!art) return;
  const height = width * art.height / art.width;
  context.drawImage(art.image, x - width / 2, y - height * foot, width, height);
}

function drawTile(context, map, textures, value, x, y) {
  const gid = value & 0x1fffffff;
  if (!gid) return;
  const index = map.tilesets.findLastIndex(set => set.first <= gid);
  if (index < 0) throw new Error('Unbekannte Kachel in ' + map.file);
  const set = map.tilesets[index], tile = gid - set.first, texture = textures[index];
  const columns = Math.floor((set.width - 2 * set.margin + set.spacing) / (set.tileWidth + set.spacing));
  const sx = set.margin + tile % columns * (set.tileWidth + set.spacing);
  const sy = set.margin + Math.floor(tile / columns) * (set.tileHeight + set.spacing);
  if (!(value >>> 29)) {
    context.drawImage(texture.image, sx, sy, set.tileWidth, set.tileHeight, x, y, map.tileWidth, map.tileHeight);
    return;
  }
  context.save();
  context.translate(x + map.tileWidth / 2, y + map.tileHeight / 2);
  if (value & 0x80000000) context.scale(-1, 1);
  if (value & 0x40000000) context.scale(1, -1);
  if (value & 0x20000000) context.transform(0, 1, 1, 0, 0, 0);
  context.drawImage(texture.image, sx, sy, set.tileWidth, set.tileHeight,
    -map.tileWidth / 2, -map.tileHeight / 2, map.tileWidth, map.tileHeight);
  context.restore();
}

async function tilePicture(map, artwork) {
  if (!tileCaches.has(artwork)) tileCaches.set(artwork, new Map());
  const cache = tileCaches.get(artwork);
  if (cache.has(map.file)) return cache.get(map.file);
  const render = async () => {
    const textures = await Promise.all(map.tilesets.map(set => artwork(set.image)));
    if (textures.some(texture => !texture)) throw new Error('Kartentextur fehlt in ' + map.file);
    const buffer = document.createElement('canvas');
    buffer.width = map.width * map.tileWidth;
    buffer.height = map.height * map.tileHeight;
    const context = buffer.getContext('2d');
    for (const layer of map.layers) if (layer.visible) {
      layer.gids.forEach((gid, index) => {
        if (gid) drawTile(context, map, textures, gid, (index % map.width) * map.tileWidth,
          Math.floor(index / map.width) * map.tileHeight);
      });
    }
    return buffer;
  };
  if (cache.size >= 3) cache.delete(cache.keys().next().value);
  const request = render().catch(error => { cache.delete(map.file); throw error; });
  cache.set(map.file, request);
  return request;
}

export async function renderOverworld(canvas, world, id, { artwork, onMove, onEnter, overlays = [], hero, faceRight } = {}) {
  const handle = begin(canvas), here = world.points.get(id);
  const width=canvas.width=1024,height=canvas.height=768;
  if (!here) throw new Error('Unbekannter Weltkartenort: ' + id);
  const [terrain,arrow]=await Promise.all([world.tileMap('overworld.tmx'),artwork('walkArrow.png','pois')]);
  const textures = await Promise.all(terrain.tilesets.map(set => artwork(set.image)));
  if (!handle.current) return handle.dispose;
  if (textures.some(texture => !texture)) throw new Error('Weltkartengrafik fehlt in der IPA.');
  const context = canvas.getContext('2d');
  const tile = 2 * terrain.tileWidth;
  let left, top;
  const px = x => (x + 0.5) * tile - left, py = y => (y + 0.5) * tile - top;
  const overlayKeys = Array.isArray(overlays) || overlays instanceof Set ? [...overlays] : Object.keys(overlays).filter(key => overlays[key]);
  const pictures = await Promise.all(overlayKeys.map(async name => {
    const map = await world.tileMap(name.endsWith('.tmx') ? name : name + '.tmx');
    return {map, picture:await tilePicture(map, artwork)};
  }));
  if (!handle.current) return handle.dispose;
  const ends = world.neighbors(id).map(value => world.points.get(value));
  const cameraX = x => Math.max(0, Math.min(world.width * tile - width, (x + .5) * tile - width / 2));
  const cameraY = y => Math.max(0, Math.min(world.height * tile - height, (y + .5) * tile - height / 2));
  function project(point, progress) {
    // Let the marker lead the scrolling map and meet the camera at the destination.
    const follow = progress == null ? 1 : progress;
    const x = Math.round(cameraX(here.x + (point.x-here.x)*follow));
    const y = Math.round(cameraY(here.y + (point.y-here.y)*follow));
    if (x !== left || y !== top) {
      left=x; top=y;
      context.clearRect(0,0,width,height);
      const fromX=Math.floor(left/terrain.tileWidth), fromY=Math.floor(top/terrain.tileHeight);
      const untilX=Math.min(terrain.width,Math.ceil((left+width)/terrain.tileWidth));
      const untilY=Math.min(terrain.height,Math.ceil((top+height)/terrain.tileHeight));
      for (const layer of terrain.layers) if (layer.visible) {
        for (let ty=fromY;ty<untilY;ty++) for (let tx=fromX;tx<untilX;tx++) {
          const gid=layer.gids[ty*terrain.width+tx];
          if (gid) drawTile(context,terrain,textures,gid,tx*terrain.tileWidth-left,ty*terrain.tileHeight-top);
        }
      }
      for (const {map,picture} of pictures) context.drawImage(picture,map.offset[0]*tile/2-left,
        map.offset[1]*tile/2-top,map.width*tile/2,map.height*tile/2);
      context.globalAlpha=.6;
      for (const end of ends) drawSprite(context,arrow,px(end.x),py(end.y),66);
      context.globalAlpha=1;
      const clouds=canvas.parentElement?.querySelector('.ipad-clouds');
      if (clouds) clouds.style.transform='translate('+(cameraX(here.x)-left)+'px,'+(cameraY(here.y)-top)+'px)';
    }
    return [px(point.x),py(point.y)];
  }
  await mapHero(canvas,handle,{artwork,hero,faceRight,origin:here,project,width:80,stepMs:250,
    route:target=>ends.some(end=>end.id===target) ? [world.points.get(target)] : []});
  handle.listen('click', event => {
    const [x, y] = position(canvas, event);
    const nearest = ends.reduce((closest, end) => {
      const distance = Math.hypot(px(end.x) - x, py(end.y) - y);
      return distance < closest.distance ? { id: end.id, distance } : closest;
    }, { id: null, distance: 40 });
    if (nearest.id) onMove?.(nearest.id);
    else if (Math.hypot(px(here.x) - x, py(here.y) - y) < 33) onEnter?.();
  });
  arrows(handle, ends, here, end => onMove?.(end.id));
  return handle.dispose;
}

export async function renderTown(canvas, world, id, { flags, artwork, onBuilding, onExit, visible = () => true } = {}) {
  const handle = begin(canvas);
  const town = world.towns[id], map = await world.townMap(id, flags);
  const buildings = town.buildings.map((item, index) => ({ item, index }))
    .filter(({ item, index }) => !item.fake && visible(item, index));
  const decorations = town.buildings.filter(item => item.fake && item.fullscreen);
  const locations = [...buildings, { item: town.exit, index: -1 }];
  const [picture, sprites, overlays] = await Promise.all([
    tilePicture(map, artwork),
    Promise.all(locations.map(({ item }) => artwork(item.iconSpriteFile || item.spriteFile))),
    Promise.all(decorations.map(item => artwork(item.spriteFile))),
  ]);
  if (!handle.current) return handle.dispose;
  const context = canvas.getContext('2d');
  context.drawImage(picture, 0, 0, WIDTH, HEIGHT);
  for (const overlay of overlays) if (overlay) context.drawImage(overlay.image, 0, 0, WIDTH, HEIGHT);
  const targets = locations.map(({ item, index }, i) => {
    const [tileX, tileY] = pair(item.position);
    // TownNode places buildings in Cocos coordinates, measured from bottom left.
    const x = (tileX + 0.5) / map.width * WIDTH;
    const y = HEIGHT - (tileY + 0.5) / map.height * HEIGHT;
    // A few story spots deliberately use empty.png, including the Orlen grave.
    // Keep their original hit areas without revealing the hidden reward.
    if (item.iconSpriteFile !== 'empty.png') drawSprite(context, sprites[i], x, y, 44);
    return { x, y, index };
  });
  handle.listen('click', event => {
    const [x, y] = position(canvas, event);
    const nearest = targets.map(target => ({ ...target, distance: Math.hypot(x - target.x, y - target.y) }))
      .filter(target => target.distance < 32).sort((a, b) => a.distance - b.distance)[0];
    if (nearest?.index === -1) onExit?.();
    else if (nearest) onBuilding?.(nearest.index);
  });
  return handle.dispose;
}

function roomCenter(room) {
  return { x: room.x + room.width / 2, y: room.y + room.height / 2 };
}

const tileKey = (x,y) => x + '/' + y;

// TMXEncoder builds separate Ground and Walls layers. Its floor GIDs repeat
// in a 2-by-2 pattern. The twelve edge mappers select straight edges,
// interior turns and exterior corners from a ten-column dungeon atlas.
export function dungeonTiles(layout, known) {
  const ground = new Map(), walls = new Map();
  function open(x,y) {
    for (let dy=0;dy<2;dy++) for (let dx=0;dx<2;dx++) {
      const tx=2*x+dx, ty=2*y+dy;
      ground.set(tileKey(tx,ty),{x:tx,y:ty,gid:1+dx+10*dy});
    }
  }
  for (const id of known) {
    const room=layout.rooms[id];
    for (let y=room.y;y<room.y+room.height;y++) for (let x=room.x;x<room.x+room.width;x++) open(x,y);
  }
  // Passages are part of the ground before the contour is built. Adjacent
  // rooms and the connecting hallway therefore share one open doorway.
  for (const door of layout.doors) {
    if (!known.has(door.from) || !known.has(door.to)) continue;
    const [[ax,ay],[bx,by]]=door.path;
    for (let y=Math.min(ay,by);y<=Math.max(ay,by);y++)
      for (let x=Math.min(ax,bx);x<=Math.max(ax,bx);x++) open(x,y);
  }
  const has=(x,y)=>ground.has(tileKey(x,y));
  function wall(x,y,gid,priority) {
    const key=tileKey(x,y);
    if (!ground.has(key) && (!walls.has(key) || priority > walls.get(key).priority))
      walls.set(key,{x,y,gid,priority});
  }
  for (const {x,y} of ground.values()) {
    const north=!has(x,y-1),south=!has(x,y+1),west=!has(x-1,y),east=!has(x+1,y);
    if (north) {
      // TopEdgeMapper emits four rows of rock, alternating the two atlas
      // columns across the face. The rock ends where another floor begins.
      const leftEnd=!has(x-1,y) || ((x&1) && !has(x-2,y));
      const rightEnd=!has(x+1,y) || (!(x&1) && !has(x+2,y));
      const column=(leftEnd ? 21 : rightEnd ? 3 : 7)+(x&1);
      for (let row=0;row<4;row++) {
        if (has(x,y-1-row)) break;
        wall(x,y-1-row,column+(3-row)*10,1);
      }
      wall(x,y-5,36,2);
    }
    if (south) wall(x,y+1,35,3);
    if (west) wall(x-1,y,26,3);
    if (east) wall(x+1,y,25,3);
    for (const [dx,dy,xOpen,yOpen,outer,inner] of [
      [-1,-1,west,north,56,5],[1,-1,east,north,55,6],
      [-1,1,west,south,46,15],[1,1,east,south,45,16],
    ]) {
      if (xOpen && yOpen) wall(x+dx,y+dy,outer,4);
      if (!xOpen && !yOpen && !has(x+dx,y+dy)) wall(x+dx,y+dy,inner,5);
    }
  }
  return {ground:[...ground.values()],walls:[...walls.values()]};
}

function drawDungeonTile(context,texture,tile,px,py,unit) {
  const size=unit/2, x=px(tile.x/2),y=py(tile.y/2);
  if (x+size<0 || y+size<0 || x>=WIDTH || y>=HEIGHT) return;
  const scale=texture.width/222, index=tile.gid-1;
  context.drawImage(texture.image,(2+22*(index%10))*scale,(2+22*Math.floor(index/10))*scale,
    20*scale,20*scale,x,y,size+0.25,size+0.25);
}

export async function renderDungeon(canvas, layout, roomId, { artwork, onMove, onZone, onTreasure,onWaypoint,
  explored = [roomId], taken = [], hero, faceRight } = {}) {
  const handle = begin(canvas), current = layout.rooms[roomId];
  if (!current) throw new Error('Raum fehlt in ' + layout.file);
  const visited = new Set(explored), looted = new Set(taken);
  const known = new Set([...visited, roomId]);
  for (const id of visited) for (const next of layout.rooms[id]?.links || []) known.add(next);
  for (const id of current.links) known.add(id);
  const rooms = [...known].map(id => layout.rooms[id]).filter(Boolean);
  const neighbors = current.links.map(id => layout.rooms[id]);
  const spriteNames = [...new Set(rooms.filter(r => visited.has(r.id) && r.zone?.sprite).map(r => r.zone.sprite))];
  const [texture, chest, waypoint, spriteList] = await Promise.all([artwork(layout.tileset),artwork('chest.png'),
    rooms.some(room => room.waypoint) ? artwork('waypoint.png') : null, Promise.all(spriteNames.map(name => artwork(name)))]);
  if (!handle.current) return handle.dispose;
  if (!texture) throw new Error('Dungeontextur fehlt in ' + layout.file);
  const sprites = new Map(spriteNames.map((name, i) => [name, spriteList[i]]));
  const context = canvas.getContext('2d'), anchor = roomCenter(current);
  // Always include immediately adjoining rooms as touch targets after a move.
  const spanX = Math.max(11, ...[current, ...neighbors].map(r => Math.max(Math.abs(r.x - anchor.x), Math.abs(r.x + r.width - anchor.x))));
  const spanY = Math.max(7, ...[current, ...neighbors].map(r => Math.max(Math.abs(r.y - anchor.y), Math.abs(r.y + r.height - anchor.y))));
  const unit = Math.min(38, (WIDTH / 2 - 18) / spanX, (HEIGHT / 2 - 18) / spanY);
  const px = x => (x - anchor.x) * unit + WIDTH / 2, py = y => (y - anchor.y) * unit + HEIGHT / 2;
  context.fillStyle = /^0x[0-9a-f]{6}$/i.test(layout.fillColor) ? '#' + layout.fillColor.slice(2) : '#1a2123';
  context.fillRect(0, 0, WIDTH, HEIGHT);
  const tiles=dungeonTiles(layout,known);
  for (const tile of tiles.ground) drawDungeonTile(context,texture,tile,px,py,unit);
  for (const tile of tiles.walls) drawDungeonTile(context,texture,tile,px,py,unit);
  for (const room of rooms) {
    if (!visited.has(room.id)) {
      context.fillStyle = '#111c21a8';
      context.fillRect(px(room.x),py(room.y),room.width*unit,room.height*unit);
    }
    const center = roomCenter(room), x = px(center.x), y = py(center.y);
    if (visited.has(room.id)) {
      if (room.waypoint) drawSprite(context, waypoint, x, y, unit * 1.65);
      if (room.zone?.sprite) drawSprite(context, sprites.get(room.zone.sprite), x, y + unit * 0.6, unit * 1.3);
      if (room.treasure && !looted.has(room.id)) drawSprite(context, chest, x - unit * 0.7, y, unit * 1.25);
    }
    if (current.links.includes(room.id)) ellipse(context, x, y, 9, '#1a261f', '#ecd8a1');
  }
  function route(id) {
    const door=layout.doors.find(d=>(d.from===roomId&&d.to===id)||(d.to===roomId&&d.from===id));
    if (!door) return [];
    const passage=door.path.map(([x,y])=>({x:x+.5,y:y+.5}));
    if (Math.hypot(passage[0].x-anchor.x,passage[0].y-anchor.y) >
        Math.hypot(passage.at(-1).x-anchor.x,passage.at(-1).y-anchor.y)) passage.reverse();
    const [near,far]=passage, end=roomCenter(layout.rooms[id]), horizontal=near.y===far.y;
    const approach=horizontal?{x:anchor.x,y:near.y}:{x:near.x,y:anchor.y};
    const arrival=horizontal?{x:end.x,y:far.y}:{x:far.x,y:end.y};
    return [approach,near,far,arrival,end];
  }
  await mapHero(canvas,handle,{artwork,hero,faceRight,origin:anchor,project:p=>[px(p.x),py(p.y)],route,
    width:unit*2,foot:.9,stepMs:150});
  handle.listen('click', event => {
    const [x, y] = position(canvas, event);
    const room = [current, ...neighbors].find(r => x >= px(r.x) && x < px(r.x + r.width) && y >= py(r.y) && y < py(r.y + r.height));
    if (!room) return;
    if (room.id !== roomId) onMove?.(room.id);
    else if (room.zone) onZone?.(room.zone);
    else if (room.waypoint) onWaypoint?.();
    else if (room.treasure && !looted.has(room.id)) onTreasure?.();
  });
  arrows(handle, neighbors.map(room => ({ ...roomCenter(room), room })), anchor, choice => onMove?.(choice.room.id));
  return handle.dispose;
}
