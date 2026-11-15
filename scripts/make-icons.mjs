// Génère les icônes PWA (PNG) sans dépendance: un tapis volant stylisé sur fond sombre.
// Usage: npm run icons
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function png(size, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // 8 bits
  header[9] = 6; // RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const BG = [27, 18, 8];
const GOLD = [224, 176, 74];
const RED = [179, 38, 46];
const SKY = [242, 217, 168];

/** Couleur du pixel (nx, ny) en coordonnées normalisées [-1, 1]; `safe` réduit le dessin pour les icônes « maskable » */
function shade(nx, ny, safe) {
  const scale = safe ? 0.78 : 1;
  const x = nx / scale;
  const y = ny / scale;

  // Fond: dégradé ciel du désert vers le sombre
  const t = Math.min(1, Math.max(0, (y + 1) / 2));
  let color = [
    BG[0] + (SKY[0] * 0.18 - BG[0]) * (1 - t),
    BG[1] + (SKY[1] * 0.18 - BG[1]) * (1 - t),
    BG[2] + (SKY[2] * 0.18 - BG[2]) * (1 - t),
  ];

  // Tapis: rectangle tourné de -18°, avec bordure dorée, corps rouge et médaillon doré
  const a = (-18 * Math.PI) / 180;
  const rx = x * Math.cos(a) + y * Math.sin(a);
  const ry = -x * Math.sin(a) + y * Math.cos(a);
  const hw = 0.62;
  const hh = 0.36;
  if (Math.abs(rx) < hw && Math.abs(ry) < hh) {
    color = GOLD;
    if (Math.abs(rx) < hw - 0.07 && Math.abs(ry) < hh - 0.07) {
      color = RED;
      if (Math.abs(rx) + Math.abs(ry) * 1.6 < 0.28) color = GOLD;
    }
  } else if (Math.abs(rx) < hw + 0.07 && Math.abs(ry) < hh && rx < 0) {
    color = [242, 226, 176]; // franges
  }
  return color;
}

function render(size, safe) {
  const out = Buffer.alloc(size * size * 4);
  const ss = 3;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const nx = ((px + (sx + 0.5) / ss) / size) * 2 - 1;
          const ny = ((py + (sy + 0.5) / ss) / size) * 2 - 1;
          const c = shade(nx, ny, safe);
          r += c[0]; g += c[1]; b += c[2];
        }
      }
      const n = ss * ss;
      const i = (py * size + px) * 4;
      out[i] = Math.round(r / n);
      out[i + 1] = Math.round(g / n);
      out[i + 2] = Math.round(b / n);
      out[i + 3] = 255;
    }
  }
  return out;
}

mkdirSync('public/icons', { recursive: true });
for (const [name, size, safe] of [
  ['icon-192.png', 192, false],
  ['icon-512.png', 512, false],
  ['icon-maskable-512.png', 512, true],
]) {
  writeFileSync(`public/icons/${name}`, png(size, render(size, safe)));
  console.log('écrit public/icons/' + name);
}
