#!/usr/bin/env node
/*
 * Builds a preset city from open data and writes cities/<id>.js.
 *   node tools/build-city.js puri            (uses .cache/ if the downloads are already there)
 *   node tools/build-city.js puri --refresh  (downloads again)
 * Map data © OpenStreetMap contributors (ODbL). Terrain: AWS Terrain Tiles.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const Atlas = require('../atlas.js');
const { decodePNG } = require('./png.js');

async function main() {
  const id = process.argv[2] || 'puri';
  const refresh = process.argv.includes('--refresh');
  const spec = Atlas.PRESETS[id];
  if (!spec) throw new Error(`No preset "${id}". Presets: ${Object.keys(Atlas.PRESETS).join(', ')}`);
  const root = path.join(__dirname, '..');
  const cache = path.join(root, '.cache');
  fs.mkdirSync(cache, { recursive: true });
  fs.mkdirSync(path.join(root, 'cities'), { recursive: true });
  const say = (m) => console.log('  ' + m);
  const t0 = Date.now();

  const osmFile = path.join(cache, `${id}-osm.json`);
  let osm;
  if (!refresh && fs.existsSync(osmFile)) { osm = JSON.parse(fs.readFileSync(osmFile, 'utf8')); say(`OpenStreetMap: cached (${osm.elements.length} features, data of ${osm.osmTime})`); }
  else { osm = await Atlas.fetchOSM(spec.bbox, { progress: say }); fs.writeFileSync(osmFile, JSON.stringify(osm)); say(`OpenStreetMap: ${osm.elements.length} features`); }

  const G = Atlas.makeGrid(spec.bbox, spec.cell || 100);
  const demFile = path.join(cache, `${id}-dem-${G.W}x${G.H}.json`);
  let dem;
  if (!refresh && fs.existsSync(demFile)) { const j = JSON.parse(fs.readFileSync(demFile, 'utf8')); dem = { z: Float32Array.from(j.z), source: j.source }; say(`Terrain: cached (${dem.source})`); }
  else {
    dem = await Atlas.fetchTerrain(G, { decodePNG, progress: say }).catch((e) => { say(`terrain tiles failed: ${e.message}; using Open-Meteo`); return Atlas.fetchOpenMeteo(G, { progress: say }); });
    fs.writeFileSync(demFile, JSON.stringify({ z: Array.from(dem.z, (v) => Math.round(v * 100) / 100), source: dem.source }));
  }

  const city = Atlas.build(spec, osm, dem, { progress: say });
  const body = JSON.stringify(city);
  const js = `/* ${spec.name} for VoltArk Atlas, built by tools/build-city.js. Map data © OpenStreetMap contributors (ODbL 1.0). Terrain: ${city.sources.dem}. */\n`
    + `(function (root, data) { if (typeof module === 'object' && module.exports) module.exports = data; else (root.VOLTARK_CITIES = root.VOLTARK_CITIES || {})[data.id] = data; })(typeof self !== 'undefined' ? self : this, ${body});\n`;
  const out = path.join(root, 'cities', `${id}.js`);
  fs.writeFileSync(out, js);

  const u = Atlas.unpack(city);
  const counts = {}; for (const p of u.pois) counts[p.type] = (counts[p.type] || 0) + 1;
  const sea = u.grid.cls.reduce((a, v) => a + (v === 1 ? 1 : 0), 0) / u.grid.n;
  console.log(`${spec.name}: ${u.nodes.length} nodes, ${u.edges.length} edges, grid ${u.grid.W}x${u.grid.H} @ ${u.grid.cell} m, sea ${(100 * sea).toFixed(1)}%, river ${u.hasRiver}, cluster ${city.sources.cluster} m`);
  console.log(`  population ${city.population} (${city.popNote}); facilities ${JSON.stringify(counts)}`);
  console.log(`  wrote ${path.relative(root, out)} (${(js.length / 1024).toFixed(0)} KB) in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

main().catch((e) => { console.error(e); process.exit(1); });
