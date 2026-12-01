import {nextWord,random} from './random.mjs';

// Logical radii for the measured landscape iPad. The title creates its first
// clouds before content scaling, then updates at the scaled radius.
const layers = {
  title:{initialRadius:512,radius:240,opacityCut:0},
  town: {initialRadius:240,radius:240,opacityCut:64},
  world:{initialRadius:960,radius:960,opacityCut:64},
};
function words(holder,count) {
  for (let i=0;i<count;i++) nextWord(holder);
}
function spawnCloud(holder,layer) {
  // CloudLayer.spawnCloudAtLifePercent: uses nine words for the sprite,
  // geometry, motion and flip. Only layers with opacityCut >= 3 vary alpha.
  words(holder,layer.opacityCut>=3 ? 10 : 9);
}
export function createCloudLayer(holder,name) {
  const layer=layers[name];
  const initial=Math.trunc(15*Math.pow(Math.fround(layer.initialRadius/240),1.3));
  for (let i=0;i<initial;i++) {
    nextWord(holder); // initial age
    spawnCloud(holder,layer);
  }
}
export function updateCloudLayer(holder,name) {
  const layer=layers[name];
  const chance=Math.fround(.008)*Math.pow(Math.fround(layer.radius/240),1.1);
  if (Math.fround(random(holder))<chance) {
    const seed=holder.seed;
    spawnCloud(holder,layer);
    return seed;
  }
}
export function startTitleStream(freshInstall) {
  const holder={seed:0};
  if (freshInstall) words(holder,40); // GlobalSavedData.generateCode, 20 pairs
  createCloudLayer(holder,'title');
  return holder;
}
export function createSlotSeeds(holder) {
  words(holder,20); // SaveableSeeder.initWithDictionary:
  words(holder,2);  // UserSavedData.initForSaveSlotNumber:
}
export function enterMapScene(game,name) {
  if (!game.sceneRandom || game.sceneRandom.layer===name) return;
  game.sceneRandom.layer=name;
  if (name==='town') nextWord(game); // TownNode.initWithTown:
  if(name==='world'){
    game.sceneRandom.cloudSeed=game.seed;
    game.sceneRandom.cloudOrigin=game.place?.poi;
    game.sceneRandom.cloudFrames=0;
    game.sceneRandom.cloudBirths=[];
  }
  if (name) createCloudLayer(game,name);
}
export function advanceMapFrame(game) {
  const layer=game.sceneRandom?.layer;
  if (!layer) return;
  const birth=updateCloudLayer(game,layer);
  if(layer==='world'){
    const frame=(game.sceneRandom.cloudFrames || 0)+1;
    game.sceneRandom={...game.sceneRandom,cloudFrames:frame};
    if(birth!==undefined){
      const recent=(game.sceneRandom.cloudBirths || []).filter(cloud=>frame-cloud.frame<7300);
      game.sceneRandom.cloudBirths=[...recent,{frame,seed:birth,poi:game.place?.poi}];
    }
  }
  if (layer==='town') nextWord(game); // TownNode.update:
}

// Reconstruct the starting sprites from a separate reader of the entry seed.
// The gameplay stream has already consumed these words in createCloudLayer.
export function startingWorldClouds(seed) {
  const reader={seed},radius=layers.world.radius,clouds=[];
  const count=Math.trunc(15*Math.pow(Math.fround(radius/240),1.3));
  for(let i=0;i<count;i++){
    const age=random(reader);
    clouds.push(worldCloud(reader,age));
  }
  return clouds;
}
export function worldCloud(reader,age=0){
  const radius=layers.world.radius,type=1+nextWord(reader)%7,vertical=nextWord(reader)&1;
  const duration=30*radius/240+.4*random(reader)-.2,scale=.8+.4*random(reader);
  const fromLeft=nextWord(reader)&1,edge=random(reader);
  const x=-radius+(fromLeft ? 0 : edge*radius),y=fromLeft ? radius*(edge-1) : radius;
  const vx=2*radius*(1+(vertical ? 0 : .2)*(2*random(reader)-1));
  const vy=-2*radius*(1+(vertical ? .2 : 0)*(2*random(reader)-1));
  const flip=!(nextWord(reader)&1),alpha=(191+nextWord(reader)%32)/255;
  return {type,age,duration,scale,x,y,vx,vy,flip,alpha};
}
// Foundation's dictionary iteration has its own process entropy. Keep it
// out of arc4random, and preserve each live job's order over turns and saves.
export function permuteTable(values,holder) {
  const result=values.slice();
  for (let i=result.length-1;i>0;i--) {
    const j=nextWord(holder)%(i+1);
    [result[i],result[j]]=[result[j],result[i]];
  }
  return result;
}
