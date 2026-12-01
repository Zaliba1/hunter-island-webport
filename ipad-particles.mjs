import {random} from './random.mjs';

// Canvas particles use a separate visual stream. Drawing a frame must never
// advance the battle, encounter or egg random generator.
export async function sceneParticles(v,group,node,x,y) {
  const paths=v.c.archive.paths,base=node.file?.replace(/\.plist$/i,'');
  const file=[base+'-ipadparticles.plist',base+'-hd.plist',node.file].find(f=>paths.includes(f));
  if(!file)return;
  const p=await v.c.archive.readPlist(file),art=await v.assets.artwork(p.textureFileName);
  if(!art || !(p.particleLifespan>0))return;
  const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=768;
  canvas.style.cssText='position:absolute;inset:0;pointer-events:none';group.append(canvas);
  const ctx=canvas.getContext('2d'),stream={seed:v.g.seed},colors=[];
  const gloss=key=>Number(p[key] || 0);
  for(let i=0;i<16;i++){
    const color=document.createElement('canvas');color.width=art.width;color.height=art.height;
    const c=color.getContext('2d');c.drawImage(art.image,0,0);c.globalCompositeOperation='source-atop';
    const rgb=['Red','Green','Blue'].map(ch=>Math.round(255*(gloss('startColor'+ch)*(1-i/15)+gloss('finishColor'+ch)*i/15)));
    c.fillStyle='rgb('+rgb.join(',')+')';c.fillRect(0,0,color.width,color.height);colors.push(color);
  }
  const vary=(a,b)=>a+(2*random(stream)-1)*b;
  const dots=Array.from({length:Math.min(256,Math.ceil(p.maxParticles))},()=>{
    const life=Math.max(.04,vary(p.particleLifespan,gloss('particleLifespanVariance')));
    const angle=vary(p.angle,gloss('angleVariance'))*Math.PI/180,speed=vary(p.speed,gloss('speedVariance'));
    return {life,start:random(stream)*life,x:vary(0,gloss('sourcePositionVariancex')),y:vary(0,gloss('sourcePositionVariancey')),
      vx:Math.cos(angle)*speed,vy:Math.sin(angle)*speed,startSize:vary(p.startParticleSize,gloss('startParticleSizeVariance')),
      endSize:p.finishParticleSize<0?p.startParticleSize:vary(p.finishParticleSize,gloss('finishParticleSizeVariance'))};
  });
  function draw(time){
    ctx.clearRect(0,0,1024,768);ctx.globalCompositeOperation=p.blendFuncDestination===1?'lighter':'source-over';
    for(const d of dots){
      const age=(time+d.start)%d.life,fraction=age/d.life;
      const size=Math.max(1,d.startSize+(d.endSize-d.startSize)*fraction);
      ctx.globalAlpha=Math.min(1,Math.max(0,gloss('startColorAlpha')*(1-fraction)+gloss('finishColorAlpha')*fraction));
      ctx.drawImage(colors[Math.round(15*fraction)],x+d.x+d.vx*age+gloss('gravityx')*age*age/2-size/2,
        y-d.y-d.vy*age-gloss('gravityy')*age*age/2-size/2,size,size);
    }
  }
  draw(0);
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)v.frame.addEventListener('gamepresented',()=>{
    const start=performance.now();
    function tick(now){
      if(!canvas.isConnected)return;
      const elapsed=(now-start)/1000;
      if(p.duration>=0 && elapsed>p.duration+p.particleLifespan){canvas.remove();return;}
      draw(elapsed);requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  },{once:true});
}
