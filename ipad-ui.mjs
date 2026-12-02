import {button,el} from './ui.mjs';
import {pair} from './world.mjs';
import {sceneParticles} from './ipad-particles.mjs';

// The recorded iPad framebuffer uses landscape pixels and a top-left origin.
export function place(parent,node,x,y,width,height) {
  Object.assign(node.style,{position:'absolute',left:x+'px',top:y+'px',width:width+'px',height:height+'px'});
  parent.append(node);
  return node;
}

export function gameFrame(area) {
  const shell=el('div',null,'ipad-viewport'),frame=el('div',null,'ipad-frame');
  const display=el('div',null,'ipad-display');
  shell.append(frame);display.append(shell);area.prepend(display);area.classList.add('ipad-layout');
  function resize(){
    const bounds=shell.getBoundingClientRect(),outer=display.getBoundingClientRect();
    frame.style.transform='scale('+bounds.width/1024+')';
    const padding=getComputedStyle(display);
    // The corner shortcut fits only in a black bar. Game touch targets keep their full area.
    const right=outer.right-parseFloat(padding.paddingRight)-bounds.right;
    const top=bounds.top-outer.top-parseFloat(padding.paddingTop);
    display.classList.toggle('has-exit-space',right>=52 || top>=52);
  }
  resize();
  const observer=new ResizeObserver(resize);observer.observe(shell);observer.observe(display);
  return {frame,resize,dispose:()=>observer.disconnect()};
}

const backgrounds=new WeakMap();
const expand5=Uint8Array.from({length:32},(_,value)=>Math.round(value*255/31));
const expand6=Uint8Array.from({length:64},(_,value)=>Math.round(value*255/63));
// Full-screen paintings in the iPad captures sample the center of the
// 1136-wide texture. Combat backgrounds go through the RGB565 texture path.
export async function landscape(v,parent,file,combat=false) {
  const art=await v.assets.artwork(file);
  if(!art)return;
  let cache=backgrounds.get(v.assets);
  if(!cache){cache=new Map();backgrounds.set(v.assets,cache);}
  const key=file+'|'+combat;
  if(!cache.has(key)){
    const raw=el('canvas');raw.width=art.width;raw.height=art.height;
    const input=raw.getContext('2d',{willReadFrequently:true});input.drawImage(art.image,0,0);
    const pixels=input.getImageData(0,0,art.width,art.height).data;
    if(combat)for(let i=0;i<pixels.length;i+=4){
      pixels[i]=expand5[pixels[i]>>3];
      pixels[i+1]=expand6[pixels[i+1]>>2];
      pixels[i+2]=expand5[pixels[i+2]>>3];
    }
    const buffer=el('canvas');buffer.width=1024;buffer.height=768;
    const ctx=buffer.getContext('2d'),out=ctx.createImageData(1024,768);
    const step=(599/600)*Math.min(art.width/1024,art.height/768);
    for(let y=0;y<768;y++){
      const sy=Math.max(0,Math.min(art.height-1,art.height/2+(y-384)*step+1));
      const top=Math.floor(sy)*art.width*4,bottom=Math.ceil(sy)*art.width*4,fy=sy%1;
      for(let x=0;x<1024;x++){
        const sx=Math.max(0,Math.min(art.width-1,art.width/2+(x-512)*step));
        const left=Math.floor(sx)*4,right=Math.ceil(sx)*4,fx=sx%1,d=(y*1024+x)*4;
        for(let ch=0;ch<3;ch++){
          const a=pixels[top+left+ch]*(1-fx)+pixels[top+right+ch]*fx;
          const b=pixels[bottom+left+ch]*(1-fx)+pixels[bottom+right+ch]*fx;
          out.data[d+ch]=a*(1-fy)+b*fy;
        }
        out.data[d+3]=255;
      }
    }
    ctx.putImageData(out,0,0);
    if(cache.size>=4)cache.delete(cache.keys().next().value);
    cache.set(key,buffer);
  }
  const surface=el('canvas',null,'ipad-sprite');surface.width=1024;surface.height=768;
  surface.getContext('2d').drawImage(cache.get(key),0,0);
  place(parent,surface,0,0,1024,768);
}

export async function sprite(v,parent,name,x,y,width,height,sheet) {
  const art=await v.assets.artwork(name,sheet);
  if(!art)return null;
  const img=el('img',null,'ipad-sprite');
  img.src=art.url;img.alt='';img.draggable=false;
  width??=height ? height*art.width/art.height : art.width;
  height??=width*art.height/art.width;
  return place(parent,img,x-width/2,y-height/2,width,height);
}

export function caption(parent,text,x,y,w,h,cls='') {
  return place(parent,el('div',text,'ipad-caption '+cls),x,y,w,h);
}

const fontPages=new WeakMap();
async function bitmapFont(v){
  if(!fontPages.has(v.assets))fontPages.set(v.assets,(async()=>{
    const [bytes,page]=await Promise.all([v.c.archive.readBytes('arial_18_bold-hd.fnt'),v.assets.artwork('arial_18_bold_0.png')]);
    if(!page)return null;
    const glyphs=new Map(),kern=new Map();let lineHeight=36;
    for(const line of new TextDecoder().decode(bytes).split(/\r?\n/)){
      const row=Object.fromEntries([...line.matchAll(/(\w+)=(-?\d+)/g)].map(([,k,n])=>[k,Number(n)]));
      if(line.startsWith('char '))glyphs.set(row.id,row);
      if(line.startsWith('kerning '))kern.set(row.first+','+row.second,row.amount);
      if(line.startsWith('common '))lineHeight=row.lineHeight;
    }
    return {glyphs,kern,lineHeight,page};
  })());
  return fontPages.get(v.assets);
}

export async function chatLetters(v,label,text,color){
  const font=await bitmapFont(v);
  if(!font || [...text].some(ch=>!(/\s/.test(ch)||font.glyphs.has(ch.codePointAt(0)))))return;
  const canvas=el('canvas',null,'ipad-letters');
  canvas.width=Math.ceil(parseFloat(label.style.width));canvas.height=Math.ceil(parseFloat(label.style.height));
  const ctx=canvas.getContext('2d');
  function run(string,y,paint=false){
    let x=0,last=0;
    for(const ch of string){
      const id=ch.codePointAt(0),g=font.glyphs.get(id);if(!g)continue;
      x+=font.kern.get(last+','+id) || 0;
      if(paint)ctx.drawImage(font.page.image,g.x,g.y,g.width,g.height,x+g.xoffset,y+g.yoffset,g.width,g.height);
      x+=g.xadvance;last=id;
    }
    return x;
  }
  let y=0;
  for(const para of text.split('\n')){
    let line='';
    for(const word of para.split(/\s+/)){
      const next=line?line+' '+word:word;
      if(line && run(next,y)>canvas.width){run(line,y,true);line=word;y+=font.lineHeight;}
      else line=next;
    }
    run(line,y,true);y+=font.lineHeight;
  }
  if(y>canvas.height)return;
  ctx.globalCompositeOperation='source-in';ctx.fillStyle=color;ctx.fillRect(0,0,canvas.width,canvas.height);
  canvas.setAttribute('aria-hidden','true');label.style.color='transparent';label.append(canvas);
}

// Scale9Sprites.plist specifies cap insets in points. The atlas exposes
// the dimensions in texture pixels, including transparent button shadows.
export async function skin(v,node,key,{mirror=false,layers=1}={}) {
  const def=(await v.c.archive.readPlist('Scale9Sprites.plist'))[key];
  if(!def)return;
  const art=await v.assets.artwork(def.image);
  if(!art)return;
  const canvas=el('canvas',null,'ipad-skin');
  const w=Math.round(parseFloat(node.style.width)),h=Math.round(parseFloat(node.style.height));
  canvas.width=w;canvas.height=h;
  const [x,y,cw,ch]=def.contentRect.match(/-?[\d.]+/g).map(Number);
  const ratio=art.hd ? 2 : 1;
  function slices(a,b,end,output) {
    const near=a*ratio,far=end-(a+b)*ratio,scale=Math.min(1,output/(near+far));
    return [[0,near,end-far,end],[0,Math.round(near*scale),output-Math.round(far*scale),output]];
  }
  const [sx,dx]=slices(x,cw,art.width,w),[sy,dy]=slices(y,ch,art.height,h);
  const ctx=canvas.getContext('2d');
  if(mirror){ctx.translate(w,0);ctx.scale(-1,1);}
  for(let layer=0;layer<layers;layer++){
    for(let j=0;j<3;j++)for(let i=0;i<3;i++){
      const dw=dx[i+1]-dx[i],dh=dy[j+1]-dy[j];
      if(dw>0 && dh>0)ctx.drawImage(art.image,sx[i],sy[j],sx[i+1]-sx[i],sy[j+1]-sy[j],dx[i],dy[j],dw,dh);
    }
  }
  node.prepend(canvas);
}

export async function panel(v,parent,x,y,w,h,{title,key='FloatingPopupYellow',titleWidth}={}) {
  if(title){
    const width=titleWidth ?? Math.max(130,Math.min(w,Math.ceil(textWidth(title,28)+76)));
    const tab=place(parent,el('div',null,'ipad-tab'),x,y-58,width,80);
    await skin(v,tab,'SideFixedPopupBrown',{mirror:true,layers:2});
    caption(tab,title,6,6,width-12,63);
  }
  const body=place(parent,el('section',null,'ipad-panel'),x,y,w,h);
  await skin(v,body,key,{layers:2});
  return body;
}

const measure=document.createElement('canvas').getContext('2d');
export function textWidth(text,size) {
  measure.font='bold '+size+'px Arial, sans-serif';
  return measure.measureText(text).width;
}

export async function gameButton(v,parent,label,fn,x,y,w,h,{blue=false,accessible}={}) {
  const btn=place(parent,button('',fn,'ipad-button'),x,y,w,h);
  if(accessible)btn.setAttribute('aria-label',accessible);
  await skin(v,btn,blue?'BlueButton':'OrangeButton');
  btn.append(el('span',label,'ipad-button-label'));
  return btn;
}

export function spriteButton(parent,label,fn,x,y,w,h) {
  const btn=place(parent,button('',fn,'ipad-image-button'),x,y,w,h);
  btn.setAttribute('aria-label',label);
  return btn;
}

export function shade(parent,alpha=200/255) {
  const cover=place(parent,el('div'),0,0,1024,768);
  cover.style.backgroundColor='rgba(0,0,0,'+alpha+')';
  return cover;
}

export async function canvasNodes(v,stage,file,choices=[],choiceName=opt=>opt.id) {
  const def=await v.c.archive.readPlist(file),ctx=def.context || {};
  const group=place(stage,el('div',null,'ipad-canvas'),0,0,1024,768);
  for(const [id,node] of Object.entries(def.children || {}).sort((a,b)=>(a[1].zOrder||0)-(b[1].zOrder||0))){
    const [px,py]=pair(node.position || '{0.5,0.5}'),x=px*1024,y=(1-py)*768;
    if(node.class==='CCParticleSystemQuad'){await sceneParticles(v,group,node,x,y);continue;}
    if(node.class==='CCLabelTTF'){
      const text=v.c.strings[node.localizationKey] || node.string;
      if(text){
        const label=caption(group,text,x-330,y-55,660,110,'ipad-canvas-label');
        label.style.fontSize=2*Number(node.fontSize || ctx.defaultFontSize || 18)+'px';
      }
      continue;
    }
    if(node.class!=='CCSprite')continue;
    const choice=choices.find(o=>o.id===id);
    let name=choice?.image || node.spriteFile || node.spriteFrame;
    if(!name && node.plistFilenameLookup){
      const lookup=node.plistFilenameLookup;
      name=String(lookup.keypath).split('.').reduce((value,k)=>value?.[k],await v.c.archive.readPlist(lookup.filename));
    }
    const sheet=node.spriteSheet || ctx.defaultSpriteSheet;
    if(node.fitToScreen && /\.jpe?g$/i.test(name)){await landscape(v,group,name);continue;}
    const art=await v.assets.artwork(name,sheet);
    if(!art)continue;
    const scale=node.fitToScreen ? Math.max(1024/art.width,768/art.height) :
      node.scaleToHeight ? 768*Number(node.scaleToHeight)/art.height : Number(node.scale || 1);
    const w=art.width*scale,h=art.height*scale;
    const [ax,ay]=pair(node.anchorPoint || '{0.5,0.5}');
    const left=x-ax*w,top=y-(1-ay)*h;
    let host=group;
    if(choice){
      host=spriteButton(group,choiceName(choice),()=>v.act({kind:'respond',choice:choice.id}),left,top,w,h);
      host.classList.add('figure-button');host.title=choiceName(choice);
    }
    const image=await sprite(v,host,name,(choice?0:left)+w/2,(choice?0:top)+h/2,w,h,sheet);
    if(node.flash)image?.classList.add('ipad-flashing');
    const key=node.children?.text?.localizationKey;
    if(key)caption(host,v.c.strings[key] || key,choice?0:left,(choice?0:top)+h*.65,w,h*.3,'ipad-canvas-label');
  }
}
