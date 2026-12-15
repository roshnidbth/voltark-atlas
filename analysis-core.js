/*
 * VoltArk robustness and design analysis: 60 storms, fleet sizes, sensitivities, levers and storm presets.
 * Shared by tools/analyze.js (Node, for the preset cities) and analysis-worker.js (the page, for cities built live).
 * Zero dependencies. Runs in the browser and workers (self.VoltArkAnalysis) and in Node (require).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VoltArkAnalysis = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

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
  const FLEET = [8, 12, 16, 20, 24, 32, 40];
  const N_STORMS = 60;
  // full simulations, for progress reports
  const TOTAL = N_STORMS * 3 + FLEET.length * 2 + 1 + SENS.length * 2 + 7 + 4 * 3;

  // V0: the engine (window.VoltArk or require('../engine.js')); city: '' for the synthetic city or a registered city id.
  // progress({ done, total, step }) is called after each block of simulations.
  function analyze(V0, city, progress) {
    const say = progress || (() => {});
    let done = 0;
    const tick = (n, step) => { done += n; say({ done, total: TOTAL, step }); };
    const V = Object.assign({}, V0, {
      simulate: (p, k) => V0.simulate(Object.assign({ city }, p), k),
      compare: (p) => V0.compare(Object.assign({ city }, p)),
    });
    const galeCov = (r) => { let d = 0, s = 0; for (const x of r.series) if (x.t >= r.P.windStop && x.t < r.P.windResume) { d += x.essDemKW; s += x.essSrvKW || 0; } return d > 0 ? s / d : 0; };
    const pick = (r) => { const k = r.kpi; return { evac: k.evacuated / k.needTotal, left: k.leftBehind, trapped: k.busesStranded, trappedP: k.trapped, storm: k.stormBusH, cov: k.essCoverage, gale: galeCov(r), limit: k.limit, need: k.needTotal }; };
    const q = (arr, p) => { const a = [...arr].sort((x, y) => x - y); const i = (a.length - 1) * p; const lo = Math.floor(i), hi = Math.ceil(i); return a[lo] + (a[hi] - a[lo]) * (i - lo); };

    // 1. Ensemble of 60 storms (Latin hypercube), one storm at a time so progress can be reported
    const storms = V0.sampleStorms(N_STORMS, 2027);
    const ens = [];
    for (const st of storms) { ens.push(V0.ensemble({ city }, [st])[0]); tick(3, 'storms'); }
    const summary = {};
    for (const k of Object.keys(V0.STRATEGIES)) {
      const ev = ens.map((e) => e.r[k].evac), cov = ens.map((e) => e.r[k].cov), tr = ens.map((e) => e.r[k].trapped), stH = ens.map((e) => e.r[k].storm);
      summary[k] = {
        evacMedian: q(ev, 0.5), evacP10: q(ev, 0.1), evacP90: q(ev, 0.9), evacMin: Math.min(...ev),
        covMedian: q(cov, 0.5), covP10: q(cov, 0.1), covP90: q(cov, 0.9), galeMedian: q(ens.map((e) => e.r[k].gale), 0.5),
        stormsWithTrapped: tr.filter((x) => x > 0).length, busesTrapped: tr.reduce((a, b) => a + b, 0), peopleTrapped: ens.reduce((a, e) => a + e.r[k].trappedP, 0),
        stormsWithGaleDriving: stH.filter((x) => x > 0.05).length,
      };
    }
    const extra = ens.map((e) => e.r.voltark.evac * e.r.voltark.need - e.r.usual.evac * e.r.usual.need);
    summary.voltarkVsUsual = { morePeopleMedian: q(extra, 0.5), morePeopleMin: Math.min(...extra), stormsBetter: extra.filter((x) => x > 0).length, stormsEqual: extra.filter((x) => x === 0).length, stormsWorse: extra.filter((x) => x < 0).length };
    const gap = ens.map((e) => e.r.voltark.left - e.r.voltark.limit);
    summary.voltarkGapToLimit = { median: q(gap, 0.5), p90: q(gap, 0.9) };

    // 2. Fleet sizing
    const fleet = FLEET.map((n) => { const f = { buses: n, usual: pick(V.simulate({ buses: n }, 'usual')), voltark: pick(V.simulate({ buses: n }, 'voltark')) }; tick(2, 'fleet'); return f; });

    // 3. Sensitivity of VoltArk to each input (low / high)
    const base = pick(V.simulate({}, 'voltark')); tick(1, 'sensitivity');
    const sens = SENS.map(([k, label, lo, hi, f]) => {
      const a = pick(V.simulate({ [k]: lo }, 'voltark')), b = pick(V.simulate({ [k]: hi }, 'voltark'));
      tick(2, 'sensitivity');
      return { k, label, lo: f(lo), hi: f(hi), evacLo: a.evac, evacHi: b.evac, covLo: a.cov, covHi: b.cov, galeLo: a.gale, galeHi: b.gale };
    });

    // 4. Levers that add power without costing a single evacuee
    const levers = [
      [city ? 'Default settings' : 'Case study', {}],
      ['No shelter packs', { shelterPackKWh: 0 }],
      ['No depot banks', { depotStoreKWh: 0 }],
      ['Buses and solar only', { shelterPackKWh: 0, depotStoreKWh: 0 }],
      ['Buses only', { pvKWp: 0, shelterPackKWh: 0, depotStoreKWh: 0 }],
      ['Double the solar', { pvKWp: 2400 }],
      ['320 kWh batteries', { batteryKWh: 320 }],
    ].map(([label, p], i) => { const r = V.simulate(p, 'voltark'); const k = r.kpi; tick(1, 'levers'); return { label, base: i === 0, evac: k.evacuated / k.needTotal, cov: k.essCoverage, gale: galeCov(r) }; });

    // 5. Storm presets
    const presets = Object.entries(V0.STORMS).map(([key, st]) => { const R = V.compare(st.p); tick(3, 'presets'); return { key, label: st.label, usual: pick(R.usual), clock: pick(R.clock), voltark: pick(R.voltark) }; });

    return { city, storms, ensemble: ens.map((e) => e.r), summary, fleet, base, sens, levers, presets };
  }

  return { analyze, TOTAL };
}));
