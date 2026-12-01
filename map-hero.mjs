// WorldNode uses the IPA's start, end and filename format with 50 ms walking
// frames and 100 ms idle frames. Rightward steps mirror the left-facing atlas.
export async function mapHero(canvas, handle, {artwork, hero, origin, project, route, width, foot = .5, stepMs, faceRight}) {
  const marker = document.createElement('img');
  marker.className = 'map-hero';
  marker.alt = '';
  marker.draggable = false;
  marker.style.width = (100 * width / canvas.width) + '%';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const cycles = new Map();
  function cycle(direction) {
    if (!cycles.has(direction)) {
      const data = direction === 'idle' ? hero.heroIdleFrameData : hero.heroWalkFrameData;
      const names = Array.from({length: data.end - data.start + 1}, (_, i) =>
        'char' + direction + '_' + data.format.replace('%04d', String(data.start + i).padStart(4, '0')));
      cycles.set(direction, Promise.all(names.map(name => artwork(name, 'HeroWalkFrames'))));
    }
    return cycles.get(direction);
  }
  const idle = await cycle('idle');
  if (!handle.current) return;
  canvas.after(marker);
  let frameId = 0, lastArt, flipped = !!faceRight, finish;
  function draw(point, art, mirror, progress) {
    const [x,y] = project(point, progress);
    marker.style.left = (100 * x / canvas.width) + '%';
    marker.style.top = (100 * y / canvas.height) + '%';
    marker.style.transform = 'translate(-50%, -' + (100 * foot) + '%) scaleX(' + (mirror ? -1 : 1) + ')';
    if (art && art !== lastArt) { marker.src = art.url; lastArt = art; }
  }
  let resting = origin, idleStart = performance.now(), moving = false;
  function idleTick(now) {
    if (!handle.current || moving) return;
    const index = Math.floor(Math.max(0, now - idleStart) / 100) % idle.length;
    const art=idle[reduced.matches ? 0 : index];
    if (art !== lastArt) draw(resting, art, flipped);
    if (!reduced.matches) frameId = requestAnimationFrame(idleTick);
  }
  function restartIdle() {
    cancelAnimationFrame(frameId);
    idleStart = performance.now();
    idleTick(idleStart);
  }
  reduced.addEventListener('change', () => { if (!moving) restartIdle(); }, {signal:handle.signal});
  handle.signal.addEventListener('abort', () => {
    cancelAnimationFrame(frameId);
    marker.remove();
    finish?.();
  }, {once:true});
  restartIdle();

  handle.travel = async id => {
    const points = route(id);
    if (!points?.length || moving) return;
    const legs = [];
    for (const [i, to] of points.entries()) {
      const from = i ? points[i-1] : origin;
      const dx = to.x - from.x, dy = to.y - from.y, length = Math.hypot(dx, dy);
      if (!length) continue;
      const horizontal = Math.abs(dx) > Math.abs(dy);
      legs.push({from, dx, dy, direction:horizontal ? 'left' : dy < 0 ? 'up' : 'down', flip:horizontal && dx > 0});
    }
    if (!legs.length) return;
    moving = true;
    cancelAnimationFrame(frameId);
    const frames = await Promise.all(legs.map(leg => cycle(leg.direction)));
    if (!handle.current) return;
    const start = performance.now(), ms = stepMs * legs.length;
    try {
      await new Promise(resolve => {
        finish = resolve;
        function walk(now) {
          const elapsed=Math.max(0,now-start);
          const progress = reduced.matches ? Number(elapsed>=150) : Math.min(1,elapsed/ms);
          const phase = progress * legs.length, i = Math.min(legs.length-1,Math.floor(phase));
          const leg = legs[i], t = phase-i;
          flipped = leg.flip;
          const art = frames[i][Math.floor(elapsed/50) % frames[i].length];
          draw({x:leg.from.x + leg.dx*t, y:leg.from.y + leg.dy*t}, art, flipped, progress);
          if (progress === 1) resolve();
          else frameId = requestAnimationFrame(walk);
        }
        walk(start);
      });
    } finally {
      finish = null;
      moving = false;
      resting = points.at(-1);
      if (handle.current) restartIdle();
    }
    return flipped;
  };
}
