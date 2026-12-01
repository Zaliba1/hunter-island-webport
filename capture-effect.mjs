import {place,sprite} from './ipad-ui.mjs';
import {el} from './ui.mjs';
import {pair} from './world.mjs';

async function breakCard(v, layer, plate, number, x, y) {
  const layout=await v.c.archive.readPlist('CaptureAnimation.plist');
  const pieces=await Promise.all(Object.entries(layout['captureCard'+number]).map(async ([name,part])=>{
    const art=await v.assets.artwork(name,'CaptureCard'+number+'FragmentFrames');
    const [left,bottom]=pair(part.startPosition);
    const dx=2*left+art.width/2-plate.offsetWidth/2;
    const dy=plate.offsetHeight/2-2*bottom-art.height/2;
    const piece=el('img',null,'ipad-sprite');
    piece.src=art.url;piece.alt='';
    place(layer,piece,x+dx-art.width/2,y+dy-art.height/2,art.width,art.height);
    return {piece,dx,dy};
  }));
  plate.hidden=true;
  await Promise.all(pieces.map(({piece,dx,dy})=>piece.animate([
    {transform:'none',opacity:1},
    {transform:'translate('+dx*3+'px,'+dy*3+'px) rotate('+dx+'deg)',opacity:0}
  ],{duration:720,easing:'ease-in',fill:'forwards'}).finished));
}

export async function throwCaptureCard(v, field, target, card, caught, sound, reduced) {
  const image=target.querySelector('img.ipad-sprite') || target.querySelector('img');
  if (!image) return;
  const surface=field.getBoundingClientRect(), box=image.getBoundingClientRect();
  const x=(box.left+box.width/2-surface.left)*field.offsetWidth/surface.width;
  // The target display area is centered just below the enemy portrait's midpoint.
  const y=(box.top+box.height/2-surface.top)*field.offsetHeight/surface.height+20;
  const layer=place(field,el('div',null,'ipad-capture-effect'),0,0,field.offsetWidth,field.offsetHeight);
  const animations=[];
  function animate(node,frames,options) {
    const animation=node.animate(frames,options);
    animations.push(animation);
    return animation.finished;
  }
  try {
    const plate=await sprite(v,layer,'captureCard'+card+'.png',x,y);
    if (!plate) return;
    const soundFile=caught?'captureSuccess.m4a':'captureFail.m4a';
    if (reduced) {
      sound(soundFile);
      await animate(plate,[{opacity:1},{opacity:1}],{duration:200});
      return;
    }
    // The iPad action starts at (-150,-150) Cocos points below the left edge.
    // Its CCMoveTo and 1080 degree CCRotateBy both run for 0.6 seconds.
    const dx=-300-x,dy=field.offsetHeight+300-y;
    const delay=v.c.combat.catalog.abilities['Utility.Capture'].eventData.enemyTargetEventData.startDelay;
    // The recorded touch-to-flight timing includes the handoff from the battle menu.
    const launch=performance.now()+delay*1000+4*1000/60;
    await new Promise(resolve=>{
      function fly(now){
        const t=Math.min(1,Math.max(0,(now-launch)/600));
        plate.style.transform='translate('+dx*(1-t)+'px,'+dy*(1-t)+'px) rotate('+1080*t+'deg)';
        if(t===1 || !layer.isConnected)resolve();
        else requestAnimationFrame(fly);
      }
      fly(performance.now());
    });
    await animate(plate,[{transform:'none'},{transform:'translateX(-6px)'},{transform:'translateX(6px)'},{transform:'none'}],
      {duration:120,iterations:3});
    await animate(image,[{transform:'none',opacity:1},{transform:'scale(.16)',opacity:0}],{duration:600,fill:'forwards'});
    if (caught) {
      const portrait=el('img',null,'ipad-sprite');
      portrait.src=image.src;portrait.alt='';
      const scale=Math.min(plate.offsetWidth*.85/image.offsetWidth,plate.offsetHeight*.85/image.offsetHeight);
      const w=image.offsetWidth*scale,h=image.offsetHeight*scale;
      place(layer,portrait,x-w/2,y-h/2,w,h);
      sound(soundFile);
      await animate(portrait,[{opacity:0},{opacity:1,offset:.25},{opacity:1}],{duration:720});
    } else {
      sound(soundFile);
      await Promise.all([breakCard(v,layer,plate,card,x,y),
        animate(image,[{transform:'scale(.16)',opacity:0},{transform:'none',opacity:1}],{duration:600,fill:'forwards'})]);
    }
  } finally {
    for (const animation of animations) animation.cancel();
    layer.remove();
  }
}
