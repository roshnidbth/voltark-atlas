'use strict';
const test = require('node:test');
const assert = require('node:assert');
const V = require('../engine.js');

const runs = V.compare({});

test('the synthetic city is connected and has people, shelters and sites', () => {
  const W = V.buildWorld({});
  const { nodes, adj } = W.city;
  const seen = new Set([0]); const q = [0];
  while (q.length) { const u = q.pop(); for (const { to } of adj[u]) if (!seen.has(to)) { seen.add(to); q.push(to); } }
  assert.strictEqual(seen.size, nodes.length);
  assert.ok(W.stops.length > 20);
  const cap = W.sites.filter((s) => s.type === 'shelter').reduce((a, s) => a + s.cap, 0);
  const need = W.stops.reduce((a, s) => a + s.need, 0);
  assert.ok(cap >= need, 'shelters can hold everyone who needs a bus');
  for (const t of ['shelter', 'health', 'water', 'telecom']) assert.ok(W.sites.some((s) => s.type === t), t);
});

test('sites and depots sit on ground the forecast keeps dry', () => {
  const W = V.buildWorld({});
  for (const s of W.sites) assert.ok(W.peakF[s.node] < 0.05, s.name);
  for (const d of W.depots) assert.ok(W.peakF[d.node] < 0.05, d.name);
});

test('the flood clock only closes roads as the water rises before landfall', () => {
  const W = V.buildWorld({});
  const P = W.P;
  let prev = 0;
  for (let t = 0; t <= P.windStop; t += 1) {
    let c = 0; for (const e of W.city.edges) if (V.closedNow(W, e.id, t)) c++;
    assert.ok(c >= prev, `closures fall at ${t} h`);
    prev = c;
  }
  assert.ok(prev > 0, 'some roads close before the winds');
});

test('people are conserved: evacuated + left behind = need', () => {
  for (const r of Object.values(runs)) {
    const k = r.kpi;
    assert.strictEqual(k.evacuated + k.leftBehind, k.needTotal, r.strat.key);
    assert.ok(k.evacuatedV <= k.needV);
    const occ = r.sites.filter((s) => s.type === 'shelter').reduce((a, s) => a + s.occ, 0);
    assert.strictEqual(occ, k.evacuated, 'everyone evacuated is in a shelter');
    for (const s of r.sites) if (s.type === 'shelter') assert.ok(s.occ <= s.cap, `${s.name} over capacity`);
  }
});

test('planned strategies never trap a bus or drive in the gale', () => {
  for (const k of ['clock', 'voltark']) {
    assert.strictEqual(runs[k].kpi.busesStranded, 0, k);
    assert.ok(runs[k].kpi.stormBusH < 0.5, k);
  }
});

test('VoltArk evacuates far more people than business as usual', () => {
  const u = runs.usual.kpi, v = runs.voltark.kpi;
  assert.ok(v.evacuated > u.evacuated + 1000);
  assert.ok(v.evacuatedV / v.needV > u.evacuatedV / u.needV);
});

test('only VoltArk powers sites, and it never serves more than was needed', () => {
  assert.strictEqual(runs.usual.kpi.essSrv, 0);
  assert.strictEqual(runs.clock.kpi.essSrv, 0);
  const v = runs.voltark.kpi;
  assert.ok(v.essCoverage > 0.4 && v.essCoverage <= 1);
  for (const s of runs.voltark.sites) assert.ok(s.essSrv <= s.essDem + 1e-6, s.name);
});

test('no bus ever runs flat or overcharges (the export floor leaves range to reach a charger)', () => {
  for (const r of Object.values(runs)) for (const f of r.frames) for (let j = 0; j < f.buses.length / 5; j++) {
    const soc = f.buses[j * 5 + 4];
    assert.ok(soc > 0.02, `${r.strat.key}: bus ${j} nearly flat at ${f.t} h`);
    assert.ok(soc <= 1 + 1e-6);
  }
});

test('the reserve dial trades evacuees for power', () => {
  const fr = V.frontier({}, [0, 0.35, 0.7]);
  assert.ok(fr[0].evacuated >= fr[2].evacuated);
  assert.ok(fr[2].essCoverage > fr[0].essCoverage);
});

test('a worse-than-forecast flood still traps no VoltArk bus', () => {
  const r = V.simulate({ forecastError: 0.25 }, 'voltark');
  assert.strictEqual(r.kpi.busesStranded, 0);
});

test('runs are deterministic', () => {
  const a = V.simulate({}, 'voltark').kpi, b = V.simulate({}, 'voltark').kpi;
  assert.deepStrictEqual(a, b);
});

test('every kWh is accounted for: bus batteries and shelter packs balance', () => {
  for (const r of Object.values(runs)) {
    const L = r.kpi.ledger;
    const inn = L.start + L.grid + L.solar + L.bank;
    const out = L.driveEvac + L.driveRelay + L.delivered + L.losses + L.end;
    assert.ok(Math.abs(inn - out) < 0.01, `${r.strat.key}: ${inn} in, ${out} out`);
    const K = L.packs, eff = V.DEFAULTS.storeEff;
    assert.ok(Math.abs(K.start + K.fromBuses * eff - K.served / eff - K.end) < 0.01, `${r.strat.key} packs`);
    assert.ok(L.busEss + L.toPacks <= L.delivered + 1e-6);
  }
});

test('nobody beats the physical limit: people left behind are never fewer than those no safe plan could reach', () => {
  for (const r of Object.values(runs)) assert.ok(r.kpi.leftBehind >= r.kpi.limit, `${r.strat.key}: ${r.kpi.leftBehind} < ${r.kpi.limit}`);
});

test('lives first: VoltArk evacuates exactly as many people as the flood clock alone, and traps no bus in any storm preset', () => {
  for (const [k, st] of Object.entries(V.STORMS)) {
    const R = V.compare(st.p);
    assert.strictEqual(R.voltark.kpi.evacuated, R.clock.kpi.evacuated, k);
    assert.strictEqual(R.voltark.kpi.busesStranded, 0, k);
    assert.ok(R.voltark.kpi.stormBusH < 0.05, k);
    assert.ok(R.voltark.kpi.evacuated > R.usual.kpi.evacuated, k);
  }
});

test('gauges reveal a worse flood and the planner re-checks every route on a worse flood clock', () => {
  const r = V.simulate({ forecastError: 0.3 }, 'voltark');
  assert.ok(r.kpi.floodLevel >= 1.3, String(r.kpi.floodLevel));
  assert.strictEqual(r.kpi.busesStranded, 0);
  assert.ok(r.events.some((e) => e.text.startsWith('Gauges read')));
});

test('shelter packs light the gale night without costing an evacuee', () => {
  const withPacks = runs.voltark, without = V.simulate({ shelterPackKWh: 0 }, 'voltark');
  const gale = (r) => { let d = 0, s = 0; for (const x of r.series) if (x.t >= r.P.windStop && x.t < r.P.windResume) { d += x.essDemKW; s += x.essSrvKW || 0; } return s / d; };
  assert.strictEqual(withPacks.kpi.evacuated, without.kpi.evacuated);
  assert.ok(gale(withPacks) > gale(without) + 0.3, `${gale(withPacks)} vs ${gale(without)}`);
  assert.ok(withPacks.kpi.essCoverage > without.kpi.essCoverage);
});

test('storm samples are reproducible', () => {
  assert.deepStrictEqual(V.sampleStorms(5, 11), V.sampleStorms(5, 11));
  assert.notDeepStrictEqual(V.sampleStorms(5, 11), V.sampleStorms(5, 12));
});
