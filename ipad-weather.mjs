import {el} from './ui.mjs';
import {place} from './ipad-ui.mjs';
import {startingWorldClouds,worldCloud,updateCloudLayer} from './scene-random.mjs';

export async function worldCloudLayer(v,map,here){
  const layer=place(map,el('div',null,'ipad-clouds'),0,0,1024,768);
  const state=v.g.sceneRandom,elapsedFrames=state?.cloudFrames || 0;
  const reader={seed:v.g.seed},clouds=[];
  const textures=await Promise.all(Array.from({length:7},(_,i)=>v.assets.artwork('cloud'+(i+1)+'.png','cloudset2')));
  function add(cloud,origin,initialSeconds){
    const art=textures[cloud.type-1],age=cloud.age+initialSeconds/cloud.duration;
    if(!art || age>=1)return;
    const w=art.width*cloud.scale,h=art.height*cloud.scale;
    const x=512+80*(origin.x-here.x)+2*(cloud.x+cloud.vx*age)-w;
    const y=384+80*(origin.y-here.y)-2*(cloud.y+cloud.vy*age)-h;
    const img=el('img',null,'ipad-cloud');img.alt='';img.src=art.url;
    place(layer,img,x,y,w,h);img.style.opacity=cloud.alpha;
    if(cloud.flip)img.style.transform='scaleX(-1)';
    clouds.push({img,remaining:(1-age)*cloud.duration,dx:2*cloud.vx/cloud.duration,dy:-2*cloud.vy/cloud.duration,seconds:0});
  }
  const origin=v.c.world.points.get(state?.cloudOrigin) || here;
  for(const cloud of startingWorldClouds(state?.cloudSeed ?? v.g.seed))add(cloud,origin,elapsedFrames/60);
  for(const birth of state?.cloudBirths || []){
    add(worldCloud({seed:birth.seed}),v.c.world.points.get(birth.poi) || here,(elapsedFrames-birth.frame)/60);
  }
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  v.frame.addEventListener('gamepresented',()=>{
    let previous=performance.now();
    function tick(now){
      if(!map.isConnected)return;
      if(!document.hidden && !document.querySelector('dialog[open]') && now-previous>=16){
        const dt=Math.min(.1,(now-previous)/1000);
        previous=now;
        const birth=updateCloudLayer(reader,'world');
        if(birth!==undefined)add(worldCloud({seed:birth}),here,0);
        for(let i=clouds.length-1;i>=0;i--){
          const c=clouds[i];c.seconds+=dt;
          if(c.seconds>=c.remaining){c.img.remove();clouds.splice(i,1);continue;}
          c.img.style.translate=(c.dx*c.seconds)+'px '+(c.dy*c.seconds)+'px';
        }
      }else if(document.hidden)previous=now;
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  },{once:true});
}
