import { el,button,picture,select } from './ui.mjs';
import { placeName } from './content.mjs';

export async function showBestiary(v,page){
  const {c,g,assets,t}=v,known=new Set(g.known);
  const all=[...c.combat.monsters.values()];
  const search=el('input');search.type='search';search.placeholder=t('Archedion suchen','Search Arkadions');search.setAttribute('aria-label',search.placeholder);
  const mode=select([['known',t('Gesammelt','Collected')],['all',t('Alle','All')]]);
  mode.setAttribute('aria-label',t('Sammlung filtern','Filter collection'));
  const controls=el('div',null,'buttons'),rows=el('div',null,'book-grid'),bar=el('div',null,'buttons'),detail=el('article',null,'sheet');
  controls.append(search,mode);page.append(el('p',known.size+' / '+all.length+' · '+t('gesammelt','collected')),controls,detail,rows,bar);
  detail.hidden=true;
  let number=0,renderId=0;
  async function show(m){
    const active=++renderId;
    const img=await picture(assets,m.id+'.png','','book-monster');
    if(renderId!==active||!detail.isConnected)return;
    detail.hidden=false;detail.replaceChildren();
    if(img)detail.append(img);
    detail.append(el('h3',m.name),el('p',t('Element','Element')+' · '+(c.strings[m.element+'Key'] || m.element)+' · '+m.stars+' ★'));
    const level=g.story.highestLevels[m.id];
    if(level)detail.append(el('p',t('Höchste erreichte Stufe ','Highest level reached ')+level));
    if(m.evolution)detail.append(el('p',t('Entwickelt sich auf Stufe ','Evolves at level ')+m.evolution.levelReq+' · '+(c.combat.monsters.get(m.evolution.newType)?.name || m.evolution.newType)));
    const skills=m.skills.filter(s=>s.type && /^(usable|passive)/i.test(s.slot));
    if(skills.length){
      detail.append(el('h3',t('Fähigkeiten','Abilities')));
      for(const skill of skills){
        const key=skill.arguments.instanceName || skill.type.split('.').at(-1);
        const desc=c.strings['Ability'+key+'DescriptionKey'] || c.strings['Renderable'+key+'DescriptionKey'];
        detail.append(el('p',skill.name+(desc?' · '+desc:'')));
      }
    }
    detail.scrollIntoView({block:'nearest'});
  }
  function draw(){
    const query=search.value.trim().toLocaleLowerCase(c.language);
    const selected=all.filter(m=>(mode.value==='all'||known.has(m.id)) && m.name.toLocaleLowerCase(c.language).includes(query));
    const last=Math.max(0,Math.ceil(selected.length/24)-1);number=Math.min(number,last);
    rows.replaceChildren();bar.replaceChildren();
    for(const m of selected.slice(number*24,number*24+24))rows.append(button(m.name+(known.has(m.id)?' ✓':''),()=>show(m)));
    if(!selected.length)rows.append(el('p',t('Keine passenden Einträge.','No matching entries.')));
    if(last){
      const prev=button(t('Zurück','Previous'),()=>{number--;draw();}),next=button(t('Weiter','Next'),()=>{number++;draw();});
      prev.disabled=number===0;next.disabled=number===last;bar.append(prev,el('span',(number+1)+' / '+(last+1)),next);
    }
  }
  search.oninput=mode.onchange=()=>{number=0;draw();};draw();
}

export async function showMap(v,page,currentDestination,onDestination){
  const {c,g,assets,t}=v,world=c.world,origin=g.place.poi;
  const points=[...world.points.values()].filter(p=>p.town || p.args.zoneChange?.arguments?.dungeon);
  const labels=new Map(await Promise.all(points.map(async p=>{
    if(p.town)return [p.id,placeName(c,p.id)];
    const d=await world.dungeon(p.args.zoneChange.arguments.dungeon);
    return [p.id,c.strings['Renderable'+d.instanceName+'NameKey'] || d.instanceName];
  })));
  if(!page.isConnected)return;
  const destinations=[...labels].filter(([id])=>world.route(origin,id)).sort((a,b)=>a[1].localeCompare(b[1],c.language));
  const combo=select([['',t('Ziel wählen','Choose destination')],...destinations]);
  combo.setAttribute('aria-label',t('Reiseziel','Destination'));combo.value=currentDestination || '';
  const map=el('div',null,'world-book'),canvas=el('canvas'),img=await assets.artwork(world.image);
  if(!img)throw new Error('Das Kartenbild fehlt in der IPA.');
  canvas.width=img.width;canvas.height=img.height;canvas.setAttribute('aria-label',t('Inselkarte mit Städten und Dungeons','Island map with towns and dungeons'));
  const line=el('p'),controls=el('div',null,'buttons'),use=button(t('Route merken','Follow route'),()=>onDestination(combo.value || null));
  controls.append(combo,use);map.append(canvas);page.append(controls,line,map);
  const pointPos=p=>[(p.x+.5)*canvas.width/world.width,(p.y+.5)*canvas.height/world.height];
  function draw(){
    const ctx=canvas.getContext('2d');ctx.drawImage(img.image,0,0,canvas.width,canvas.height);
    const route=combo.value?world.route(origin,combo.value):null;
    function dot(id,size,color){const [x,y]=pointPos(world.points.get(id));ctx.beginPath();ctx.arc(x,y,size,0,2*Math.PI);ctx.fillStyle=color;ctx.fill();ctx.lineWidth=2;ctx.strokeStyle='#122025';ctx.stroke();}
    for(const p of points)dot(p.id,p.town?6:4,p.town?'#f8e2a8':'#c3d7d2');
    if(route?.length){
      ctx.beginPath();
      const [x,y]=pointPos(world.points.get(route[0]));ctx.moveTo(x,y);
      for(let i=1;i<route.length;i++)for(const [x,y] of world.path(route[i-1],route[i]))ctx.lineTo(...pointPos({x,y}));
      ctx.lineWidth=5;ctx.strokeStyle='#fff099';ctx.stroke();dot(combo.value,9,'#ffd072');
    }
    dot(origin,11,'#32f3da');
    line.textContent=placeName(c,origin)+(route?' → '+labels.get(combo.value)+' · '+(route.length-1)+' '+t('Wegabschnitte','road segments'):'');
  }
  canvas.onclick=e=>{
    const bounds=canvas.getBoundingClientRect(),x=(e.clientX-bounds.left)/bounds.width*canvas.width,y=(e.clientY-bounds.top)/bounds.height*canvas.height;
    const closest=destinations.map(([id])=>{const [px,py]=pointPos(world.points.get(id));return [id,Math.hypot(x-px,y-py)];}).sort((a,b)=>a[1]-b[1])[0];
    if(closest&&closest[1]<40){combo.value=closest[0];draw();}
  };
  combo.onchange=draw;draw();
}
