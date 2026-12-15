// Robustness and design analysis for VoltArk. Writes analysis.json and analysis-data.js (for the page).
// Run: node tools/analyze.js                (synthetic case-study city, about a minute)
//      node tools/analyze.js --city puri    (a VoltArk Atlas city; writes cities/puri-analysis.js, a few minutes)
'use strict';
const fs = require('fs');
const path = require('path');
const V0 = require('../engine.js');

const ci = process.argv.indexOf('--city');
const CITY = ci > 0 ? process.argv[ci + 1] : '';
if (CITY) V0.registerCity(require('../atlas.js').unpack(require(`../cities/${CITY}.js`)));
// every run below is on this city
const V = Object.assign({}, V0, {
  simulate: (p, k) => V0.simulate(Object.assign({ city: CITY }, p), k),
  compare: (p) => V0.compare(Object.assign({ city: CITY }, p)),
  ensemble: (p, st) => V0.ensemble(Object.assign({ city: CITY }, p), st),
});

const t0 = Date.now();
const galeCov = (r) => { let d = 0, s = 0; for (const x of r.series) if (x.t >= r.P.windStop && x.t < r.P.windResume) { d += x.essDemKW; s += x.essSrvKW || 0; } return d > 0 ? s / d : 0; };
const pick = (r) => { const k = r.kpi; return { evac: k.evacuated / k.needTotal, left: k.leftBehind, trapped: k.busesStranded, trappedP: k.trapped, storm: k.stormBusH, cov: k.essCoverage, gale: galeCov(r), limit: k.limit, need: k.needTotal }; };

// 1. Ensemble of 60 storms (Latin hypercube)
const storms = V.sampleStorms(60, 2027);
const ens = V.ensemble({}, storms);
const q = (arr, p) => { const a = [...arr].sort((x, y) => x - y); const i = (a.length - 1) * p; const lo = Math.floor(i), hi = Math.ceil(i); return a[lo] + (a[hi] - a[lo]) * (i - lo); };
const summary = {};
for (const k of Object.keys(V.STRATEGIES)) {
  const ev = ens.map((e) => e.r[k].evac), cov = ens.map((e) => e.r[k].cov), tr = ens.map((e) => e.r[k].trapped), st = ens.map((e) => e.r[k].storm);
  summary[k] = {
    evacMedian: q(ev, 0.5), evacP10: q(ev, 0.1), evacP90: q(ev, 0.9), evacMin: Math.min(...ev),
    covMedian: q(cov, 0.5), covP10: q(cov, 0.1), covP90: q(cov, 0.9), galeMedian: q(ens.map((e) => e.r[k].gale), 0.5),
    stormsWithTrapped: tr.filter((x) => x > 0).length, busesTrapped: tr.reduce((a, b) => a + b, 0), peopleTrapped: ens.reduce((a, e) => a + e.r[k].trappedP, 0),
    stormsWithGaleDriving: st.filter((x) => x > 0.05).length,
  };
}
const extra = ens.map((e) => e.r.voltark.evac * e.r.voltark.need - e.r.usual.evac * e.r.usual.need);
summary.voltarkVsUsual = { morePeopleMedian: q(extra, 0.5), morePeopleMin: Math.min(...extra), stormsBetter: extra.filter((x) => x > 0).length, stormsEqual: extra.filter((x) => x === 0).length, stormsWorse: extra.filter((x) => x < 0).length };
const gap = ens.map((e) => e.r.voltark.left - e.r.voltark.limit);
summary.voltarkGapToLimit = { median: q(gap, 0.5), p90: q(gap, 0.9) };
console.log('ensemble', ((Date.now() - t0) / 1000).toFixed(1), 's');

// 2. Fleet sizing
const fleet = [8, 12, 16, 20, 24, 32, 40].map((n) => ({ buses: n, usual: pick(V.simulate({ buses: n }, 'usual')), voltark: pick(V.simulate({ buses: n }, 'voltark')) }));
console.log('fleet', ((Date.now() - t0) / 1000).toFixed(1), 's');

// 3. Sensitivity of VoltArk to each input (low / high)
const base = pick(V.simulate({}, 'voltark'));
const SENS = [
  ['buses', 'Fleet size', 18, 30, (v) => `${v} buses`],
  ['batteryKWh', 'Battery per bus', 180, 320, (v) => `${v} kWh`],
  ['kwhPerKm', 'Energy use per km', 1.6, 1.0, (v) => `${v} kWh/km`],
  ['exportKW', 'Export power per bus', 25, 60, (v) => `${v} kW`],
  ['pvKWp', 'Depot solar', 600, 1800, (v) => `${v} kWp`],
  ['depotStoreKWh', 'Second-life bank per depot', 0, 2000, (v) => `${v} kWh`],
  ['shelterPackKWh', 'Second-life pack per shelter', 0, 300, (v) => `${v} kWh`],
  ['safetyMargin', 'Flood-clock margin', 0.25, 1.5, (v) => `${Math.round(v * 60)} min`],
  ['forecastError', 'Flood worse than forecast', 0.3, -0.1, (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%`],
  ['readyMid', 'Time until half are ready', 7.5, 4.5, (v) => `${v} h`],
  ['needShare', 'Residents needing a bus', 0.12, 0.08, (v) => `${Math.round(v * 100)}%`],
  ['outageHours', 'Blackout length', 96, 48, (v) => `${v} h`],
];
const sens = SENS.map(([k, label, lo, hi, f]) => {
  const a = pick(V.simulate({ [k]: lo }, 'voltark')), b = pick(V.simulate({ [k]: hi }, 'voltark'));
  return { k, label, lo: f(lo), hi: f(hi), evacLo: a.evac, evacHi: b.evac, covLo: a.cov, covHi: b.cov, galeLo: a.gale, galeHi: b.gale };
});
console.log('sensitivity', ((Date.now() - t0) / 1000).toFixed(1), 's');

// 4. Levers that add power without costing a single evacuee
const levers = [
  [CITY ? 'Default settings' : 'Case study', {}],
  ['No shelter packs', { shelterPackKWh: 0 }],
  ['No depot banks', { depotStoreKWh: 0 }],
  ['Buses and solar only', { shelterPackKWh: 0, depotStoreKWh: 0 }],
  ['Buses only', { pvKWp: 0, shelterPackKWh: 0, depotStoreKWh: 0 }],
  ['Double the solar', { pvKWp: 2400 }],
  ['320 kWh batteries', { batteryKWh: 320 }],
].map(([label, p], i) => { const r = V.simulate(p, 'voltark'); const k = r.kpi; return { label, base: i === 0, evac: k.evacuated / k.needTotal, cov: k.essCoverage, gale: galeCov(r) }; });

// 5. Storm presets
const presets = Object.entries(V.STORMS).map(([key, st]) => { const R = V.compare(st.p); return { key, label: st.label, usual: pick(R.usual), clock: pick(R.clock), voltark: pick(R.voltark) }; });
console.log('presets', ((Date.now() - t0) / 1000).toFixed(1), 's');

const out = { generated: 'node tools/analyze.js' + (CITY ? ' --city ' + CITY : ''), city: CITY, storms, ensemble: ens.map((e) => e.r), summary, fleet, base, sens, levers, presets };
if (CITY) {
  fs.writeFileSync(path.join(__dirname, '..', 'cities', `${CITY}-analysis.js`), `// Generated by node tools/analyze.js --city ${CITY}. Do not edit.\n`
    + `(function (root, data) { if (typeof module === 'object' && module.exports) module.exports = data; else (root.VOLTARK_ANALYSES = root.VOLTARK_ANALYSES || {})[data.city] = data; })(typeof self !== 'undefined' ? self : this, ${JSON.stringify(out)});\n`);
} else {
  fs.writeFileSync(path.join(__dirname, '..', 'analysis.json'), JSON.stringify(out));
  fs.writeFileSync(path.join(__dirname, '..', 'analysis-data.js'), '// Generated by node tools/analyze.js. Do not edit.\nwindow.VOLTARK_ANALYSIS = ' + JSON.stringify(out) + ';\n');
}
console.log(JSON.stringify(summary, null, 1));
console.log('levers', JSON.stringify(levers.map((l) => [l.label, (l.evac * 100).toFixed(1), (l.cov * 100).toFixed(1), (l.gale * 100).toFixed(0)])));
console.log('presets', JSON.stringify(presets.map((p) => [p.key, (p.usual.evac * 100).toFixed(1), p.usual.trapped, (p.voltark.evac * 100).toFixed(1), p.voltark.trapped, (p.voltark.cov * 100).toFixed(0), (p.voltark.gale * 100).toFixed(0), p.voltark.limit, p.voltark.left])));
console.log('fleet', JSON.stringify(fleet.map((f) => [f.buses, (f.usual.evac * 100).toFixed(1), (f.voltark.evac * 100).toFixed(1), (f.voltark.cov * 100).toFixed(0)])));
console.log('sens', JSON.stringify(sens.map((s) => [s.label, (s.evacLo * 100).toFixed(1), (s.evacHi * 100).toFixed(1), (s.covLo * 100).toFixed(0), (s.covHi * 100).toFixed(0)])));
console.log('total', ((Date.now() - t0) / 1000).toFixed(1), 's');
