// All URLs are backed by the selected IPA. Sprite frames preserve the original trim and rotation.
const numbers = value => String(value).match(/-?\d+(?:\.\d+)?/g)?.map(Number) || [];
const hdName = name => name.replace(/(?<!-hd)(\.[^./]+)$/, '-hd$1');
const mime = {png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', mp3:'audio/mpeg', m4a:'audio/mp4'};

export function createAssets(archive) {
  const files = new Map(archive.paths.map(path => [path.toLowerCase(), path]));
  const blobs = new Map(), frames = new Map(), images = new Map(), owned = new Set();
  let closed = false;
  function file(name) {
    if (!name) return null;
    return files.get(hdName(name).toLowerCase()) ?? files.get(name.toLowerCase()) ?? null;
  }
  function own(blob) {
    if (closed) throw new Error('Das Spielarchiv wurde geschlossen.');
    const url = URL.createObjectURL(blob);
    owned.add(url);
    return url;
  }
  function url(name) {
    const path = file(name);
    if (!path) return Promise.resolve(null);
    if (!blobs.has(path)) {
      blobs.set(path, archive.readBytes(path).then(bytes => own(new Blob([bytes], {type:mime[path.split('.').pop().toLowerCase()]}))));
    }
    return blobs.get(path);
  }
  function image(src) {
    if (!images.has(src)) {
      images.set(src, new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Eine Grafik aus der IPA konnte nicht angezeigt werden.'));
        img.src = src;
      }));
    }
    return images.get(src);
  }
  async function sequence(descriptor) {
    async function loadSheet(name){
      const meta=file(name+'.plist');
      if(!meta)return null;
      const atlas=await archive.readPlist(meta);
      const src=await url(atlas.metadata.textureFileName || meta.replace(/\.plist$/,'.png'));
      return src ? {atlas,image:await image(src)} : null;
    }
    const sheets=await Promise.all(descriptor.spritesheets.map(loadSheet));
    // The original uses a shared frame cache. Slow names the Sleep sheet, but
    // its exact SpeedDown frame keys live in a different sheet in the same IPA.
    const frameSheet=descriptor.spriteframeFormat.split('%')[0];
    let triedFallback=descriptor.spritesheets.includes(frameSheet);
    const frames=[];
    for(let i=0;i<descriptor.numFrames;i++){
      const name=descriptor.spriteframeFormat.replace(/%0?(\d*)d/,(_,width)=>String(Number(descriptor.startFrame || 0)+i).padStart(Number(width), '0'));
      let sheet=sheets.find(row=>row && Object.hasOwn(row.atlas.frames,name));
      if(!sheet && !triedFallback){
        triedFallback=true;
        const candidate=await loadSheet(frameSheet);
        if(candidate && Object.hasOwn(candidate.atlas.frames,name)){sheet=candidate;sheets.push(candidate);}
      }
      if(!sheet)continue;
      const frame=sheet.atlas.frames[name];
      frames.push({image:sheet.image,rect:numbers(frame.frame),trim:numbers(frame.sourceColorRect),size:numbers(frame.sourceSize),rotated:frame.rotated});
    }
    return frames;
  }
  async function extract(name, sheet) {
    const direct = await url(name);
    if (direct) {
      const img = await image(direct);
      return {url:direct, width:img.naturalWidth, height:img.naturalHeight, image:img, hd:/-hd\./i.test(file(name))};
    }
    for (const candidate of new Set([sheet, 'General', 'InventoryItemFrames', 'pois'].filter(Boolean))) {
      const metadata = file(candidate.replace(/(?:-hd)?(?:\.plist)?$/i, '') + '.plist');
      if (!metadata) continue;
      const atlas = await archive.readPlist(metadata);
      const frame = Object.hasOwn(atlas.frames || {}, name) && atlas.frames[name];
      if (!frame) continue;
      const src = await url(atlas.metadata.textureFileName || metadata.replace(/\.plist$/, '.png'));
      const texture = await image(src);
      const [x,y,w,h] = numbers(frame.frame);
      const [width,height] = numbers(frame.sourceSize);
      const [left,top] = numbers(frame.sourceColorRect);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (frame.rotated) {
        context.translate(left, top + h);
        context.rotate(-Math.PI / 2);
        context.drawImage(texture, x, y, h, w, 0, 0, h, w);
      } else {
        context.drawImage(texture, x, y, w, h, left, top, w, h);
      }
      const blob = await new Promise(resolve => canvas.toBlob(resolve));
      if (!blob) throw new Error('Das Sprite konnte nicht gezeichnet werden: ' + name);
      return {url:own(blob), width, height, image:canvas, hd:/-hd\./i.test(metadata)};
    }
    return null;
  }
  function artwork(name, sheet) {
    if (!name) return Promise.resolve(null);
    const key = (sheet || '') + '/' + name;
    if (!frames.has(key)) frames.set(key, extract(name,sheet));
    return frames.get(key);
  }
  return {url, artwork, sequence, close() {
    closed = true;
    for (const resource of owned) URL.revokeObjectURL(resource);
    owned.clear(); blobs.clear(); frames.clear(); images.clear();
  }};
}
