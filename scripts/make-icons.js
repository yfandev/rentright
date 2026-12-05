// Rasterises the RentRight icon (same artwork as public/icon.svg) to PNG with no dependencies.
// Usage: node scripts/make-icons.js
import fs from 'node:fs';
import zlib from 'node:zlib';

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};

// distance from point to segment
const dseg = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
};
const polyDist = (px, py, pts) => Math.min(...pts.slice(1).map((p, i) => dseg(px, py, pts[i][0], pts[i][1], p[0], p[1])));
const inPoly = (px, py, pts) => { let inside = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside; } return inside; };

const roof = [[96, 250], [256, 120], [416, 250]];
const body = [[140, 232], [140, 408], [372, 408], [372, 232]];
const tick = [[206, 318], [244, 356], [310, 286]];
const INK = [46, 16, 48], PINK = [255, 186, 255], WHITE = [255, 255, 255], ACC = [192, 24, 154];

function sample(x, y) {
  // rounded square background (r=112)
  const rx = Math.max(Math.abs(x - 256) - (256 - 112), 0), ry = Math.max(Math.abs(y - 256) - (256 - 112), 0);
  if (Math.hypot(rx, ry) > 112) return null;
  if (polyDist(x, y, tick) <= 15) return ACC;
  const bd = Math.min(polyDist(x, y, [...body, body[0]].slice(0, 5)), 1e9);
  if (bd <= 15 || polyDist(x, y, roof) <= 15) return INK;
  if (inPoly(x, y, body)) return WHITE;
  return PINK;
}

function render(size) {
  const SS = 3, raw = Buffer.alloc((size * 4 + 1) * size);
  for (let py = 0; py < size; py++) {
    raw[py * (size * 4 + 1)] = 0;
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const c = sample(((px + (sx + .5) / SS) / size) * 512, ((py + (sy + .5) / SS) / size) * 512);
        if (c) { r += c[0]; g += c[1]; b += c[2]; a += 1; }
      }
      const o = py * (size * 4 + 1) + 1 + px * 4, n = SS * SS;
      raw[o] = a ? Math.round(r / a) : 0; raw[o + 1] = a ? Math.round(g / a) : 0; raw[o + 2] = a ? Math.round(b / a) : 0; raw[o + 3] = Math.round((a / n) * 255);
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

for (const s of [192, 512]) fs.writeFileSync(new URL(`../public/icon-${s}.png`, import.meta.url), render(s));
console.log('wrote public/icon-192.png and public/icon-512.png');
