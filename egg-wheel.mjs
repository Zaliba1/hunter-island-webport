// SlotMachineNode.setupWheel, stopWheel: and update: in Hunter Island 2.02.
const f=Math.fround;
export const wheelSpeed=7;
export const minimumSpinTime=.5;

export function brakeWheel(elapsed,word,position=elapsed*wheelSpeed) {
  if (!Number.isFinite(elapsed) || elapsed<=minimumSpinTime) throw new Error('Das Rad läuft noch an.');
  if (!Number.isFinite(position) || position<0) throw new Error('Ungültige Walzenposition.');
  const fraction=f((word>>>0)/4294967296);
  const drag=f(.44999997317790985+f(f(fraction*f(.29999998211860657))*20));
  return {word,origin:position,position,speed:wheelSpeed,drag};
}

export function advanceWheel(wheel,seconds) {
  if (wheel.speed<f(.2)) return true;
  if (!Number.isFinite(seconds) || seconds<0) throw new Error('Ungültiger Zeitschritt am Eierrad.');
  wheel.position+=wheel.speed*seconds;
  wheel.speed=f(wheel.speed-wheel.drag*seconds);
  return wheel.speed<f(.2);
}

export function wheelSlot(position,count) {
  return Math.floor(position)%count;
}
