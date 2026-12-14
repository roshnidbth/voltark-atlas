// Builds docs/submission.html from the model, so every number in the written submission
// matches the prototype. Run: node tools/analyze.js && node docs/build-report.js  (then print to PDF)
'use strict';
const fs = require('fs');
const path = require('path');
const V = require('../engine.js');
const A = require('../analysis.json');

const P = V.DEFAULTS;
const runs = V.compare({});
const u = runs.usual.kpi, c = runs.clock.kpi, v = runs.voltark.kpi;
const W = runs.voltark.W;
const pop = W.city.nodes.reduce((a, n) => a + n.pop, 0);
const zonePop = W.city.nodes.filter((n) => n.zone).reduce((a, n) => a + n.pop, 0);
const levels = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7];
const front = V.frontier({}, levels);
const f0 = front[0], f3 = front.find((f) => f.reserve === 0.3);
const sitesN = W.sites.length;
const shelters = W.sites.filter((s) => s.type === 'shelter');
const galeCov = (r) => { let d = 0, s = 0; for (const x of r.series) if (x.t >= r.P.windStop && x.t < r.P.windResume) { d += x.essDemKW; s += x.essSrvKW || 0; } return d > 0 ? s / d : 0; };
const noPacks = V.simulate({ shelterPackKWh: 0 }, 'voltark');
const worse = V.compare({ forecastError: 0.3 });
const cost = V.costModel({}, sitesN, shelters.length);
const S = A.summary;

const nf = new Intl.NumberFormat('en-GB');
const n0 = (x) => nf.format(Math.round(x));
const p1 = (x) => (100 * x).toFixed(1) + '%';
const p0 = (x) => Math.round(100 * x) + '%';
const inr = (x) => (x >= 1e7 ? `₹${(x / 1e7).toFixed(2)} crore` : x >= 1e5 ? `₹${(x / 1e5).toFixed(1)} lakh` : `₹${n0(x)}`);
const usd = (x) => `US$${n0(x / 84 / 1000)}k`;
const KS = ['usual', 'clock', 'voltark'];
const LBL = { usual: 'Business as usual', clock: 'Flood clock only', voltark: 'VoltArk' };
const C = { usual: '#8a9a98', clock: '#3b6fd8', voltark: '#d29b00', ink: '#111' };

// ---- small SVG charts (print palette) ----
function line(o) {
  const w = o.w || 520, h = o.h || 210, L = 54, R = 12, T = 12, B = 30;
  const sx = (x) => L + (x - o.x[0]) / (o.x[1] - o.x[0]) * (w - L - R);
  const sy = (y) => h - B - (y - o.y[0]) / (o.y[1] - o.y[0]) * (h - T - B);
  let s = `<svg viewBox="0 0 ${w} ${h}" class="ch" role="img" aria-label="${o.aria}">`;
  for (const b of o.bands || []) s += `<rect x="${sx(b[0])}" y="${T}" width="${sx(b[1]) - sx(b[0])}" height="${h - T - B}" fill="${b[2]}"/><text x="${sx(b[0]) + 3}" y="${T + 12}">${b[3]}</text>`;
  for (const t of o.yt) s += `<line x1="${L}" x2="${w - R}" y1="${sy(t)}" y2="${sy(t)}" stroke="#ddd"/><text x="${L - 6}" y="${sy(t) + 4}" text-anchor="end">${o.yf(t)}</text>`;
  for (const t of o.xt) s += `<text x="${sx(t)}" y="${h - 10}" text-anchor="middle">${o.xf(t)}</text>`;
  for (const ser of o.series) {
    const d = ser.pts.map((p, i) => `${i ? 'L' : 'M'}${sx(p[0]).toFixed(1)},${sy(p[1]).toFixed(1)}`).join('');
    if (ser.fill) s += `<path d="${d}L${sx(ser.pts[ser.pts.length - 1][0])},${sy(o.y[0])}L${sx(ser.pts[0][0])},${sy(o.y[0])}Z" fill="${ser.fill}"/>`;
    s += `<path d="${d}" fill="none" stroke="${ser.c}" stroke-width="${ser.w || 2.2}"/>`;
    if (ser.dots) for (const p of ser.pts) s += `<circle cx="${sx(p[0])}" cy="${sy(p[1])}" r="3.5" fill="${ser.c}"/>`;
    if (ser.label) { const p = ser.pts[Math.min(ser.at, ser.pts.length - 1)]; s += `<text x="${sx(p[0]) + (ser.dx || 6)}" y="${sy(p[1]) + (ser.dy || -6)}" style="fill:${ser.c};font-weight:600" text-anchor="${ser.anchor || 'start'}">${ser.label}</text>`; }
  }
  for (const r of o.rings || []) s += `<circle cx="${sx(r[0])}" cy="${sy(r[1])}" r="7" fill="none" stroke="#111" stroke-width="1.6"/>`;
  return s + '</svg>';
}
function strip(rows, yr, yt, yf, aria) {
  const w = 520, h = 210, L = 46, R = 8, T = 10, B = 26;
  const sy = (y) => h - B - (Math.max(yr[0], y) - yr[0]) / (yr[1] - yr[0]) * (h - T - B);
  const cw = (w - L - R) / 3;
  let s = `<svg viewBox="0 0 ${w} ${h}" class="ch" role="img" aria-label="${aria}">`;
  for (const y of yt) s += `<line x1="${L}" x2="${w - R}" y1="${sy(y)}" y2="${sy(y)}" stroke="#ddd"/><text x="${L - 6}" y="${sy(y) + 4}" text-anchor="end">${yf(y)}</text>`;
  KS.forEach((k, j) => {
    const cx = L + cw * (j + 0.5); const vals = rows.map((r) => r[j]);
    vals.forEach((val, i) => { const jit = ((i * 37) % 60 / 60 - 0.5) * cw * 0.55; s += `<circle cx="${(cx + jit).toFixed(1)}" cy="${sy(val).toFixed(1)}" r="2.8" fill="${C[k]}" fill-opacity=".7"/>`; });
    const med = [...vals].sort((a, b) => a - b)[Math.floor(vals.length / 2)];
    s += `<line x1="${cx - cw * 0.36}" x2="${cx + cw * 0.36}" y1="${sy(med)}" y2="${sy(med)}" stroke="#111" stroke-width="2"/>`;
    s += `<text x="${cx}" y="${h - 8}" text-anchor="middle" style="font-weight:600;fill:#111">${LBL[k]}</text>`;
  });
  return s + '</svg>';
}
function hbars(rows, max, fmt) {
  return rows.map(([label, val, col]) => `<div class="r"><span>${label}</span><i><em style="width:${Math.max(0, Math.min(100, 100 * val / max)).toFixed(1)}%;background:${col}"></em></i><span class="v">${fmt(val)}</span></div>`).join('');
}
function bars(title, f, fmt, max) {
  const vals = KS.map((k) => f(runs[k].kpi));
  const m = max || Math.max(1e-9, ...vals);
  return `<div class="m"><b>${title}</b>${hbars(KS.map((k, i) => [LBL[k], vals[i], C[k]]), m, fmt)}</div>`;
}
const cmp = [
  bars('Evacuated', (k) => k.evacuated / k.needTotal, p1, 1),
  bars('Older and disabled residents evacuated', (k) => k.evacuatedV / k.needV, p1, 1),
  bars('People left behind', (k) => k.leftBehind, n0),
  bars('Buses trapped by water', (k) => k.busesStranded, String),
  bars('Bus-hours driven in gale-force wind', (k) => k.stormBusH, (x) => x.toFixed(1)),
  bars('Essential load powered in the blackout', (k) => k.essCoverage, p0, 1),
].join('');
const AREA = { coast: 'Coastal settlements', river: 'Riverbank settlements', lowland: 'Low-lying inland' };
const equity = Object.keys(AREA).filter((a) => v.areas[a] && v.areas[a].need > 0).map((a) => {
  const vals = KS.map((k) => runs[k].kpi.areas[a].left / runs[k].kpi.areas[a].need);
  return `<div class="m"><b>${AREA[a]} (${n0(v.areas[a].need)} need a bus)</b>${hbars(KS.map((k, i) => [LBL[k], vals[i], C[k]]), 0.15, p1)}</div>`;
}).join('') + `<div class="m"><b>Need help boarding (${n0(v.needV)} people)</b>${hbars(KS.map((k) => [LBL[k], runs[k].kpi.leftV / runs[k].kpi.needV, C[k]]), 0.15, p1)}</div>`;

const frEvac = line({
  aria: 'People evacuated against hard reserve', x: [0, 0.7], y: [24000, 27500], xt: levels, xf: p0,
  yt: [24000, 25000, 26000, 27000], yf: n0,
  series: [{ pts: front.map((f) => [f.reserve, f.evacuated]), c: C.voltark, dots: true },
    { pts: [[0, f0.needTotal], [0.7, f0.needTotal]], c: '#777', w: 1, label: 'Everyone who needs a bus', at: 1, dx: -6, dy: -5, anchor: 'end' }],
  rings: [[0, f0.evacuated]],
});
const frPow = line({
  aria: 'Essential load powered against hard reserve', x: [0, 0.7], y: [0, 1], xt: levels, xf: p0,
  yt: [0, 0.25, 0.5, 0.75, 1], yf: p0,
  series: [{ pts: front.map((f) => [f.reserve, f.essCoverage]), c: C.voltark, dots: true }],
  rings: [[0, f0.essCoverage]],
});
const ser = runs.voltark.series;
const tlEvac = line({
  aria: 'People delivered to shelters over time', x: [0, 20], y: [0, 30000], xt: [0, 4, 8, 12, 16, 20], xf: (x) => x + ' h', yt: [0, 10000, 20000, 30000], yf: n0,
  bands: [[P.windStop, 20, 'rgba(220,60,40,.10)', 'Gale']],
  series: [
    { pts: runs.usual.series.filter((s) => s.t <= 20).map((s) => [s.t, s.evacuated]), c: C.usual, label: 'Business as usual', at: 56, dx: 4, dy: 18 },
    { pts: runs.voltark.series.filter((s) => s.t <= 20).map((s) => [s.t, s.evacuated]), c: C.voltark, label: 'VoltArk (= flood clock only)', at: 36, dx: -6, dy: -12, anchor: 'end' },
  ],
});
const tlPow = line({
  aria: 'Essential load needed and supplied by VoltArk', x: [0, 96], y: [0, 250], xt: [0, 24, 48, 72, 96], xf: (x) => x + ' h', yt: [0, 50, 100, 150, 200, 250], yf: (x) => x + ' kW',
  bands: [[P.windStop, P.windResume, 'rgba(220,60,40,.10)', 'Gale']],
  series: [{ pts: ser.map((s) => [s.t, s.essSrvKW || 0]), c: C.voltark, fill: 'rgba(210,155,0,.28)', w: 1.2 },
    { pts: ser.map((s) => [s.t, s.essDemKW]), c: C.ink, w: 1.2, label: 'Needed', at: 150, dy: -8 }],
});
const ensEvac = strip(A.ensemble.map((e) => KS.map((k) => e[k].evac)), [0.5, 1], [0.5, 0.6, 0.7, 0.8, 0.9, 1], p0, 'Evacuated share per storm');
const ensCov = strip(A.ensemble.map((e) => KS.map((k) => e[k].cov)), [0, 1], [0, 0.25, 0.5, 0.75, 1], p0, 'Essential load powered per storm');
const fleetCurve = line({
  aria: 'Evacuated share by fleet size', x: [8, 40], y: [0.4, 1], xt: [8, 16, 24, 32, 40], xf: (x) => x + ' buses', yt: [0.4, 0.6, 0.8, 1], yf: p0,
  series: [
    { pts: A.fleet.map((f) => [f.buses, f.usual.evac]), c: C.usual, dots: true, label: 'Business as usual', at: 3, dx: 8, dy: 20 },
    { pts: A.fleet.map((f) => [f.buses, f.voltark.evac]), c: C.voltark, dots: true, label: 'VoltArk', at: 2, dx: -8, dy: -10, anchor: 'end' },
  ],
  rings: [[24, A.fleet.find((f) => f.buses === 24).voltark.evac]],
});

// energy ledger as a three-column flow
const L = v.ledger;
function sankey() {
  const src = [['Charged before the order', L.start, '#8a9a98'], ['Grid charging (before and after the outage)', L.grid, '#3b6fd8'], ['Depot solar', L.solar, '#d29b00'], ['Depot second-life banks', L.bank, '#e07b00']].filter((x) => x[1] > 1);
  const use = [['Evacuation driving', L.driveEvac, '#555'], ['Relay driving', L.driveRelay, '#999'], ['Essential loads', L.busEss, '#d29b00'], ['Fans (surplus only)', Math.max(0, L.delivered - L.busEss - L.toPacks), '#f0c870'], ['Into shelter packs', L.toPacks, '#b8860b'], ['Inverter losses', L.losses, '#c0392b'], ['Left in batteries', L.end, '#bbb']].filter((x) => x[1] > 1);
  const w = 1000, h = 330, bw = 12, gap = 10, T = 10, xl = 250, xr = 700, xm = (xl + xr) / 2 - 6;
  const tot = src.reduce((a, x) => a + x[1], 0);
  const scale = (h - 2 * T - gap * (Math.max(src.length, use.length) - 1)) / tot;
  const mh = tot * scale, my = (h - mh) / 2;
  const band = (x0, y0, x1, y1, f, col) => { const mx = (x0 + x1) / 2; return `<path d="M${x0},${(y0 + f / 2).toFixed(1)} C${mx},${(y0 + f / 2).toFixed(1)} ${mx},${(y1 + f / 2).toFixed(1)} ${x1},${(y1 + f / 2).toFixed(1)}" stroke="${col}" stroke-opacity=".35" stroke-width="${f.toFixed(1)}" fill="none"/>`; };
  let s = `<svg viewBox="0 0 ${w} ${h}" class="ch wide" role="img" aria-label="Energy flow through the bus batteries"><rect x="${xm}" y="${my}" width="${bw}" height="${mh}" fill="#111"/><text x="${xm + 6}" y="${my + mh + 14}" text-anchor="middle" style="font-weight:700;fill:#111">Bus batteries</text>`;
  let y = T, off = 0;
  for (const x of src) { const hh = x[1] * scale; s += band(xl + bw, y, xm, my + off, hh, x[2]) + `<rect x="${xl}" y="${y}" width="${bw}" height="${hh}" fill="${x[2]}"/><text x="${xl - 6}" y="${y + hh / 2 + 4}" text-anchor="end">${x[0]} <tspan style="font-weight:700;fill:#111">${n0(x[1])}</tspan></text>`; y += hh + gap; off += hh; }
  y = T; off = 0;
  for (const x of use) { const hh = x[1] * scale; s += band(xm + bw, my + off, xr, y, hh, x[2]) + `<rect x="${xr}" y="${y}" width="${bw}" height="${hh}" fill="${x[2]}"/><text x="${xr + bw + 6}" y="${y + hh / 2 + 4}">${x[0]} <tspan style="font-weight:700;fill:#111">${n0(x[1])}</tspan></text>`; y += hh + gap; off += hh; }
  return s + '</svg>';
}

// fleet schedule
function gantt() {
  const r = runs.voltark, fr = r.frames, nb = r.buses.length, H = r.P.horizon;
  const w = 1000, rowH = 12, L = 64, R = 8, T = 20, h = T + nb * rowH + 40;
  const sx = (x) => L + x / H * (w - L - R);
  const col = { e: '#9fc4e8', l: '#2b2b2b', p: '#e2b100', c: '#4aa3df', k: '#c9d1d3', x: '#c0392b' };
  const cat = (s, l) => (s === V.ST.STRANDED ? 'x' : s === V.ST.POWER ? 'p' : s === V.ST.CHARGE || s === V.ST.HUB ? 'c' : s === V.ST.PARK || s === V.ST.WAIT ? 'k' : (l > 0 || s === V.ST.BOARD || s === V.ST.UNLOAD) ? 'l' : 'e');
  let s = `<svg viewBox="0 0 ${w} ${h}" class="ch wide" role="img" aria-label="Activity of every bus over the storm"><rect x="${sx(r.P.windStop)}" y="${T - 4}" width="${sx(r.P.windResume) - sx(r.P.windStop)}" height="${nb * rowH + 6}" fill="rgba(220,60,40,.12)"/><text x="${sx(r.P.windStop) + 3}" y="${T - 6}">Gale</text>`;
  s += `<rect x="${sx(r.P.gridFail)}" y="${T + nb * rowH + 4}" width="${sx(r.P.gridFail + r.P.outageHours) - sx(r.P.gridFail)}" height="4" fill="#c0392b"/>`;
  for (let x = 12; x <= H; x += 12) s += `<text x="${sx(x)}" y="${T + nb * rowH + 22}" text-anchor="middle">${x} h</text>`;
  for (let j = 0; j < nb; j++) {
    const y = T + j * rowH; let start = 0, cur = null;
    for (let i = 0; i <= fr.length; i++) {
      const cc = i < fr.length ? cat(fr[i].buses[j * 5 + 2], fr[i].buses[j * 5 + 3]) : null;
      if (cc !== cur) { if (cur !== null) s += `<rect x="${sx(fr[start].t).toFixed(1)}" y="${y + 1.5}" width="${Math.max(0.6, sx(fr[i - 1].t + 1 / 12) - sx(fr[start].t)).toFixed(1)}" height="${rowH - 3}" fill="${col[cur]}"/>`; cur = cc; start = i; }
    }
    if (j % 2 === 0) s += `<text x="${L - 5}" y="${y + rowH - 2}" text-anchor="end">Bus ${j + 1}</text>`;
  }
  const key = [['l', 'Carrying evacuees'], ['e', 'Empty, to a stop'], ['p', 'Powering a site'], ['c', 'Charging (grid, solar, bank)'], ['k', 'Parked or waiting']];
  let kx = L;
  for (const [k, lbl] of key) { s += `<rect x="${kx}" y="${h - 14}" width="12" height="9" fill="${col[k]}"/><text x="${kx + 16}" y="${h - 5}">${lbl}</text>`; kx += 34 + lbl.length * 7.4; }
  s += `<rect x="${kx}" y="${h - 11}" width="14" height="4" fill="#c0392b"/><text x="${kx + 18}" y="${h - 5}">Grid off</text>`;
  return s + '</svg>';
}

const arch = `<svg viewBox="0 0 720 250" class="arch" role="img" aria-label="VoltArk system architecture">
<defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L10,5L0,10z" fill="#333"/></marker></defs>
${[[10, 14, 'Flood forecast', 'depth grids + live gauges'], [10, 95, 'Road network', 'links, speeds, bridges'], [10, 176, 'People & sites', 'stops, needs, shelters, loads']].map(([x, y, a, b]) => `<rect x="${x}" y="${y}" width="150" height="58" rx="8" fill="#eef4f8" stroke="#3b6fd8"/><text x="${x + 75}" y="${y + 25}" text-anchor="middle" class="t">${a}</text><text x="${x + 75}" y="${y + 43}" text-anchor="middle">${b}</text>`).join('')}
<rect x="215" y="95" width="140" height="58" rx="8" fill="#fff6da" stroke="#d29b00"/><text x="285" y="120" text-anchor="middle" class="t">Flood clock</text><text x="285" y="138" text-anchor="middle">closing time per road</text>
<rect x="400" y="22" width="150" height="76" rx="8" fill="#fff6da" stroke="#d29b00"/><text x="475" y="46" text-anchor="middle" class="t">Evacuation dispatcher</text><text x="475" y="64" text-anchor="middle">lives first: urgency,</text><text x="475" y="80" text-anchor="middle">safe routes, boarding</text>
<rect x="400" y="152" width="150" height="76" rx="8" fill="#fff6da" stroke="#d29b00"/><text x="475" y="176" text-anchor="middle" class="t">Power planner</text><text x="475" y="194" text-anchor="middle">shelter packs, ration,</text><text x="475" y="210" text-anchor="middle">rebalance, solar relay</text>
<rect x="590" y="90" width="120" height="70" rx="8" fill="#eaf6ee" stroke="#2f7d4f"/><text x="650" y="116" text-anchor="middle" class="t">Field ops</text><text x="650" y="134" text-anchor="middle">trip sheets, SMS,</text><text x="650" y="150" text-anchor="middle">control room</text>
<path d="M160,43 C190,43 190,115 213,118" fill="none" stroke="#333" marker-end="url(#a)"/><path d="M160,124 L213,124" fill="none" stroke="#333" marker-end="url(#a)"/>
<path d="M355,112 C380,100 380,64 398,60" fill="none" stroke="#333" marker-end="url(#a)"/><path d="M355,136 C380,150 380,186 398,190" fill="none" stroke="#333" marker-end="url(#a)"/>
<path d="M160,205 C300,246 330,60 398,52" fill="none" stroke="#999" stroke-dasharray="4 3" marker-end="url(#a)"/>
<path d="M550,60 C575,64 575,110 588,115" fill="none" stroke="#333" marker-end="url(#a)"/><path d="M550,190 C575,186 575,140 588,136" fill="none" stroke="#333" marker-end="url(#a)"/>
<path d="M475,98 L475,150" fill="none" stroke="#d29b00" stroke-dasharray="4 3" marker-end="url(#a)"/><text x="482" y="128">what evacuation leaves</text>
</svg>`;

const sensRows = [...A.sens].sort((a, b) => (Math.abs(b.covHi - b.covLo) + 3 * Math.abs(b.evacHi - b.evacLo)) - (Math.abs(a.covHi - a.covLo) + 3 * Math.abs(a.evacHi - a.evacLo)))
  .map((s) => `<tr><td>${s.label}</td><td>${s.lo} → ${s.hi}</td><td class="n">${p1(s.evacLo)} → ${p1(s.evacHi)}</td><td class="n">${p0(s.covLo)} → ${p0(s.covHi)}</td></tr>`).join('');
const leverRows = A.levers.map((l) => `<tr><td>${l.label}</td><td class="n">${p1(l.evac)}</td><td class="n">${p0(l.cov)}</td><td class="n">${p0(l.gale)}</td></tr>`).join('');
const SHORT = { severe: 'Severe cyclone (case study)', super: 'Super cyclone', fast: 'Fast storm, 16 h warning', river: 'Monsoon river flood' };
const presetRows = A.presets.map((p) => `<tr><td>${SHORT[p.key] || p.label}</td><td class="n">${p1(p.usual.evac)} · ${p.usual.trapped}</td><td class="n">${p1(p.voltark.evac)} · ${p.voltark.trapped}</td><td class="n">${n0(p.voltark.left)} (${n0(p.voltark.limit)})</td><td class="n">${p0(p.voltark.cov)}</td><td class="n">${p0(p.voltark.gale)}</td></tr>`).join('');
const fleetAt = (n) => A.fleet.find((f) => f.buses === n);

const tpl = fs.readFileSync(path.join(__dirname, 'submission.template.html'), 'utf8');
const vars = {
  pop: n0(pop), zonePop: n0(zonePop), need: n0(v.needTotal), needV: n0(v.needV), buses: P.buses, battery: P.batteryKWh,
  fleetMWh: (P.buses * P.batteryKWh / 1000).toFixed(1), exportKW: P.exportKW, pv: n0(P.pvKWp), bank: n0(P.depotStoreKWh), pack: n0(P.shelterPackKWh), packKW: P.shelterPackKW,
  outage: P.outageHours, shelters: shelters.length, shelterCap: n0(shelters.reduce((a, s) => a + s.cap, 0)), sitesN,
  margin: Math.round(P.safetyMargin * 60), wade: Math.round(P.wadeLimit * 100),
  uEvac: p1(u.evacuated / u.needTotal), cEvac: p1(c.evacuated / c.needTotal), vEvac: p1(v.evacuated / v.needTotal),
  uV: p1(u.evacuatedV / u.needV), vV: p1(v.evacuatedV / v.needV),
  uLeft: n0(u.leftBehind), vLeft: n0(v.leftBehind), more: n0(v.evacuated - u.evacuated), limit: n0(v.limit), gap: n0(v.leftBehind - v.limit),
  uTrapped: u.busesStranded, uTrappedTxt: u.busesStranded === 1 ? '1 bus' : `${u.busesStranded} buses`, uTrappedP: n0(u.trapped), uStorm: u.stormBusH.toFixed(1), cStorm: c.stormBusH.toFixed(1),
  vCov: p0(v.essCoverage), vGale: p0(galeCov(runs.voltark)), npCov: p0(noPacks.kpi.essCoverage), npGale: p0(galeCov(noPacks)),
  vMWh: (v.essSrv / 1000).toFixed(1), vDem: (v.essDem / 1000).toFixed(1), diesel: n0(v.dieselL), co2: (v.co2Kg / 1000).toFixed(1),
  covShelter: p0(v.byType.shelter.srv / v.byType.shelter.dem), covHealth: p0(v.byType.health.srv / v.byType.health.dem),
  covWater: p0(v.byType.water.srv / v.byType.water.dem), covTel: p0(v.byType.telecom.srv / v.byType.telecom.dem),
  coastU: p1(u.areas.coast.left / u.areas.coast.need), coastV: p1(v.areas.coast.left / v.areas.coast.need), coastNeed: n0(v.areas.coast.need),
  vulnU: p1(u.leftV / u.needV), vulnV: p1(v.leftV / v.needV),
  lStart: n0(L.start), lGrid: n0(L.grid), lSolar: n0(L.solar), lBank: n0(L.bank), lBankIn: n0(L.bankIn), lEvac: n0(L.driveEvac), lRelay: n0(L.driveRelay),
  lEss: n0(L.busEss), lPacks: n0(L.toPacks), lLoss: n0(L.losses), lEnd: n0(L.end), packServed: n0(L.packs.served), lIn: n0(L.start + L.grid + L.solar + L.bank),
  f0Cov: p0(f0.essCoverage), f3Cov: p0(f3.essCoverage), f3Cost: n0(f0.evacuated - f3.evacuated),
  f7Cov: p0(front[front.length - 1].essCoverage), f7Cost: n0(f0.evacuated - front[front.length - 1].evacuated),
  wU: p1(worse.usual.kpi.evacuated / u.needTotal), wUt: worse.usual.kpi.busesStranded, wV: p1(worse.voltark.kpi.evacuated / u.needTotal), wLevel: Math.round((worse.voltark.kpi.floodLevel - 1) * 100),
  eUmed: p1(S.usual.evacMedian), eVmed: p1(S.voltark.evacMedian), eUp10: p1(S.usual.evacP10), eVp10: p1(S.voltark.evacP10),
  eUtrapStorms: S.usual.stormsWithTrapped, eUtrapBuses: n0(S.usual.busesTrapped), eUtrapPeople: n0(S.usual.peopleTrapped),
  eUgale: S.usual.stormsWithGaleDriving, eCgale: S.clock.stormsWithGaleDriving, eMore: n0(S.voltarkVsUsual.morePeopleMedian), eBetter: S.voltarkVsUsual.stormsBetter,
  eCov: p0(S.voltark.covMedian), eCovP10: p0(S.voltark.covP10), eGale: p0(S.voltark.galeMedian),
  fl16: p1(fleetAt(16).voltark.evac), fl16u: p1(fleetAt(16).usual.evac), fl20: p1(fleetAt(20).voltark.evac), fl32u: p1(fleetAt(32).usual.evac),
  costRows: cost.rows.map((r) => `<tr><td>${r.item}</td><td class="n">${n0(r.qty)} ${r.unit}</td><td class="n">${inr(r.each)}</td><td class="n">${inr(r.qty * r.each)}</td></tr>`).join(''),
  total: inr(cost.total), totalUsd: usd(cost.total), stormOnly: inr(cost.stormOnly), stormOnlyUsd: usd(cost.stormOnly), solar: inr(cost.solar), payback: cost.payback.toFixed(1),
  perResident: '₹' + n0(cost.stormOnly / zonePop), perResidentUsd: 'US$' + (cost.stormOnly / zonePop / 84).toFixed(2),
  cmp, equity, frEvac, frPow, tlEvac, tlPow, ensEvac, ensCov, fleetCurve, sankey: sankey(), gantt: gantt(), arch, sensRows, leverRows, presetRows,
};
const out = tpl.replace(/\{\{(\w+)\}\}/g, (m, k) => { if (!(k in vars)) throw new Error('missing ' + k); return String(vars[k]); });
fs.writeFileSync(path.join(__dirname, 'submission.html'), out);
console.log('wrote docs/submission.html');
console.log(JSON.stringify({ vEvac: vars.vEvac, vCov: vars.vCov, vGale: vars.vGale, npGale: vars.npGale, f3Cost: vars.f3Cost, f3Cov: vars.f3Cov, f0Cov: vars.f0Cov, wV: vars.wV, wU: vars.wU, wUt: vars.wUt, wLevel: vars.wLevel, coastU: vars.coastU, coastV: vars.coastV, vulnU: vars.vulnU, vulnV: vars.vulnV, total: vars.total, stormOnly: vars.stormOnly, perResident: vars.perResident, payback: vars.payback, covs: [vars.covShelter, vars.covHealth, vars.covWater, vars.covTel], packServed: vars.packServed, fl: [vars.fl16, vars.fl16u, vars.fl20, vars.fl32u] }));
