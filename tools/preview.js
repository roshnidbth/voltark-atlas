#!/usr/bin/env node
/*
 * Renders a built city to a PNG for checking the data pipeline (no browser needed).
 *   node tools/preview.js puri [out.png] [--depth <hour> --storm <key>]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const Atlas = require('../atlas.js');
const V = require('../engine.js');
const { encodePNG } = require('./png.js');

const args = process.argv.slice(2);
const id = args[0] || 'puri';
const out = args[1] && !args[1].startsWith('--') ? args[1] : path.join(__dirname, '..', '.cache', `${id}-preview.png`);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const city = Atlas.unpack(require(`../cities/${id}.js`));
const scale = Number(opt('scale', 0.1)); // pixels per metre
const W = Math.round(city.widthM * scale), H = Math.round(city.heightM * scale);
const img = new Uint8Array(W * H * 4);
const G = city.grid;

const put = (x, y, r, g, b, a = 1) => {
  x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= W || y >= H) return;
  const k = (y * W + x) * 4; img[k] = img[k] * (1 - a) + r * a; img[k + 1] = img[k + 1] * (1 - a) + g * a; img[k + 2] = img[k + 2] * (1 - a) + b * a; img[k + 3] = 255;
};
const line = (pts, col, wpx = 1, a = 1) => {
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const x0 = pts[i] * scale, y0 = pts[i + 1] * scale, x1 = pts[i + 2] * scale, y1 = pts[i + 3] * scale;
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
    for (let k = 0; k <= n; k++) { const x = x0 + (x1 - x0) * k / n, y = y0 + (y1 - y0) * k / n; for (let dx = 0; dx < wpx; dx++) for (let dy = 0; dy < wpx; dy++) put(x + dx - (wpx >> 1), y + dy - (wpx >> 1), col[0], col[1], col[2], a); }
  }
};
const dot = (x, y, r, col) => { for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) if (dx * dx + dy * dy <= r * r) put(x * scale + dx, y * scale + dy, col[0], col[1], col[2]); };

// optional flood at an hour of a storm
let depth = null;
if (opt('depth')) {
  const P = Object.assign({}, V.STORMS[opt('storm', 'severe')].p, { city: id });
  V.registerCity(city);
  const W0 = V.buildWorld(P);
  depth = V.floodGrid(W0, Number(opt('depth')), true);
}
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const gx = Math.min(G.W - 1, Math.floor(x / scale / G.cell)), gy = Math.min(G.H - 1, Math.floor(y / scale / G.cell)), i = gy * G.W + gx;
  const c = G.cls[i];
  let col;
  if (c === 1) col = [13, 53, 80];
  else if (c === 2) col = [27, 91, 132];
  else if (c === 3) col = [33, 104, 140];
  else { const k = Math.max(0, Math.min(1, G.z[i] / 20)); col = [Math.round(30 + 90 * k), Math.round(60 + 80 * k), Math.round(50 + 40 * k)]; }
  if (depth && depth[i] > 0.04 && c === 0) { const a = Math.min(0.9, 0.3 + depth[i] / 1.4); col = col.map((v, j) => Math.round(v * (1 - a) + [61, 155, 233][j] * a)); }
  put(x, y, col[0], col[1], col[2]);
}
for (const r of city.draw.roads) line(r.pts, r.k >= 4 ? [235, 235, 220] : r.k >= 3 ? [200, 200, 190] : [150, 160, 150], r.k >= 4 ? 2 : 1, 0.8);
for (const c of city.draw.coast) line(c.pts, [127, 211, 255], 1);
for (const e of city.edges) line(e.pts, [255, 150, 60], 1, 0.35);
for (const n of city.nodes) dot(n.x, n.y, 1, [255, 255, 255]);
const COL = { health: [255, 80, 80], shelter: [255, 225, 77], water: [80, 200, 255], telecom: [200, 120, 255], depot: [127, 255, 160] };
for (const p of city.pois) { const n = city.nodes[p.node]; dot(n.x, n.y, 4, COL[p.type] || [255, 255, 255]); }
fs.writeFileSync(out, encodePNG(W, H, img));
const zl = [], land = []; for (let i = 0; i < G.n; i++) if (G.cls[i] === 0) { land.push(G.z[i]); }
land.sort((a, b) => a - b);
const q = (p) => land[Math.floor(p * (land.length - 1))].toFixed(1);
console.log(`${out}: ${W}x${H}. land height p5 ${q(0.05)} p25 ${q(0.25)} median ${q(0.5)} p75 ${q(0.75)} p95 ${q(0.95)} m`);
if (depth) { let wet = 0; for (let i = 0; i < G.n; i++) if (G.cls[i] === 0 && depth[i] > 0.3) wet++; console.log(`flooded land cells > 0.3 m: ${wet} of ${land.length}`); }
