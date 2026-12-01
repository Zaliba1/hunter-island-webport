import { LocalArchive, decompress, sha256, LIMITS } from './lib/import/archive.mjs';
import { parsePlist } from './lib/import/plist.mjs';

export const ARMV7_SHA256 = '5b9572690e5dba80c3f6244c2e45d1c50479b46ed91045f6fd036780178e3b08';
const PREFIXES = [0xbcf44 + 0x30c4a0, 0xb49c0 + 0x314674, 0xb9a34 + 0x30f7c0, 0xb18e0 + 0x3174d4,
  0x9e4dc + 0x3297c8, 0xadfc8 + 0x31aa4c, 0xac5e8 + 0x31c3cc, 0xa5ca8 + 0x32278c];

function armSlice(binary) {
  const v = new DataView(binary.buffer, binary.byteOffset, binary.length);
  if (binary.length < 8 || v.getUint32(0) !== 0xcafebabe) throw new Error('Kein unterstütztes Hunter-Island-Programm.');
  const count = v.getUint32(4); if (count > 8 || 8 + 20 * count > binary.length) throw new Error('Beschädigte Mach-O-Architekturtabelle.');
  for (let i = 0; i < count; i++) {
    const p = 8 + i * 20, offset = v.getUint32(p + 8), size = v.getUint32(p + 12);
    if (offset + size > binary.length) throw new Error('Beschädigter Mach-O-Bereich.');
    if (v.getUint32(p) === 12 && (v.getUint32(p + 4) & 0xffffff) === 9) return binary.subarray(offset, offset + size);
  }
  throw new Error('ARMv7-Programm fehlt.');
}
export async function deriveResourceKey(binary) {
  const arm = armSlice(binary);
  if (await sha256(arm) !== ARMV7_SHA256) throw new Error('Diese Spielversion wird noch nicht unterstützt. Benötigt wird die geprüfte Hunter-Island-Version 2.02.');
  const v = new DataView(arm.buffer, arm.byteOffset, arm.length); let hex = '';
  for (const address of PREFIXES) {
    const p = address - 0x4000, flags = v.getUint32(p + 4, true), string = v.getUint32(p + 8, true) - 0x4000, length = v.getUint32(p + 12, true);
    if (flags !== 0x7c8 || length < 1 || length > 16 || string < 0 || string + length > arm.length) throw new Error('Unpassende Ressourcenmetadaten.');
    hex += new TextDecoder().decode(arm.subarray(string, string + length));
  }
  if (!/^[0-9a-f]{32}$/i.test(hex)) throw new Error('Ungültiger Ressourcenschlüssel.');
  const key = Uint8Array.from(hex.match(/../g), pair => parseInt(pair, 16));
  return crypto.subtle.importKey('raw', key, 'AES-CBC', false, ['decrypt']);
}
export async function decodeResource(raw, key) {
  try { return { value: parsePlist(raw), method: 'plain' }; } catch { /* Encrypted shipped data follows. */ }
  if (!raw.length || raw.length % 16) throw new Error('Nicht lesbare oder unvollständige Spieldaten.');
  let decrypted;
  try { decrypted = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv: new Uint8Array(16) }, key, raw)); }
  catch { throw new Error('Ressourcenentschlüsselung fehlgeschlagen.'); }
  // WebCrypto AES-CBC already validates and removes PKCS#7 padding.
  const expanded = await decompress(decrypted, 'gzip', LIMITS.entry);
  return { value: parsePlist(expanded), method: 'aes-cbc+pkcs7+gzip' };
}

export async function openHunterArchive(input, progress = () => {}) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  progress('IPA prüfen …', 5);
  const archive = new LocalArchive(bytes);
  const roots = [...archive.entries.keys()].filter(name => /^Payload\/[^/]+\.app\/Info\.plist$/.test(name)).map(name => name.slice(0, -10));
  if (roots.length !== 1) throw new Error('Die IPA muss genau ein App-Verzeichnis enthalten.');
  const root = roots[0], read = name => archive.read(root + name);
  const info = parsePlist(await read('Info.plist'));
  if (info.CFBundleIdentifier !== 'pockettrend.hunterisland' || info.CFBundleShortVersionString !== '2.02') throw new Error('Bitte eine Hunter-Island-2.02-IPA auswählen.');
  const sourceSha256 = await sha256(bytes);
  const key = await deriveResourceKey(await read(info.CFBundleExecutable));
  const cache = new Map();
  function readPlist(name) {
    if (!cache.has(name)) {
      const request = read(name).then(raw => decodeResource(raw, key)).then(resource => resource.value);
      cache.set(name, request);
      request.catch(() => cache.delete(name));
    }
    return cache.get(name);
  }
  const paths = [...archive.entries.keys()]
    .filter(path => path.startsWith(root) && !path.endsWith('/'))
    .map(path => path.slice(root.length));
  return {
    paths, sourceSha256, readPlist, readBytes: read,
    has: name => archive.has(root + name),
  };
}

