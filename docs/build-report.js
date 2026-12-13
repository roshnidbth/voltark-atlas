// Builds docs/submission.html from the model, so every number in the written submission
// matches the prototype. Run: node docs/build-report.js  (then print to PDF)
'use strict';
const fs = require('fs');
const path = require('path');
const V = require('../engine.js');

const P = V.DEFAULTS;
const runs = V.compare({});
const u = runs.usual.kpi, c = runs.clock.kpi, v = runs.voltark.kpi;
const W = runs.voltark.W;
const pop = W.city.nodes.reduce((a, n) => a + n.pop, 0);
const zonePop = W.city.nodes.filter((n) => n.zone).reduce((a, n) => a + n.pop, 0);
const levels = [0, 0.1, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7];
const front = V.frontier({}, levels);
const f0 = front[0], fd = front.find((f) => f.reserve === P.reserve);
const robust = {
  worse: V.compare({ forecastError: 0.25 }),
  small: V.compare({ batteryKWh: 180 }),
  fewer: V.compare({ buses: 16 }),
  noSolar: V.simulate({ pvKWp: 0 }, 'voltark').kpi,
  long: V.simulate({ outageHours: 120 }, 'voltark').kpi,
};
const sitesN = W.sites.length;
const shelters = W.sites.filter((s) => s.type === 'shelter');

const nf = new Intl.NumberFormat('en-GB');
const n0 = (x) => nf.format(Math.round(x));
const p1 = (x) => (100 * x).toFixed(1) + '%';
const p0 = (x) => Math.round(100 * x) + '%';
const inr = (x) => (x >= 1e7 ? `₹${(x / 1e7).toFixed(2)} crore` : `₹${(x / 1e5).toFixed(1)} lakh`);
const usd = (x) => `US$${n0(x / 84 / 1000)}k`;

// ---- cost model (same as the prototype) ----
const costRows = [
  ['Export capability per bus: bidirectional DC unit or on-board export inverter, cable set, protection', P.buses, 'buses', 800000],
  ['Weatherproof inlet, changeover switch and earthing at each shelter and critical site', sitesN, 'sites', 150000],
  ['Rooftop and car-park solar at the two depots', P.pvKWp, 'kWp', 40000],
  ['Off-grid inverter and controls so depot chargers run on solar alone', 2, 'depots', 2500000],
  ['Planning software set-up, driver training and two drills (first year)', 1, 'programme', 2000000],
];
const total = costRows.reduce((a, r) => a + r[1] * r[3], 0);
const solar = P.pvKWp * 40000 + 2 * 2500000;
const solarSaving = P.pvKWp * 4.5 * 365 * 7;
const nonSolar = total - solar;

// ---- small SVG charts (print palette) ----
function line(o) {
  const w = 520, h = 210, L = 54, R = 12, T = 12, B = 30;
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
    if (ser.label) { const p = ser.pts[ser.at]; s += `<text x="${sx(p[0]) + (ser.dx || 6)}" y="${sy(p[1]) + (ser.dy || -6)}" fill="${ser.c}" style="fill:${ser.c};font-weight:600">${ser.label}</text>`; }
  }
  for (const r of o.rings || []) s += `<circle cx="${sx(r[0])}" cy="${sy(r[1])}" r="7" fill="none" stroke="#111" stroke-width="1.6"/>`;
  return s + '</svg>';
}
const C = { usual: '#8a9a98', clock: '#3b6fd8', voltark: '#d29b00', ink: '#111' };
const frEvac = line({
  aria: 'People evacuated against energy reserve', x: [0, 0.7], y: [24000, 27500], xt: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7], xf: p0,
  yt: [24000, 25000, 26000, 27000], yf: n0,
  series: [{ pts: front.map((f) => [f.reserve, f.evacuated]), c: C.voltark, dots: true },
    { pts: [[0, f0.needTotal], [0.7, f0.needTotal]], c: '#999', w: 1, label: 'Everyone who needs a bus', at: 0, dy: -6 }],
  rings: [[fd.reserve, fd.evacuated]],
});
const frPow = line({
  aria: 'Essential load powered against energy reserve', x: [0, 0.7], y: [0, 1], xt: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7], xf: p0,
  yt: [0, 0.25, 0.5, 0.75, 1], yf: p0,
  series: [{ pts: front.map((f) => [f.reserve, f.essCoverage]), c: C.voltark, dots: true }],
  rings: [[fd.reserve, fd.essCoverage]],
});
const ser = runs.voltark.series;
const tlEvac = line({
  aria: 'People delivered to shelters over time', x: [0, 22], y: [0, 30000], xt: [0, 4, 8, 12, 16, 20], xf: (x) => x + ' h', yt: [0, 10000, 20000, 30000], yf: n0,
  bands: [[P.windStop, 22, 'rgba(220,60,40,.10)', 'Gale']],
  series: ['usual', 'clock', 'voltark'].map((k, i) => ({ pts: runs[k].series.filter((s) => s.t <= 22).map((s) => [s.t, s.evacuated]), c: C[k], label: ['Business as usual', 'Flood clock only', 'VoltArk'][i], at: [56, 36, 36][i], dx: [10, 10, -58][i], dy: [18, 16, -12][i] })),
});
const tlPow = line({
  aria: 'Essential load needed and supplied by VoltArk', x: [0, 96], y: [0, 250], xt: [0, 24, 48, 72, 96], xf: (x) => x + ' h', yt: [0, 50, 100, 150, 200, 250], yf: (x) => x + ' kW',
  bands: [[P.windStop, P.windResume, 'rgba(220,60,40,.10)', 'Gale']],
  series: [{ pts: ser.map((s) => [s.t, s.essSrvKW || 0]), c: C.voltark, fill: 'rgba(210,155,0,.28)', w: 1.2 },
    { pts: ser.map((s) => [s.t, s.essDemKW]), c: C.ink, w: 1.2, label: 'Needed', at: 150, dy: -8 }],
});

function bars(title, f, fmt, max) {
  const ks = ['usual', 'clock', 'voltark'];
  const vals = ks.map((k) => f(runs[k].kpi));
  const m = max || Math.max(1e-9, ...vals);
  return `<div class="m"><b>${title}</b>${ks.map((k, i) => `<div class="r"><span>${V.STRATEGIES[k].label}</span><i><em style="width:${(100 * vals[i] / m).toFixed(1)}%;background:${C[k]}"></em></i><span class="v">${fmt(vals[i])}</span></div>`).join('')}</div>`;
}
const cmp = [
  bars('Evacuated', (k) => k.evacuated / k.needTotal, p1, 1),
  bars('Older and disabled residents evacuated', (k) => k.evacuatedV / k.needV, p1, 1),
  bars('People left behind', (k) => k.leftBehind, n0),
  bars('Buses trapped by water', (k) => k.busesStranded, String),
  bars('Bus-hours driven in gale-force wind', (k) => k.stormBusH, (x) => x.toFixed(1)),
  bars('Essential load powered in the blackout', (k) => k.essCoverage, p0, 1),
].join('');

const arch = `<svg viewBox="0 0 720 250" class="arch" role="img" aria-label="VoltArk system architecture">
<defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L10,5L0,10z" fill="#333"/></marker></defs>
${[[10, 20, 'Flood forecast', 'depth grids, every 5 min'], [10, 95, 'Road network', 'links, speeds, bridges'], [10, 170, 'People & sites', 'stops, needs, shelters, loads']].map(([x, y, a, b]) => `<rect x="${x}" y="${y}" width="150" height="58" rx="8" fill="#eef4f8" stroke="#3b6fd8"/><text x="${x + 75}" y="${y + 25}" text-anchor="middle" class="t">${a}</text><text x="${x + 75}" y="${y + 43}" text-anchor="middle">${b}</text>`).join('')}
<rect x="215" y="95" width="140" height="58" rx="8" fill="#fff6da" stroke="#d29b00"/><text x="285" y="120" text-anchor="middle" class="t">Flood clock</text><text x="285" y="138" text-anchor="middle">closing time per road</text>
<rect x="400" y="30" width="150" height="70" rx="8" fill="#fff6da" stroke="#d29b00"/><text x="475" y="56" text-anchor="middle" class="t">Evacuation dispatcher</text><text x="475" y="74" text-anchor="middle">urgency, routes, boarding</text><text x="475" y="90" text-anchor="middle">energy reserve</text>
<rect x="400" y="150" width="150" height="70" rx="8" fill="#fff6da" stroke="#d29b00"/><text x="475" y="176" text-anchor="middle" class="t">Power planner</text><text x="475" y="194" text-anchor="middle">pre-position, ration,</text><text x="475" y="210" text-anchor="middle">rebalance, solar relay</text>
<rect x="590" y="90" width="120" height="70" rx="8" fill="#eaf6ee" stroke="#2f7d4f"/><text x="650" y="116" text-anchor="middle" class="t">Field ops</text><text x="650" y="134" text-anchor="middle">driver app / SMS,</text><text x="650" y="150" text-anchor="middle">control room</text>
<path d="M160,49 C190,49 190,115 213,118" fill="none" stroke="#333" marker-end="url(#a)"/><path d="M160,124 L213,124" fill="none" stroke="#333" marker-end="url(#a)"/>
<path d="M355,112 C380,100 380,70 398,66" fill="none" stroke="#333" marker-end="url(#a)"/><path d="M355,136 C380,150 380,180 398,184" fill="none" stroke="#333" marker-end="url(#a)"/>
<path d="M160,199 C300,240 330,60 398,58" fill="none" stroke="#999" stroke-dasharray="4 3" marker-end="url(#a)"/>
<path d="M550,66 C575,70 575,110 588,115" fill="none" stroke="#333" marker-end="url(#a)"/><path d="M550,184 C575,180 575,140 588,136" fill="none" stroke="#333" marker-end="url(#a)"/>
<path d="M475,100 L475,148" fill="none" stroke="#d29b00" stroke-dasharray="4 3" marker-end="url(#a)"/><text x="482" y="128">shared battery budget</text>
</svg>`;

const tpl = fs.readFileSync(path.join(__dirname, 'submission.template.html'), 'utf8');
const vars = {
  pop: n0(pop), zonePop: n0(zonePop), need: n0(v.needTotal), needV: n0(v.needV), buses: P.buses, battery: P.batteryKWh,
  fleetMWh: (P.buses * P.batteryKWh / 1000).toFixed(1), reserve: p0(P.reserve), exportKW: P.exportKW, pv: n0(P.pvKWp),
  outage: P.outageHours, shelters: shelters.length, shelterCap: n0(shelters.reduce((a, s) => a + s.cap, 0)), sitesN,
  margin: Math.round(P.safetyMargin * 60), wade: Math.round(P.wadeLimit * 100),
  uEvac: p1(u.evacuated / u.needTotal), cEvac: p1(c.evacuated / c.needTotal), vEvac: p1(v.evacuated / v.needTotal),
  uV: p1(u.evacuatedV / u.needV), vV: p1(v.evacuatedV / v.needV),
  uLeft: n0(u.leftBehind), cLeft: n0(c.leftBehind), vLeft: n0(v.leftBehind), more: n0(v.evacuated - u.evacuated),
  uTrapped: u.busesStranded, uTrappedTxt: u.busesStranded === 1 ? '1 bus' : `${u.busesStranded} buses`, uTrappedP: n0(u.trapped),
  wUtTxt: robust.worse.usual.kpi.busesStranded === 1 ? '1 bus' : `${robust.worse.usual.kpi.busesStranded} buses`, uStorm: u.stormBusH.toFixed(1),
  vCov: p0(v.essCoverage), vMWh: (v.essSrv / 1000).toFixed(1), vDem: (v.essDem / 1000).toFixed(1), diesel: n0(v.dieselL), co2: (v.co2Kg / 1000).toFixed(1),
  hub: (v.hubKWh / 1000).toFixed(1),
  covShelter: p0(v.byType.shelter.srv / v.byType.shelter.dem), covHealth: p0(v.byType.health.srv / v.byType.health.dem),
  covWater: p0(v.byType.water.srv / v.byType.water.dem), covTel: p0(v.byType.telecom.srv / v.byType.telecom.dem),
  f0Cov: p0(f0.essCoverage), fdCov: p0(fd.essCoverage), fdCost: n0(f0.evacuated - fd.evacuated), fdCostPct: p1((f0.evacuated - fd.evacuated) / f0.needTotal),
  f7Cov: p0(front[front.length - 1].essCoverage), f7Cost: n0(f0.evacuated - front[front.length - 1].evacuated),
  wU: p1(robust.worse.usual.kpi.evacuated / u.needTotal), wUt: robust.worse.usual.kpi.busesStranded, wV: p1(robust.worse.voltark.kpi.evacuated / u.needTotal), wVt: robust.worse.voltark.kpi.busesStranded,
  sU: p1(robust.small.usual.kpi.evacuated / u.needTotal), sV: p1(robust.small.voltark.kpi.evacuated / u.needTotal), sVc: p0(robust.small.voltark.kpi.essCoverage),
  nU: p1(robust.fewer.usual.kpi.evacuated / u.needTotal), nV: p1(robust.fewer.voltark.kpi.evacuated / u.needTotal), nVc: p0(robust.fewer.voltark.kpi.essCoverage),
  noSolar: p0(robust.noSolar.essCoverage), longCov: p0(robust.long.essCoverage),
  costRows: costRows.map((r) => `<tr><td>${r[0]}</td><td class="n">${n0(r[1])} ${r[2]}</td><td class="n">${inr(r[3])}</td><td class="n">${inr(r[1] * r[3])}</td></tr>`).join(''),
  total: inr(total), totalUsd: usd(total), nonSolar: inr(nonSolar), nonSolarUsd: usd(nonSolar), solar: inr(solar), payback: (solar / solarSaving).toFixed(1),
  perResident: '₹' + n0(nonSolar / zonePop), perBus: inr(nonSolar / P.buses),
  cmp, frEvac, frPow, tlEvac, tlPow, arch,
};
const out = tpl.replace(/\{\{(\w+)\}\}/g, (m, k) => { if (!(k in vars)) throw new Error('missing ' + k); return String(vars[k]); });
fs.writeFileSync(path.join(__dirname, 'submission.html'), out);
console.log('wrote docs/submission.html');
