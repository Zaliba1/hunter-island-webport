// Browser-native ZIP and bounded decompression. No network or filesystem access.
export const LIMITS = Object.freeze({ archive: 256 * 1024 ** 2, expanded: 512 * 1024 ** 2,
  entry: 64 * 1024 ** 2, entries: 5000 });

export async function decompress(bytes, format, limit = LIMITS.entry) {
  let stream;
  try { stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format)); }
  catch { throw new Error(`Dein Browser unterstützt ${format} nicht. Bitte einen aktuellen Browser verwenden.`); }
  const reader = stream.getReader(), chunks = []; let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read(); if (done) break;
      length += value.length;
      if (length > limit) throw new Error('Entpackte Datei überschreitet das Größenlimit.');
      chunks.push(value);
    }
  } catch (error) { await reader.cancel().catch(() => {}); throw error; }
  const result = new Uint8Array(length); let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
  return result;
}

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
export function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
export async function sha256(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), n => n.toString(16).padStart(2, '0')).join('');
}

export class LocalArchive {
  constructor(buffer) {
    this.bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    this.view = new DataView(this.bytes.buffer, this.bytes.byteOffset, this.bytes.byteLength);
    this.entries = new Map(); const v = this.view, size = this.bytes.length;
    if (size < 22 || size > LIMITS.archive) throw new Error('Ungültige Archivgröße (maximal 256 MiB).');
    let end = -1;
    for (let p = size - 22; p >= Math.max(0, size - 65557); p--) {
      if (v.getUint32(p, true) === 0x06054b50 && p + 22 + v.getUint16(p + 20, true) === size) { end = p; break; }
    }
    if (end < 0) throw new Error('Kein gültiges IPA-/ZIP-Archiv.');
    const count = v.getUint16(end + 10, true), centralSize = v.getUint32(end + 12, true), central = v.getUint32(end + 16, true);
    if (v.getUint16(end + 4, true) || v.getUint16(end + 6, true) ||
        v.getUint16(end + 8, true) !== count || count === 65535 || count > LIMITS.entries ||
        central + centralSize !== end) throw new Error('Mehrteilige, ZIP64- oder zu große Archive werden nicht unterstützt.');
    let p = central, expanded = 0;
    const decoder = new TextDecoder('utf-8', { fatal: true });
    for (let i = 0; i < count; i++) {
      if (p + 46 > end || v.getUint32(p, true) !== 0x02014b50) throw new Error('Beschädigtes ZIP-Verzeichnis.');
      const flags = v.getUint16(p + 8, true), method = v.getUint16(p + 10, true);
      const crc = v.getUint32(p + 16, true), compressed = v.getUint32(p + 20, true), length = v.getUint32(p + 24, true);
      const nameSize = v.getUint16(p + 28, true), extraSize = v.getUint16(p + 30, true), commentSize = v.getUint16(p + 32, true);
      const attributes = v.getUint32(p + 38, true), local = v.getUint32(p + 42, true);
      if (p + 46 + nameSize + extraSize + commentSize > end) throw new Error('Abgeschnittener ZIP-Eintrag.');
      const name = decoder.decode(this.bytes.subarray(p + 46, p + 46 + nameSize));
      const parts = name.replace(/\/$/, '').split('/');
      if (!name || name.includes('\\') || name.includes('\0') || name.startsWith('/') || /^[A-Za-z]:/.test(name) ||
          parts.some(part => part === '..' || part === '.' || part === '') || this.entries.has(name)) throw new Error('Unsicherer oder doppelter Archivpfad.');
      if (flags & 1 || ![0, 8].includes(method) || ((attributes >>> 16) & 0xf000) === 0xa000 ||
          length > LIMITS.entry || compressed > LIMITS.archive || local + 30 > central ||
          v.getUint16(p + 34, true) !== 0) throw new Error('Nicht unterstützter ZIP-Eintrag: ' + name);
      expanded += length;
      if (expanded > LIMITS.expanded) throw new Error('Das Archiv entpackt mehr als 512 MiB.');
      this.entries.set(name, { name, method, flags, crc, compressed, length, local });
      p += 46 + nameSize + extraSize + commentSize;
    }
    if (p !== central + centralSize) throw new Error('ZIP-Verzeichnisgröße stimmt nicht.');
    this.centralOffset = central;
  }
  has(name) { return this.entries.has(name); }
  async read(name) {
    const entry = this.entries.get(name); if (!entry) throw new Error('Datei fehlt in der IPA: ' + name);
    const { local, compressed, length } = entry, v = this.view;
    if (v.getUint32(local, true) !== 0x04034b50 || v.getUint16(local + 8, true) !== entry.method ||
        v.getUint16(local + 6, true) !== entry.flags) throw new Error('ZIP-Dateiheader stimmt nicht: ' + name);
    const nameSize = v.getUint16(local + 26, true), extraSize = v.getUint16(local + 28, true);
    const begin = local + 30 + nameSize + extraSize;
    if (begin + compressed > this.centralOffset) throw new Error('ZIP-Daten überschreiten den Dateibereich.');
    const localName = new TextDecoder().decode(this.bytes.subarray(local + 30, local + 30 + nameSize));
    if (localName !== name) throw new Error('Widersprüchliche Archivpfade.');
    const source = this.bytes.subarray(begin, begin + compressed);
    const bytes = entry.method === 0 ? source.slice() : await decompress(source, 'deflate-raw', Math.min(length, LIMITS.entry));
    if (bytes.length !== length || crc32(bytes) !== entry.crc) throw new Error('CRC-/Größenprüfung fehlgeschlagen: ' + name);
    return bytes;
  }
}
