import {canvasNodes,caption,chatLetters,gameButton,landscape,panel,sprite,spriteButton,textWidth} from './ipad-ui.mjs';
import { el,action,picture,section } from './ui.mjs';
import { lineText,localText } from './content.mjs';
import { itemName } from './inventory.mjs';
import {eggScene,lootScene} from './ipad-egg.mjs';
import { pair } from './world.mjs';

function choiceTitle(v,choice) {
  if (choice.closes) return v.t('Zurück','Back');
  if (choice.labelKey) return localText(v.c,v.g.story,choice.labelKey);
  if (choice.id === 'MaleGender') return v.t('Jäger','Hunter');
  if (choice.id === 'FemaleGender') return v.t('Jägerin','Huntress');
  return choice.id;
}
export async function storyScreen(v,area) {
  const {s,c,g,t,frame}=v;
  if(s.kind!=='party') {
    const bg=g.story.view.background || g.fight?.battle.encounter.background;
    if(bg)await landscape(v,frame,bg,!!g.fight);
    if(g.story.view.showBattingOrder){
      const living=g.team.map(id=>g.roster.find(m=>m.id===id)).filter(m=>m && m.hp!==0);
      for(const [i,m] of living.entries()){
        await sprite(v,frame,m.monsterId+'.png',512+(i-(living.length-1)/2)*204.8,384);
      }
    }
    for(const layer of g.story.view.canvases){
      const options=s.kind==='canvas' && s.canvasId===layer.id ? s.choices : [];
      await canvasNodes(v,frame,layer.file,options,opt=>choiceTitle(v,opt));
    }
  }
  if(s.kind==='chat'){
    const current=s.lines[s.index],line=lineText(c,g.story,current.textKey);
    const d=(await c.archive.readPlist('Dialogs.plist')).Chat;
    const portraits=new Map();
    for(const entry of s.lines.slice(0,s.index+1))if(entry.image)portraits.set(entry.side,entry);
    for(const entry of portraits.values()){
      const img=await sprite(v,frame,entry.image,entry.side===1?825:200,402,undefined,690*entry.scale);
      img?.classList.add('ipad-dialog-layer');
    }
    const height=Math.round(pair(d.fixedSize)[1]*768),y=768-height;
    const body=await panel(v,frame,0,y,1024,height,{key:d.backgroundScale9,title:portraits.size?line.speaker:''});
    body.classList.add('ipad-dialog-layer');
    if(body.previousElementSibling?.classList.contains('ipad-tab'))body.previousElementSibling.classList.add('ipad-dialog-layer');
    const [ix,iy]=pair(d.textIndentPercent);
    const text=caption(body,line.text,ix*1024,iy*height,(1-2*ix)*1024,height*(1-2*iy),'ipad-chat-text line');
    text.style.fontSize=Number(d.fontSize)*1.6+'px';
    await chatLetters(v,text,line.text,'#'+d.textColor.slice(2));
    const arrow=d.finishNodeData;
    await sprite(v,body,arrow.spriteFile,1024*pair(arrow.parentAnchor)[0],height*(1-pair(arrow.parentAnchor)[1]),38,40);
    spriteButton(frame,t('Weiter','Continue'),()=>v.act({kind:'respond'}),0,0,1024,768);
    return;
  }
  if(s.kind==='question'){
    const title=localText(c,g.story,s.titleKey),message=localText(c,g.story,s.messageKey);
    const body=await panel(v,frame,91,216,842,336,{title});
    caption(body,message,85,40,672,165,'ipad-question');
    const yes=c.strings.YesButtonKey || t('Ja','Yes'),no=c.strings.NoButtonKey || t('Nein','No');
    const yw=Math.ceil(textWidth(yes,32))+30,nw=Math.ceil(textWidth(no,32))+30;
    const start=(842-yw-nw-32)/2;
    await gameButton(v,body,yes,()=>v.act({kind:'respond',yes:true}),start,201,yw,66);
    await gameButton(v,body,no,()=>v.act({kind:'respond',yes:false}),start+yw+32,201,nw,66);
    return;
  }
  if(s.kind==='canvas'){
    const missing=s.choices.filter(opt=>![...frame.querySelectorAll('.figure-button')].some(b=>b.title===choiceTitle(v,opt)));
    for(const [i,opt] of missing.entries())await gameButton(v,frame,choiceTitle(v,opt),()=>v.act({kind:'respond',choice:opt.id}),340,570+64*i,344,62);
    if(!s.choices.length)spriteButton(frame,t('Weiter','Continue'),()=>v.act({kind:'respond'}),0,0,1024,768);
    return;
  }
  if (s.kind === 'party') {
    const box=section(t('Deine Archedions','Your Arkadions'));
    for (const id of g.team) {
      const member=g.roster.find(m=>m.id===id);
      const img=await picture(v.assets,member.monsterId + '.png','','thumb');
      const row=el('div',null,'row');if(img)row.append(img);
      row.append(el('strong',c.combat.monsters.get(member.monsterId).name));box.append(row);
    }
    box.append(action(v,t('Weiter','Continue'),{kind:'respond'},true));area.append(box);
  }
}

export async function rewardScreen(v,area) {
  const {s,c,t}=v;
  if(s.kind==='levelItem'){
    const box=section(itemName(c,'DestroyOnPickup.MonsterLevelUp'));
    if(s.eligible.length){
      for(const id of s.eligible){
        const m=v.g.roster.find(member=>member.id===id);
        box.append(action(v,c.combat.monsters.get(m.monsterId).name+' · Lv. '+m.level+' → '+(m.level+1),{kind:'levelUp',id}));
      }
    }else box.append(el('p',c.strings.AllMonstersMaxMessageKey || 'Lv. 99'),action(v,t('Weiter','Continue'),{kind:'continue'}));
    area.append(box);return;
  }
  if(s.kind==='egg')return eggScene(v);
  if(s.kind==='loot' || s.kind==='reward')return lootScene(v);
  const box=section(t('Beute','Treasure'));
  for(const item of s.items || [])box.append(el('p',[(item.amount ?? ''),itemName(c,item.type),
    c.combat.monsters.get(item.detail)?.name].filter(Boolean).join(' ')));
  box.append(action(v,t('Weiter','Continue'),{kind:'continue'},true));area.append(box);
}
