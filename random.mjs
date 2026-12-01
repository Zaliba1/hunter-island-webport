// touchHLE preview.10, emulator/src/libc/stdlib.rs, prng and arc4random.
// The compatibility runtime owns one arc4random word per running application.
export function nextWord(holder) {
  let word = (holder.seed >>> 0) || 1;
  word ^= word << 13;
  word ^= word >>> 17;
  word ^= word << 5;
  holder.seed = word >>> 0;
  return holder.seed;
}

export function random(holder) {
  return nextWord(holder) / 4294967296;
}
