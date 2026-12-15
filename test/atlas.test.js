// Tests for VoltArk Atlas: the open-data pipeline (atlas.js) and the engine on real cities.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const V = require('../engine.js');
const Atlas = require('../atlas.js');

// A small made-up place on the equator, about 3.3 km x 2.2 km: sea to the south, a dune ridge,
// low ground behind it, a grid of streets with a road over the dune to the beach, a hospital, a school,
// a bus station and a bus route that must be ignored.
const BBOX = [0, 0, 0.02, 0.03];
const way = (id, nodes, tags) => ({ type: 'way', id, nodes: nodes.map((n) => n[0]), geometry: nodes.map((n) => ({ lat: n[1], lon: n[2] })), tags });
function fixture() {
  const LAT = [0.010, 0.0125, 0.015, 0.0175], LON = [0.004, 0.008, 0.012, 0.016, 0.020, 0.024, 0.028];
  const X = (i, j) => [1000 + i * 10 + j, LAT[i], LON[j]];
  const streets = [];
  LAT.forEach((_, i) => streets.push(way(10 + i, LON.map((__, j) => X(i, j)), { highway: 'residential' })));
  LON.forEach((_, j) => streets.push(way(20 + j, LAT.map((__, i) => X(i, j)), { highway: j === 3 ? 'secondary' : 'residential' })));
  const elements = [
    way(1, [[1, 0.005, -0.001], [2, 0.005, 0.031]], { natural: 'coastline' }), // walking east: land (left) to the north
    ...streets,
    way(3, [[2001, 0.006, 0.016], [2002, 0.008, 0.016], X(0, 3)], { highway: 'secondary', name: 'Beach road' }),
    { type: 'node', id: 900, lat: 0.016, lon: 0.012, tags: { amenity: 'hospital', name: 'District Hospital' } },
    { type: 'way', id: 901, center: { lat: 0.013, lon: 0.02 }, tags: { amenity: 'school', name: 'Town School' } },
    { type: 'relation', id: 902, center: { lat: 0.012, lon: 0.01 }, tags: { type: 'route', route: 'bus', name: 'Bus 1: Beach - Bus Stand' } },
    { type: 'node', id: 903, lat: 0.017, lon: 0.022, tags: { amenity: 'bus_station', name: 'Town Bus Station' } },
    { type: 'node', id: 904, lat: 0.019, lon: 0.028, tags: { place: 'town', name: 'Testpur', population: '12000' } },
  ];
  // ground: 1 m everywhere, with a 6 m dune ridge from 0.007 to 0.009 degrees north
  const grid = Atlas.makeGrid(BBOX, 100);
  const z = new Float32Array(grid.n);
  for (let i = 0; i < grid.n; i++) {
    const lat = grid.proj.lat((Math.floor(i / grid.W) + 0.5) * grid.cell);
    z[i] = lat < 0.005 ? -2 : lat >= 0.007 && lat < 0.009 ? 6 : 1;
  }
  return { osm: { elements, withMinor: true, osmTime: 'test' }, dem: { z, source: 'test' } };
}

test('atlas: facilities are classified, and bus routes, stops and gazebos are not', () => {
  assert.deepStrictEqual(Atlas.classifyPOI({ type: 'route', route: 'bus', name: 'Bus 52: Lighthouse - Bus Stand' }), []);
  assert.deepStrictEqual(Atlas.classifyPOI({ highway: 'bus_stop', name: 'Main Bus Stand' }), []);
  assert.deepStrictEqual(Atlas.classifyPOI({ amenity: 'shelter', shelter_type: 'gazebo' }), []);
  const h = Atlas.classifyPOI({ amenity: 'hospital', name: 'District Headquarter Hospital' });
  assert.strictEqual(h[0][0], 'health'); assert.ok(h[0][1] >= 6);
  assert.strictEqual(Atlas.classifyPOI({ name: 'Multipurpose Cyclone Shelter' })[0][0], 'shelter');
  assert.strictEqual(Atlas.classifyPOI({ amenity: 'bus_station', name: 'Puri Bus Station' })[0][0], 'depot');
});

test('atlas: way pieces of a multipolygon join into one closed ring', () => {
  const a = [0, 0, 10, 0, 10, 10], b = [10, 10, 0, 10, 0, 0];
  const rings = Atlas.assembleRings([a, b]);
  assert.strictEqual(rings.length, 1);
  const r = rings[0]; assert.strictEqual(r[0], r[r.length - 2]); assert.strictEqual(r[1], r[r.length - 1]);
});

test('atlas: the pipeline puts the sea on the water side of the coastline and builds a connected street network', () => {
  const { osm, dem } = fixture();
  const built = Atlas.build({ id: 'testpur', name: 'Testpur', bbox: BBOX }, osm, dem);
  const roundTrip = JSON.parse(JSON.stringify(built)); // presets are stored as JSON
  const c = Atlas.unpack(roundTrip);
  const G = c.grid;
  const at = (lat, lon) => Math.floor(c.proj.y(lat) / G.cell) * G.W + Math.floor(c.proj.x(lon) / G.cell);
  assert.strictEqual(G.cls[at(0.002, 0.015)], Atlas.CLS.SEA, 'south of the coastline is sea');
  assert.strictEqual(G.cls[at(0.015, 0.015)], Atlas.CLS.LAND, 'north of it is land');
  assert.ok(c.nodes.length >= 3 && c.edges.length >= 2);
  const seen = new Set([0]); const q = [0];
  while (q.length) { const u = q.pop(); for (const { to } of c.adj[u]) if (!seen.has(to)) { seen.add(to); q.push(to); } }
  assert.strictEqual(seen.size, c.nodes.length, 'every junction is reachable');
  assert.strictEqual(built.population, 12000, 'population from the OpenStreetMap town node');
  assert.strictEqual(c.nodes.reduce((a, n) => a + n.pop, 0) > 11900, true);
  const types = c.pois.map((p) => p.type).sort();
  assert.deepStrictEqual(types, ['depot', 'health', 'shelter']);
  for (const e of c.edges) assert.ok(Math.abs(e.len - e.cum[e.cum.length - 1]) < 1e-6 && e.len > 0);
});

test('atlas: water only reaches ground it can flow to: the dune ridge keeps low ground behind it dry', () => {
  const { osm, dem } = fixture();
  const c = Atlas.unpack(Atlas.build({ id: 'testpur', name: 'Testpur', bbox: BBOX }, osm, dem));
  V.registerCity(c);
  const W = V.buildWorld({ city: 'testpur', surgePeak: 2.5, riverPeak: 0, pondPeak: 0 });
  const G = c.grid;
  const at = (lat, lon) => Math.floor(c.proj.y(lat) / G.cell) * G.W + Math.floor(c.proj.x(lon) / G.cell);
  const d0 = V.floodGrid(W, 0, true);
  assert.ok(d0.every((v) => v === 0), 'dry before the storm');
  const d = V.floodGrid(W, W.P.landfall, true);
  assert.ok(d[at(0.006, 0.015)] > 0.5, 'the strip in front of the dune floods');
  assert.strictEqual(d[at(0.015, 0.015)], 0, 'low ground behind the dune stays dry');
  for (const k of Object.keys(V.STRATEGIES)) {
    const r = V.simulate({ city: 'testpur', surgePeak: 2.5 }, k);
    assert.strictEqual(r.kpi.evacuated + r.kpi.leftBehind, r.kpi.needTotal, k);
  }
});

test('atlas: the shared 60-storm analysis (Node and the page worker) runs to completion on a built city', () => {
  const Core = require('../analysis-core.js');
  const { osm, dem } = fixture();
  V.registerCity(Atlas.unpack(Atlas.build({ id: 'testpur', name: 'Testpur', bbox: BBOX }, osm, dem)));
  let last = null;
  const a = Core.analyze(V, 'testpur', (p) => { last = p; });
  assert.strictEqual(last.done, last.total, 'progress reaches the total');
  assert.strictEqual(a.ensemble.length, 60);
  assert.strictEqual(a.summary.voltark.stormsWithTrapped, 0, 'VoltArk traps no bus in any of the 60 storms');
  assert.strictEqual(a.levers[0].base, true);
});

const PURI = path.join(__dirname, '..', 'cities', 'puri.js');
test('real city (Puri): people are conserved, energy balances, and the planned strategies trap no bus', { skip: !fs.existsSync(PURI) }, () => {
  V.registerCity(Atlas.unpack(require(PURI)));
  const W = V.buildWorld({ city: 'puri' });
  assert.ok(V.floodGrid(W, 0, true).every((v) => v === 0), 'no flood before the storm');
  for (const s of W.sites) assert.ok(s.src === 'osm' || s.src === 'assumed', s.name);
  const runs = V.compare({ city: 'puri' });
  for (const r of Object.values(runs)) {
    const k = r.kpi, L = k.ledger;
    assert.strictEqual(k.evacuated + k.leftBehind, k.needTotal, r.strat.key);
    assert.ok(k.leftBehind >= k.limit, `${r.strat.key} beats the physical limit`);
    const inn = L.start + L.grid + L.solar + L.bank, out = L.driveEvac + L.driveRelay + L.delivered + L.losses + L.end;
    assert.ok(Math.abs(inn - out) < 0.01, `${r.strat.key}: ${inn} in, ${out} out`);
  }
  for (const k of ['clock', 'voltark']) { assert.strictEqual(runs[k].kpi.busesStranded, 0, k); assert.ok(runs[k].kpi.stormBusH < 0.05, k); }
  assert.strictEqual(runs.voltark.kpi.evacuated, runs.clock.kpi.evacuated, 'lives first: power costs no evacuee');
  assert.ok(runs.voltark.kpi.essCoverage > 0.4);
});
