// Pure parsers, usable in a Worker and in Node tests. External entities are never loaded.
const MAX_NODES = 300000, MAX_DEPTH = 128, MAX_TEXT = 64 * 1024 ** 2;
function requireThat(condition, message) { if (!condition) throw new Error(message); }

function entities(value) {
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  return value.replace(/&([^;]+);/g, (_, entity) => {
    if (Object.hasOwn(named, entity)) return named[entity];
    const code = /^#x[0-9a-f]+$/i.test(entity) ? parseInt(entity.slice(2), 16) : /^#\d+$/.test(entity) ? Number(entity.slice(1)) : NaN;
    requireThat(Number.isInteger(code) && code >= 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff), 'Unbekannte XML-Entität.');
    return String.fromCodePoint(code);
  });
}

export function xmlTree(source) {
  requireThat(source.length <= MAX_TEXT, 'XML-Datei ist zu groß.');
  let s = source.replace(/^\uFEFF/, '');
  // Standard plist public declarations are metadata only. Internal DTDs/entities are rejected.
  s = s.replace(/<!DOCTYPE\s+plist\s+PUBLIC\s+"[^"]*"\s+"[^"]*"\s*>/g, '');
  requireThat(!/<!DOCTYPE|<!ENTITY/i.test(s), 'Eigene XML-DTDs werden nicht unterstützt.');
  const root = { name: '#document', children: [], text: '', attrs: Object.create(null) }, stack = [root];
  const tokens = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<[^>]*>|[^<]+/g;
  let count = 0, last = 0;
  for (const match of s.matchAll(tokens)) {
    requireThat(match.index === last, 'Beschädigtes XML.'); last = match.index + match[0].length;
    const token = match[0], current = stack.at(-1);
    if (token.startsWith('<!--') || token.startsWith('<?')) continue;
    if (token.startsWith('<![CDATA[')) { current.text += token.slice(9, -3); continue; }
    if (token.startsWith('</')) {
      requireThat(stack.length > 1 && token.match(/^<\/\s*([^\s>]+)\s*>$/)?.[1] === current.name, 'XML-Endtag stimmt nicht.');
      stack.pop(); continue;
    }
    if (token.startsWith('<')) {
      const start = token.match(/^<([A-Za-z_][\w:.-]*)([\s\S]*?)(\/?)>$/);
      requireThat(start && ++count <= MAX_NODES && stack.length < MAX_DEPTH, 'Ungültiges oder zu tief verschachteltes XML.');
      const attrs = Object.create(null), attrSource = start[2];
      let offset = 0;
      for (const attribute of attrSource.matchAll(/\s+([\w:.-]+)\s*=\s*("[^"]*"|'[^']*')/g)) {
        requireThat(!attrSource.slice(offset, attribute.index).trim() && !Object.hasOwn(attrs, attribute[1]), 'Ungültige XML-Attribute.');
        attrs[attribute[1]] = entities(attribute[2].slice(1, -1)); offset = attribute.index + attribute[0].length;
      }
      requireThat(!attrSource.slice(offset).trim(), 'Ungültiges XML-Attribut.');
      const node = { name: start[1], attrs, children: [], text: '' };
      current.children.push(node); if (!start[3]) stack.push(node);
    } else current.text += entities(token);
  }
  requireThat(last === s.length && stack.length === 1 && root.children.length === 1 && !root.text.trim(), 'Unvollständiges XML.');
  return root.children[0];
}

function xmlValue(node, depth = 0) {
  requireThat(depth < MAX_DEPTH, 'Plist zu tief verschachtelt.');
  const value = node.text;
  switch (node.name) {
    case 'dict': {
      requireThat(node.children.length % 2 === 0, 'Plist-Dictionary ohne Wert.');
      const out = Object.create(null);
      for (let i = 0; i < node.children.length; i += 2) {
        const key = node.children[i];
        requireThat(key.name === 'key' && !Object.hasOwn(out, key.text), 'Ungültiger oder doppelter Plist-Schlüssel.');
        out[key.text] = xmlValue(node.children[i + 1], depth + 1);
      }
      return out;
    }
    case 'array': return node.children.map(item => xmlValue(item, depth + 1));
    case 'string': case 'key': return value;
    case 'true': return true;
    case 'false': return false;
    case 'integer': {
      requireThat(/^[-+]?\d+$/.test(value.trim()), 'Ungültige Plist-Ganzzahl.');
      const integer = Number(value); requireThat(Number.isSafeInteger(integer), 'Plist-Ganzzahl außerhalb des sicheren Bereichs.'); return integer;
    }
    case 'real': { const number = Number(value); requireThat(value.trim() && Number.isFinite(number), 'Ungültige Plist-Zahl.'); return number; }
    case 'date': return value;
    case 'data': {
      const encoded = value.replace(/\s/g, ''); const decoded = atob(encoded);
      return Uint8Array.from(decoded, c => c.charCodeAt(0));
    }
    default: throw new Error('Nicht unterstützter Plist-Typ: ' + node.name);
  }
}

function binaryPlist(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length), length = bytes.length;
  requireThat(length >= 40, 'Abgeschnittene Binary-Plist.');
  function uint(offset, size) {
    requireThat(Number.isInteger(offset) && offset >= 0 && size >= 1 && size <= 8 && offset + size <= length, 'Plist-Offset außerhalb der Datei.');
    let result = 0n;
    for (let i = 0; i < size; i++) result = result * 256n + BigInt(bytes[offset + i]);
    requireThat(result <= BigInt(Number.MAX_SAFE_INTEGER), 'Plist-Index ist zu groß.'); return Number(result);
  }
  const trailer = length - 32, offsetSize = bytes[trailer + 6], refSize = bytes[trailer + 7];
  const count = uint(trailer + 8, 8), top = uint(trailer + 16, 8), table = uint(trailer + 24, 8);
  requireThat(count > 0 && count <= MAX_NODES && top < count && offsetSize >= 1 && refSize >= 1 && refSize <= 8 &&
    offsetSize <= 8 && table >= 8 && table + count * offsetSize <= trailer, 'Ungültige Binary-Plist-Tabelle.');
  const cache = new Map(), active = new Set();
  function parse(ref, depth = 0) {
    requireThat(ref < count && depth < MAX_DEPTH && !active.has(ref), 'Plist-Zyklus oder ungültiger Verweis.');
    if (cache.has(ref)) return cache.get(ref);
    active.add(ref);
    let p = uint(table + ref * offsetSize, offsetSize);
    requireThat(p >= 8 && p < table, 'Ungültiger Plist-Objektoffset.');
    const marker = bytes[p++], type = marker >>> 4; let size = marker & 15;
    if ([4, 5, 6, 10, 13].includes(type) && size === 15) {
      const m = bytes[p++]; requireThat(m >>> 4 === 1, 'Ungültige Plist-Längenangabe.');
      const width = 2 ** (m & 15); size = uint(p, width); p += width;
    }
    if ([10, 13].includes(type)) requireThat(size <= MAX_NODES, 'Zu viele Plist-Collectioneinträge.');
    const check = n => requireThat(p + n <= table, 'Plist-Objekt überschreitet den Datenbereich.');
    let result;
    switch (type) {
      case 0: requireThat([0, 8, 9].includes(marker), 'Nicht unterstützter Plist-Sonderwert.'); result = marker === 8 ? false : marker === 9 ? true : null; break;
      case 1: {
        const width = 2 ** size; check(width); requireThat(width <= 8, 'Zu große Plist-Ganzzahl.');
        let n = 0n; for (let i = 0; i < width; i++) n = n * 256n + BigInt(bytes[p + i]);
        if (width === 8 && bytes[p] & 128) n -= 1n << 64n;
        requireThat(n >= BigInt(Number.MIN_SAFE_INTEGER) && n <= BigInt(Number.MAX_SAFE_INTEGER), 'Plist-Ganzzahl außerhalb des sicheren Bereichs.'); result = Number(n); break;
      }
      case 2: { const width = 2 ** size; check(width); requireThat(width === 4 || width === 8, 'Ungültige Plist-Fließkommazahl.'); result = width === 4 ? v.getFloat32(p) : v.getFloat64(p); requireThat(Number.isFinite(result), 'Nicht endliche Plist-Zahl.'); break; }
      case 3: check(8); result = new Date((v.getFloat64(p) + 978307200) * 1000).toISOString(); break;
      case 4: check(size); result = bytes.slice(p, p + size); break;
      case 5: check(size); result = new TextDecoder('ascii').decode(bytes.subarray(p, p + size)); break;
      case 6: check(size * 2); result = new TextDecoder('utf-16be', { fatal: true }).decode(bytes.subarray(p, p + size * 2)); break;
      case 8: check(size + 1); result = { $uid: uint(p, size + 1) }; break;
      case 10: check(size * refSize); result = Array.from({ length: size }, (_, i) => parse(uint(p + i * refSize, refSize), depth + 1)); break;
      case 13: {
        check(size * refSize * 2); result = Object.create(null);
        for (let i = 0; i < size; i++) {
          const key = parse(uint(p + i * refSize, refSize), depth + 1);
          requireThat(typeof key === 'string' && !Object.hasOwn(result, key), 'Ungültiger Plist-Dictionaryschlüssel.');
          result[key] = parse(uint(p + (size + i) * refSize, refSize), depth + 1);
        }
        break;
      }
      default: throw new Error('Nicht unterstützter Binary-Plist-Typ: ' + type);
    }
    active.delete(ref); cache.set(ref, result); return result;
  }
  return parse(top);
}

export function parsePlist(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  requireThat(bytes.length <= MAX_TEXT, 'Plist-Datei ist zu groß.');
  if (new TextDecoder().decode(bytes.subarray(0, 8)) === 'bplist00') return binaryPlist(bytes);
  const encoding = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le' : bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be' : 'utf-8';
  const tree = xmlTree(new TextDecoder(encoding, { fatal: true }).decode(bytes));
  requireThat(tree.name === 'plist' && tree.children.length === 1, 'Keine XML-Plist.');
  return xmlValue(tree.children[0]);
}
