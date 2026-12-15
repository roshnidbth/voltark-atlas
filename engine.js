/*
 * VoltArk simulation engine.
 * One fleet of battery-electric buses, two jobs: evacuate people without cars
 * before a cyclone (racing a forecast "flood clock"), then park at shelters and
 * critical sites and power them from their batteries while the grid is down.
 *
 * Zero dependencies. Runs in the browser (window.VoltArk) and in Node (require).
 * All times are hours after the evacuation order; distances are metres.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VoltArk = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DT = 1 / 60;   // simulation step: 1 minute
  const FS = 1 / 12;   // flood-field resolution: 5 minutes
  const REC = 1 / 12;  // animation frame interval: 5 minutes
  const SERIES = 0.25; // chart series interval: 15 minutes

  const DEFAULTS = {
    seed: 7,
    city: '',               // '' = the synthetic case-study city; otherwise the id of a registered VoltArk Atlas city
    groundCorrection: 0,    // m added to Atlas ground heights (negative: SRTM reads tree tops and roofs)
    surgeReach: 4000,       // m, Atlas cities: inland distance over which the surge falls to 37% (coastDecay is the synthetic city's)
    gridW: 18, gridH: 12, spacing: 450,
    // timeline
    startClock: 6,          // evacuation order at 06:00, day 1
    horizon: 96,
    landfall: 22,
    windStop: 18,           // buses must be parked before gale-force winds
    windResume: 27,
    gridFail: 16,           // utility switches the grid off ahead of landfall
    outageHours: 72,
    // hazard (screening-level model: swap in a hydraulic model's output in practice)
    surgePeak: 3.8, surgeRise: 6, surgeFall: 7, coastDecay: 1400,
    riverPeak: 2.6, riverPeakTime: 34, riverRise: 10, riverFall: 16,
    pondPeak: 0.7, pondStart: 9, pondPeakTime: 24, pondFall: 14,
    wadeLimit: 0.30,        // m, deepest water a bus may drive through
    forecastError: 0,       // the real flood is (1 + error) x the forecast
    safetyMargin: 0.75,     // h, the planner leaves a road this long before its forecast closure
    assimilate: true,       // planners rescale the flood clock when tide and river gauges run above the forecast
    // people
    needShare: 0.10,        // residents of the evacuation zone who need a bus
    vulnerableShare: 0.18,  // of those: older people, wheelchair users, people with disabilities
    readyMid: 6, readySpread: 1.8,
    boardSec: 3, boardSecVuln: 35,
    // fleet
    buses: 24, busCapacity: 70, batteryKWh: 250, kwhPerKm: 1.25, startSoC: 0.9,
    socFloor: 0.10, exportKW: 40, chargerKW: 60, depotChargers: 10, mobilise: 1.5,
    // VoltArk policy
    reserve: 0,             // hard reserve held back for shelter power; 0 = lives first (evacuation may use every kWh)
    // solar relay hub
    pvKWp: 1200, pvDerate: 0.62, hubChargers: 6,
    depotStoreKWh: 1000,    // second-life battery bank at each depot (retired bus packs), full when the grid goes off
    shelterPackKWh: 150,    // one retired bus pack at each shelter, full when the grid goes off; carries the gale night
    shelterPackKW: 20,      // its inverter rating
    packChargeAbove: 0.5,   // a bus tops up the pack only while it holds more than this share of a full battery
    storeKW: 300, storeEff: 0.92,
    inverterEff: 0.93,
    // comparison
    dieselLPerKWh: 0.30, co2PerL: 2.68,
  };

  const SITE_TYPES = {
    shelter: { label: 'Cyclone shelter', weight: 3, backupH: 0 },
    health: { label: 'Health centre', weight: 6, essKW: 16, fullKW: 24, backupH: 8 },
    water: { label: 'Water pumping station', weight: 4, essKW: 22, fullKW: 30, backupH: 0 },
    telecom: { label: 'Telecom tower', weight: 5, essKW: 3.5, fullKW: 4.5, backupH: 4 },
  };

  const STRATEGIES = {
    usual: {
      key: 'usual', label: 'Business as usual',
      blurb: 'Nearest stop first. Drivers avoid water they can see. Buses go back to the depot afterwards; shelters wait for diesel.',
      plan: false, power: false, reserve: 0,
    },
    clock: {
      key: 'clock', label: 'Flood clock only',
      blurb: 'VoltArk dispatching (stops that flood first are served first, routes checked against the flood forecast) but no power role.',
      plan: true, power: false, reserve: 0,
    },
    voltark: {
      key: 'voltark', label: 'VoltArk',
      blurb: 'Lives first: flood-clock evacuation may use every kWh it needs. A retired bus battery at each shelter carries the gale night; then buses recharge from depot solar and banks and power whichever site is darkest.',
      plan: true, power: true, reserve: null, // null: use P.reserve
    },
  };

  const ST = { WAIT: 0, MOVE: 1, BOARD: 2, UNLOAD: 3, CHARGE: 4, POWER: 5, HUB: 6, PARK: 7, STRANDED: 8 };

  // ---------- helpers ----------
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const smooth = (a, b, x) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
  const gauss = (q) => Math.exp(-(q * q));

  function Heap() { this.k = []; this.v = []; }
  Heap.prototype.size = function () { return this.k.length; };
  Heap.prototype.push = function (key, val) {
    const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  };
  Heap.prototype.pop = function () {
    const k = this.k, v = this.v; const top = v[0];
    const lk = k.pop(), lv = v.pop(); const n = k.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1; if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= lk) break;
        k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = lk; v[i] = lv;
    }
    return top;
  };

  // ---------- real cities (VoltArk Atlas, see atlas.js) ----------
  const CITIES = {};
  function registerCity(city) { CITIES[city.id] = city; worldCache = null; designCache = null; }
  function cityOf(P) {
    if (!P.city) return null;
    const c = CITIES[P.city];
    if (!c) throw new Error(`City "${P.city}" is not loaded`);
    return c;
  }

  // ---------- city ----------
  function smoothNoise(W, H, rng) {
    let a = new Float64Array(W * H).map(() => rng() - 0.5);
    for (let pass = 0; pass < 3; pass++) {
      const b = new Float64Array(W * H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        let s = 0, c = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const X = x + dx, Y = y + dy;
          if (X >= 0 && X < W && Y >= 0 && Y < H) { s += a[Y * W + X]; c++; }
        }
        b[y * W + x] = s / c;
      }
      a = b;
    }
    let lo = Infinity, hi = -Infinity; for (const v of a) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    return a.map((v) => (v - lo) / (hi - lo || 1) - 0.5);
  }

  function buildCity(P) {
    const real = cityOf(P);
    if (real) return real;
    const rng = mulberry32(P.seed);
    const W = P.gridW, H = P.gridH, S = P.spacing;
    const widthM = (W - 1) * S, heightM = (H - 1) * S;
    const coastY = (x) => heightM + 250 - 260 * Math.sin(x / 1700 + 0.6);
    const riverX = (y) => widthM * 0.56 + 520 * Math.sin(y / 1000 + 1.1);
    const noise = smoothNoise(W, H, rng);
    const nodes = [];
    for (let gy = 0; gy < H; gy++) for (let gx = 0; gx < W; gx++) {
      let x = gx * S + (rng() - 0.5) * S * 0.25;
      const y = gy * S + (rng() - 0.5) * S * 0.25;
      const rx = riverX(y);
      if (Math.abs(x - rx) < 230) x = rx + (x < rx ? -230 : 230); // keep junctions out of the channel
      const dc = Math.max(0, coastY(x) - y);
      const dr = Math.abs(x - rx);
      const base = 0.7 + 0.00135 * dc;
      const valley = -1.9 * gauss(dr / 450);
      const z = Math.max(0.25, base + valley + 0.9 * noise[nodes.length]);
      nodes.push({ id: nodes.length, gx, gy, x, y, dc, dr, base, z, side: x < rx ? 0 : 1 });
    }
    // low spots collect rain water
    for (const n of nodes) {
      let s = 0, c = 0;
      for (const m of nodes) if (Math.abs(m.gx - n.gx) <= 1 && Math.abs(m.gy - n.gy) <= 1 && m !== n) { s += m.z; c++; }
      n.low = clamp((s / c - n.z) / 0.6, 0, 1) * 0.6 + (n.z < 1.6 ? 0.45 : 0);
    }
    const edges = [];
    const adj = nodes.map(() => []);
    const dropped = [];
    const add = (a, b, kind) => {
      const A = nodes[a], B = nodes[b];
      const e = { id: edges.length, a, b, kind, len: Math.hypot(A.x - B.x, A.y - B.y), bridge: A.side !== B.side };
      edges.push(e); adj[a].push({ e: e.id, to: b }); adj[b].push({ e: e.id, to: a });
    };
    for (let gy = 0; gy < H; gy++) for (let gx = 0; gx < W; gx++) {
      const i = gy * W + gx;
      const cand = [];
      if (gx + 1 < W) cand.push([i, i + 1, gy % 4 === 1, true]);
      if (gy + 1 < H) cand.push([i, i + W, gx % 5 === 2, false]);
      for (const [a, b, arterial, horiz] of cand) {
        const crosses = nodes[a].side !== nodes[b].side;
        if (crosses && !(horiz && gy % 3 === 1)) continue; // river crossings only at bridges
        if (!arterial && !crosses && rng() < 0.1) { dropped.push([a, b]); continue; }
        add(a, b, arterial || crosses ? 'arterial' : 'local');
      }
    }
    // make sure the network is connected
    for (;;) {
      const seen = new Uint8Array(nodes.length); const q = [0]; seen[0] = 1;
      while (q.length) { const u = q.pop(); for (const { to } of adj[u]) if (!seen[to]) { seen[to] = 1; q.push(to); } }
      if (seen.every((v) => v)) break;
      const fix = dropped.findIndex(([a, b]) => seen[a] !== seen[b]);
      if (fix < 0) break;
      const [a, b] = dropped.splice(fix, 1)[0]; add(a, b, 'local');
    }
    return { nodes, edges, adj, widthM, heightM, coastY, riverX, W, H, S };
  }

  // ---------- flood ----------
  function hazards(P, t, mult) {
    const surge = mult * P.surgePeak * gauss((t - P.landfall) / (t < P.landfall ? P.surgeRise : P.surgeFall));
    const river = mult * P.riverPeak * gauss((t - P.riverPeakTime) / (t < P.riverPeakTime ? P.riverRise : P.riverFall));
    let pond = 0;
    if (t > P.pondStart) {
      pond = t < P.pondPeakTime
        ? Math.pow(Math.sin(Math.PI / 2 * (t - P.pondStart) / (P.pondPeakTime - P.pondStart)), 2)
        : Math.exp(-(t - P.pondPeakTime) / P.pondFall);
    }
    return [surge, river, mult * P.pondPeak * pond];
  }

  function nodeDepth(P, n, hz) {
    const coastal = hz[0] * Math.exp(-n.dc / P.coastDecay) - n.z;
    const riverSurface = n.base - 1.9 + hz[1] * Math.exp(-n.dr / 1600);
    const fluvial = riverSurface - n.z;
    return Math.max(0, coastal, fluvial) + hz[2] * n.low;
  }

  // Real cities: a connected bathtub on the 100 m Atlas raster. Surge spreads inland from the sea, falling off with
  // distance from the coast; the river rises from its channel. Water only reaches ground it can flow to, so dunes and
  // embankments hold it back. Rain ponds in local hollows. Ground heights can be shifted by P.groundCorrection.
  const workspaces = new WeakMap();
  function workspace(G) {
    let ws = workspaces.get(G);
    if (!ws) { ws = { q: new Int32Array(G.n), mark: new Uint32Array(G.n), stamp: 0, decay: new Map() }; workspaces.set(G, ws); }
    return ws;
  }
  function decayFor(G, ws, key, dist, scale) {
    let a = ws.decay.get(key);
    if (!a) { a = new Float32Array(G.n); for (let i = 0; i < G.n; i++) a[i] = Math.exp(-dist[i] / scale); ws.decay.set(key, a); }
    return a;
  }
  // Connected spread from seed cells: water at `base + rise * dec` reaches every cell joined to a seed through cells
  // lower than that level. Calls hit(j, level) for each land cell reached.
  function spread(G, ws, ground, seeds, base, rise, dec, hit) {
    const n = G.n, W = G.W, cls = G.cls, q = ws.q, mark = ws.mark;
    const stamp = ++ws.stamp; let h = 0, t = 0;
    for (let k = 0; k < seeds.length; k++) { const i = seeds[k]; mark[i] = stamp; q[t++] = i; }
    while (h < t) {
      const i = q[h++], x = i % W;
      for (let d = 0; d < 4; d++) {
        const j = d === 0 ? (x > 0 ? i - 1 : -1) : d === 1 ? (x < W - 1 ? i + 1 : -1) : d === 2 ? i - W : i + W;
        if (j < 0 || j >= n || mark[j] === stamp) continue;
        const level = (base ? base[j] : 0) + rise * dec[j];
        if (level <= ground[j]) continue;
        mark[j] = stamp; q[t++] = j;
        if (cls[j] === 0) hit(j, level);
      }
    }
  }
  // Ground the flood is measured from: height + correction, raised to the normal water level where low ground is
  // joined to the sea or the river in fair weather (radar heights read wetlands and banks too low). Only the rise counts.
  function groundFor(G, ws, P) {
    const corr = P.groundCorrection || 0, key = 'ground' + corr;
    let g = ws.decay.get(key);
    if (g) return g;
    g = new Float32Array(G.n);
    for (let i = 0; i < G.n; i++) g[i] = G.cls[i] === 0 ? G.z[i] + corr : G.z[i];
    const zero = new Float32Array(G.n);
    spread(G, ws, g, G.seaIdx, null, 0, zero, (j) => { if (g[j] < 0) g[j] = 0; });
    if (G.riverIdx.length) spread(G, ws, g, G.riverIdx, G.zr, 0, zero, (j, level) => { if (level > g[j]) g[j] = level; });
    ws.decay.set(key, g);
    return g;
  }
  function gridDepth(P, G, hz, out, ws, noPond) {
    const cls = G.cls, ground = groundFor(G, ws, P);
    out.fill(0);
    const hit = (j, level) => { if (level - ground[j] > out[j]) out[j] = level - ground[j]; };
    if (hz[0] > 0.02 && G.seaIdx.length) spread(G, ws, ground, G.seaIdx, null, hz[0], decayFor(G, ws, 'c' + P.surgeReach, G.dc, P.surgeReach), hit);
    if (hz[1] > 0.02 && G.riverIdx.length) spread(G, ws, ground, G.riverIdx, G.zr, hz[1], decayFor(G, ws, 'r', G.dr, 1600), hit);
    if (hz[2] > 0 && !noPond) { const low = G.low, p = hz[2]; for (let i = 0; i < G.n; i++) if (cls[i] === 0) out[i] += p * low[i]; }
    return out;
  }
  function atlasFlood(P, city, mult, noPond) {
    const G = city.grid, ws = workspace(G);
    const steps = Math.floor(P.horizon / FS) + 1;
    const N = city.nodes.length, E = city.edges.length;
    const depth = new Float32Array(N * steps), closed = new Uint8Array(E * steps);
    const cd = new Float32Array(G.n);
    for (let s = 0; s < steps; s++) {
      const hz = hazards(P, s * FS, mult);
      if (hz[0] <= 0.02 && hz[1] <= 0.02 && (hz[2] <= 0 || noPond)) continue; // dry
      gridDepth(P, G, hz, cd, ws, noPond);
      for (let i = 0; i < N; i++) depth[i * steps + s] = cd[city.nodes[i].cell];
      for (let e = 0; e < E; e++) {
        const ed = city.edges[e]; let m = Math.max(depth[ed.a * steps + s], depth[ed.b * steps + s]);
        const cs = ed.cells;
        for (let k = 0; k < cs.length && m <= P.wadeLimit; k++) if (cd[cs[k]] > m) m = cd[cs[k]];
        if (m > P.wadeLimit) closed[e * steps + s] = 1;
      }
    }
    return { steps, depth, closed };
  }
  // Flood depth on every raster cell at time t (actual flood, or the forecast with actual === false), for maps.
  function floodGrid(W, t, actual) {
    const city = W.city; if (!city.atlas) return null;
    const mult = actual === false ? 1 : 1 + (W.P.forecastError || 0);
    const s = clamp(Math.floor(t / FS), 0, W.steps - 1);
    const key = s + ':' + mult;
    if (W.__fg && W.__fg.key === key) return W.__fg.out;
    const out = new Float32Array(city.grid.n);
    gridDepth(W.P, city.grid, hazards(W.P, s * FS, mult), out, workspace(city.grid));
    W.__fg = { key, out };
    return out;
  }

  function buildFlood(P, city, mult) {
    if (city.atlas) return atlasFlood(P, city, mult);
    const steps = Math.floor(P.horizon / FS) + 1;
    const N = city.nodes.length, E = city.edges.length;
    const depth = new Float32Array(N * steps);
    for (let s = 0; s < steps; s++) {
      const hz = hazards(P, s * FS, mult);
      for (let i = 0; i < N; i++) depth[i * steps + s] = nodeDepth(P, city.nodes[i], hz);
    }
    const closed = new Uint8Array(E * steps);
    for (let e = 0; e < E; e++) {
      const { a, b } = city.edges[e];
      for (let s = 0; s < steps; s++) {
        if (Math.max(depth[a * steps + s], depth[b * steps + s]) > P.wadeLimit) closed[e * steps + s] = 1;
      }
    }
    return { steps, depth, closed };
  }

  // ---------- world (city + hazards + people + sites) ----------
  function farthestPick(cands, k, taken, rng) {
    const out = [];
    const pool = cands.filter((n) => !taken.has(n.id));
    if (!pool.length) return out;
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const anchors = [...taken].map((id) => pool[0].__nodes[id]);
    let first = pool[Math.floor(rng() * pool.length)];
    if (anchors.length) first = pool.reduce((best, n) => (Math.min(...anchors.map((a) => dist(a, n))) > Math.min(...anchors.map((a) => dist(a, best))) ? n : best), pool[0]);
    out.push(first); taken.add(first.id);
    while (out.length < k) {
      let best = null, bd = -1;
      for (const n of pool) {
        if (taken.has(n.id)) continue;
        let d = Infinity;
        for (const id of taken) d = Math.min(d, dist(n, pool[0].__nodes[id]));
        if (d > bd) { bd = d; best = n; }
      }
      if (!best) break;
      out.push(best); taken.add(best.id);
    }
    return out;
  }

  // Shelters, depots and critical sites are fixed infrastructure: they are placed on ground the
  // design storm keeps dry, and stay put whatever storm is simulated.
  let designCache = null;
  function designPeak(P) {
    const key = [P.city || '', P.groundCorrection || 0, P.surgeReach, P.seed, P.gridW, P.gridH, P.spacing].join('|');
    if (designCache && designCache.key === key) return designCache.peak;
    const Pd = Object.assign({}, DEFAULTS, { seed: P.seed, gridW: P.gridW, gridH: P.gridH, spacing: P.spacing, city: P.city || '', groundCorrection: P.groundCorrection || 0, surgeReach: P.surgeReach });
    const city = buildCity(Pd); const f = buildFlood(Pd, city, 1);
    const N = city.nodes.length, peak = new Float32Array(N);
    for (let i = 0; i < N; i++) for (let k = 0; k < f.steps; k++) { const d = f.depth[i * f.steps + k]; if (d > peak[i]) peak[i] = d; }
    designCache = { key, peak };
    return peak;
  }

  const WORLD_KEYS = ['city', 'groundCorrection', 'surgeReach', 'seed', 'gridW', 'gridH', 'spacing', 'horizon', 'landfall', 'surgePeak', 'surgeRise', 'surgeFall', 'coastDecay',
    'riverPeak', 'riverPeakTime', 'riverRise', 'riverFall', 'pondPeak', 'pondStart', 'pondPeakTime', 'pondFall', 'wadeLimit',
    'forecastError', 'needShare', 'vulnerableShare'];
  let worldCache = null;

  function buildWorld(P0) {
    const P = Object.assign({}, DEFAULTS, P0);
    const key = WORLD_KEYS.map((k) => P[k]).join('|');
    if (worldCache && worldCache.key === key) return worldCache.W;
    const rng = mulberry32(P.seed * 9973 + 17);
    const city = buildCity(P);
    const fc = buildFlood(P, city, 1);
    const ac = P.forecastError === 0 ? fc : buildFlood(P, city, 1 + P.forecastError);
    const steps = fc.steps;
    const N = city.nodes.length;
    for (const n of city.nodes) n.__nodes = city.nodes;
    // forecast peak depth and first closure per node
    const peakF = new Float32Array(N), cutF = new Float64Array(N).fill(Infinity), peakA = new Float32Array(N), cutA = new Float64Array(N).fill(Infinity);
    for (let i = 0; i < N; i++) {
      for (let s = 0; s < steps; s++) {
        const d = fc.depth[i * steps + s];
        if (d > peakF[i]) peakF[i] = d;
        if (d > P.wadeLimit && cutF[i] === Infinity) cutF[i] = s * FS;
        const da = ac.depth[i * steps + s]; if (da > peakA[i]) peakA[i] = da;
        if (da > P.wadeLimit && cutA[i] === Infinity) cutA[i] = s * FS;
      }
    }
    // sites on ground the design storm keeps dry
    const dPeak = designPeak(P);
    const { sites, depots, stops, siteAt } = city.atlas ? placeAtlas(P, city, dPeak, peakF, rng) : placeSynthetic(P, city, dPeak, peakF, rng);
    return finishWorld(P, key, city, fc, ac, steps, peakF, peakA, cutF, cutA, sites, siteAt, stops, depots);
  }

  // Real city: depots at mapped bus stations, shelters at mapped cyclone shelters, schools and public buildings,
  // health centres, water works and telecom masts from OpenStreetMap, all on ground the design storm keeps dry.
  // Where the map has too few, the gap is filled with clearly labelled assumed sites.
  function placeAtlas(P, city, dPeak, peakF, rng) {
    const nodes = city.nodes;
    // dry: ground the design storm keeps dry; where too little is, the driest fifth of the city
    const sortedPeak = Array.from(dPeak).sort((a, b) => a - b);
    const dryLimit = Math.max(0.05, sortedPeak[Math.floor(sortedPeak.length * 0.2)]);
    const dry = (id) => dPeak[id] <= dryLimit;
    const taken = new Set();
    const dist = (a, b) => Math.hypot(nodes[a].x - nodes[b].x, nodes[a].y - nodes[b].y);
    const ofType = (type) => city.pois.filter((p) => p.type === type).sort((a, b) => b.score - a.score || a.node - b.node);
    const pick = (cands, k, gap) => {
      const out = [];
      for (const c of cands) {
        if (out.length >= k) break;
        if (taken.has(c.node) || !dry(c.node) || out.some((o) => dist(o.node, c.node) < gap)) continue;
        out.push(c); taken.add(c.node);
      }
      return out;
    };
    // depots: mapped bus stations at least 1.5 km apart, else inland junctions on main roads
    const dep = pick(ofType('depot'), 2, 1500).map((c) => ({ node: c.node, name: c.name || 'Bus station', src: 'osm' }));
    if (dep.length < 2) {
      const main = new Set(); for (const e of city.edges) if (e.kind === 'arterial') { main.add(e.a); main.add(e.b); }
      let pool = nodes.filter((n) => dry(n.id) && !taken.has(n.id) && main.has(n.id));
      if (pool.length < 2) pool = nodes.filter((n) => dry(n.id) && !taken.has(n.id));
      if (pool.length < 2) pool = nodes.filter((n) => !taken.has(n.id));
      pool.sort((a, b) => b.dc - a.dc || a.id - b.id);
      const inland = pool.slice(0, Math.max(1, Math.ceil(pool.length / 3)));
      while (dep.length < 2 && inland.length) {
        const far = (n) => (dep.length ? Math.min(...dep.map((d) => dist(d.node, n.id))) : n.dc);
        const best = inland.reduce((b, n) => (far(n) > far(b) ? n : b), inland[0]);
        dep.push({ node: best.id, name: 'assumed site on a main road', src: 'assumed' }); taken.add(best.id);
        inland.splice(inland.indexOf(best), 1);
      }
    }
    const depots = dep.map((d, i) => ({ id: i, node: d.node, name: `Depot ${'AB'[i]} (${d.name})`, pvShare: 0.5, src: d.src }));
    const sites = [];
    const add = (type, c, src) => {
      const T = SITE_TYPES[type];
      sites.push({ id: sites.length, type, node: c.node, name: c.name || T.label, src, weight: T.weight, backupH: T.backupH, essKW: T.essKW || 0, fullKW: T.fullKW || 0 });
    };
    // ground the forecast surge or river floods (rain ponding alone does not force anyone out)
    const danger = atlasFlood(P, city, 1, true), dPk = new Float32Array(nodes.length);
    for (let i = 0; i < nodes.length; i++) for (let s = 0; s < danger.steps; s++) { const d = danger.depth[i * danger.steps + s]; if (d > dPk[i]) dPk[i] = d; }
    const inZone = (n) => dPk[n.id] > 0.2 || n.dc < 900 || (city.hasRiver && n.dr < 650);
    const K = 10;
    pick(ofType('shelter'), K, 500).forEach((c) => add('shelter', c, 'osm'));
    if (sites.length < K) {
      // assumed relief centres: dry junctions outside the zone, as close as possible to the people who will need them,
      // at least 900 m from any other shelter
      const people = nodes.filter((n) => inZone(n) && n.pop > 0);
      const cands = nodes.filter((n) => dry(n.id) && !taken.has(n.id) && !inZone(n)).map((n) => {
        let w = 0; for (const z of people) { const d = Math.hypot(z.x - n.x, z.y - n.y); if (d < 4000) w += z.pop * (1 - d / 4000); }
        return { n, w };
      }).sort((a, b) => b.w - a.w || a.n.id - b.n.id);
      for (const c of cands) {
        if (sites.length >= K) break;
        if (sites.some((s) => dist(s.node, c.n.id) < 900)) continue;
        add('shelter', { node: c.n.id, name: 'Relief centre (assumed)' }, 'assumed'); taken.add(c.n.id);
      }
      if (sites.length < K) farthestPick(nodes.filter((n) => dry(n.id)), K - sites.length, taken, rng).forEach((n) => add('shelter', { node: n.id, name: 'Relief centre (assumed)' }, 'assumed'));
    }
    sites.forEach((s, i) => { s.code = String.fromCharCode(65 + i); s.name = `Shelter ${s.code}: ${s.name}`; });
    pick(ofType('health'), 3, 400).forEach((c) => add('health', c, 'osm'));
    pick(ofType('water'), 3, 400).forEach((c) => add('water', c, 'osm'));
    pick(ofType('telecom'), 2, 400).forEach((c) => add('telecom', c, 'osm'));
    const siteAt = new Int32Array(nodes.length).fill(-1); sites.forEach((s) => { siteAt[s.node] = s.id; });
    // the evacuation zone: flooded ground plus 900 m of coast and 650 m of river bank, as for the synthetic city
    const zone = [];
    for (const n of nodes) {
      n.zone = inZone(n) && siteAt[n.id] < 0 && !taken.has(n.id);
      if (n.zone && n.pop > 0) zone.push(n);
    }
    // pick-up points: the most populous zone junctions at least 350 m apart; everyone else walks to the nearest one
    const GS = 350, cellKey = (x, y) => Math.floor(x / GS) * 100003 + Math.floor(y / GS);
    const grid = new Map(), points = [];
    const nearest = (n, within) => {
      let best = null, bd = within;
      const gx = Math.floor(n.x / GS), gy = Math.floor(n.y / GS);
      for (let r = 1; r <= 6 && !best; r++) {
        for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) for (const p of grid.get((gx + dx) * 100003 + gy + dy) || []) {
          const d = Math.hypot(p.x - n.x, p.y - n.y); if (d < bd) { bd = d; best = p; }
        }
        if (within <= GS) break;
      }
      return best;
    };
    for (const n of zone.slice().sort((a, b) => b.pop - a.pop || a.id - b.id)) {
      if (nearest(n, GS)) continue;
      points.push(n); const k = cellKey(n.x, n.y); (grid.get(k) || grid.set(k, []).get(k)).push(n);
    }
    // most lanes have no name in OpenStreetMap: a stop takes the nearest named street within 500 m
    const namedNodes = nodes.filter((n) => n.street);
    const streetNear = (p) => {
      if (p.street) return p.street;
      let best = '', bd = 500;
      for (const n of namedNodes) { const d = Math.hypot(n.x - p.x, n.y - p.y); if (d < bd) { bd = d; best = n.street; } }
      return best;
    };
    const people = new Map(points.map((p) => [p.id, 0]));
    for (const n of zone) { const p = nearest(n, Infinity); if (p) people.set(p.id, people.get(p.id) + n.pop); }
    const stops = [];
    for (const p of points) {
      const need = Math.round(people.get(p.id) * P.needShare); if (need < 1) continue;
      const needV = Math.round(need * P.vulnerableShare * (0.8 + 0.4 * rng()));
      const area = p.dc < 900 ? 'coast' : city.hasRiver && p.dr < 650 ? 'river' : 'lowland';
      stops.push({ id: stops.length, node: p.id, need, needV, area, street: streetNear(p) });
    }
    // shelter places: 30% more than the people who need a bus, shared evenly (real capacities can replace this)
    const needAll = stops.reduce((a, s) => a + s.need, 0), nSh = sites.filter((s) => s.type === 'shelter').length;
    const cap = Math.max(800, Math.ceil(needAll * 1.3 / Math.max(1, nSh) / 100) * 100);
    for (const s of sites) if (s.type === 'shelter') s.cap = cap;
    return { sites, depots, stops, siteAt };
  }

  function placeSynthetic(P, city, dPeak, peakF, rng) {
    const dry = city.nodes.filter((n) => dPeak[n.id] < 0.05);
    const taken = new Set();
    const depotA = dry.filter((n) => n.dc > 1500 && n.dc < 2300 && n.side === 0).sort((a, b) => Math.abs(a.x - city.widthM * 0.3) - Math.abs(b.x - city.widthM * 0.3))[0];
    const depotB = dry.filter((n) => n.dc > 3600 && n.side === 1 && n.dr > 900).sort((a, b) => Math.abs(a.x - city.widthM * 0.8) - Math.abs(b.x - city.widthM * 0.8))[0];
    taken.add(depotA.id); taken.add(depotB.id);
    const depots = [{ id: 0, node: depotA.id, name: 'Depot A', pvShare: 0.35 }, { id: 1, node: depotB.id, name: 'Depot B', pvShare: 0.65 }];
    const sites = [];
    const addSites = (type, list) => list.forEach((n, i) => {
      const T = SITE_TYPES[type];
      const s = { id: sites.length, type, node: n.id, name: `${T.label} ${i + 1}`, weight: T.weight, backupH: T.backupH, essKW: T.essKW || 0, fullKW: T.fullKW || 0 };
      if (type === 'shelter') { s.cap = 2800 + Math.floor(rng() * 14) * 100; s.name = `Shelter ${String.fromCharCode(65 + i)}`; }
      sites.push(s);
    });
    addSites('shelter', farthestPick(dry.filter((n) => n.dc > 2500 && n.dr > 800), 10, taken, rng));
    addSites('health', farthestPick(dry.filter((n) => n.dc > 1800 && n.dr > 800), 2, taken, rng));
    addSites('water', farthestPick(dry.filter((n) => n.dc > 1500 && n.dr > 700), 3, taken, rng));
    addSites('telecom', farthestPick(dry, 2, taken, rng));
    const siteAt = new Int32Array(city.nodes.length).fill(-1); sites.forEach((s) => { siteAt[s.node] = s.id; });
    // people: the official evacuation zone is where the forecast floods, plus coastal and river buffers
    const cx = city.widthM * 0.5, cy = city.heightM * 0.45;
    const stops = [];
    for (const n of city.nodes) {
      const pop = Math.round(1800 + 3200 * Math.exp(-n.dc / 1600) + 1400 * gauss(Math.hypot(n.x - cx, n.y - cy) / 2500) + 600 * rng());
      n.pop = pop;
      const inZone = (peakF[n.id] > 0.2 || n.dc < 900 || n.dr < 650) && siteAt[n.id] < 0 && !taken.has(n.id);
      n.zone = inZone;
      if (inZone) {
        const need = Math.round(pop * P.needShare);
        const needV = Math.round(need * P.vulnerableShare * (0.8 + 0.4 * rng()));
        const area = n.dc < 900 ? 'coast' : n.dr < 650 ? 'river' : 'lowland';
        stops.push({ id: stops.length, node: n.id, need, needV, area });
      }
    }
    return { sites, depots, stops, siteAt };
  }

  function finishWorld(P, key, city, fc, ac, steps, peakF, peakA, cutF, cutA, sites, siteAt, stops, depots) {
    const N = city.nodes.length;
    // static time to the nearest shelter (hours at free flow), for fast candidate scoring
    const nearShelterH = new Float64Array(N).fill(Infinity);
    {
      const h = new Heap();
      for (const s of sites) if (s.type === 'shelter') { nearShelterH[s.node] = 0; h.push(0, s.node); }
      const done = new Uint8Array(N);
      while (h.size()) {
        const u = h.pop(); if (done[u]) continue; done[u] = 1;
        for (const { e, to } of city.adj[u]) {
          const E = city.edges[e]; const t1 = nearShelterH[u] + E.len / 1000 / speedKmh(E.kind);
          if (t1 < nearShelterH[to]) { nearShelterH[to] = t1; h.push(t1, to); }
        }
      }
    }
    // gauges: the tide gauge sits at the coast, the river gauge on the bank nearest the channel
    const coastG = city.nodes.reduce((a, n) => (n.dc < a.dc ? n : a)).id;
    const gauges = { coast: coastG, river: city.atlas && !city.hasRiver ? coastG : city.nodes.reduce((a, n) => (n.dr < a.dr ? n : a)).id };
    const levels = new Map([[1, { fc, cutF }]]);
    const level = (m) => {
      if (!levels.has(m)) {
        const f = buildFlood(P, city, m); const cut = new Float64Array(N).fill(Infinity);
        for (let i = 0; i < N; i++) for (let k = 0; k < steps; k++) if (f.depth[i * steps + k] > P.wadeLimit) { cut[i] = k * FS; break; }
        levels.set(m, { fc: f, cutF: cut });
      }
      return levels.get(m);
    };
    const homeKm = new Float64Array(N).fill(Infinity);
    {
      const h = new Heap(); const done = new Uint8Array(N);
      for (const d of depots) { homeKm[d.node] = 0; h.push(0, d.node); }
      while (h.size()) {
        const u = h.pop(); if (done[u]) continue; done[u] = 1;
        for (const { e, to } of city.adj[u]) { const k = homeKm[u] + city.edges[e].len / 1000; if (k < homeKm[to]) { homeKm[to] = k; h.push(k, to); } }
      }
    }
    const W = { P, city, fc, ac, steps, peakF, peakA, cutF, cutA, sites, siteAt, stops, depots, nearShelterH, homeKm, gauges, level };
    worldCache = { key, W };
    return W;
  }

  // ---------- movement ----------
  function speedKmh(kind) { return kind === 'arterial' ? 32 : 20; }
  function condition(P, t) {
    let c = 1 - 0.3 * smooth(8, 16, t);              // rain
    if (t >= 2 && t < P.windStop) c *= 0.75;          // evacuation traffic
    if (t >= P.windResume) c *= 0.7;                  // debris after landfall
    return c;
  }
  function travelH(W, e, t) { const E = W.city.edges[e]; return E.len / 1000 / (speedKmh(E.kind) * condition(W.P, t)); }
  function stepOf(W, t) { return clamp(Math.floor(t / FS), 0, W.steps - 1); }
  function closedNow(W, e, t) { return W.ac.closed[e * W.steps + stepOf(W, t)] === 1; }
  function usable(W, e, t0, t1, plan, margin) {
    if (closedNow(W, e, t0)) return false;           // every driver avoids water they can see
    if (!plan) return true;
    const s0 = stepOf(W, t0), s1 = clamp(Math.ceil((t1 + margin) / FS), 0, W.steps - 1);
    const base = e * W.steps; const cf = W.fc.closed;
    for (let s = s0; s <= s1; s++) if (cf[base + s]) return false;
    return true;
  }

  // Earliest-arrival search from src at t0. plan=true also respects the forecast flood clock.
  function search(W, src, t0, plan, margin, stopAt) {
    const N = W.city.nodes.length;
    const arr = new Float64Array(N).fill(Infinity);
    const pe = new Int32Array(N).fill(-1);
    const done = new Uint8Array(N);
    const h = new Heap(); arr[src] = t0; h.push(t0, src);
    while (h.size()) {
      const u = h.pop(); if (done[u]) continue; done[u] = 1;
      if (stopAt && stopAt(u)) return { arr, pe, hit: u };
      const t = arr[u];
      for (const { e, to } of W.city.adj[u]) {
        if (done[to]) continue;
        const t1 = t + travelH(W, e, t);
        if (t1 >= arr[to] || !usable(W, e, t, t1, plan, margin)) continue;
        arr[to] = t1; pe[to] = e; h.push(t1, to);
      }
    }
    return { arr, pe, hit: -1 };
  }
  function pathTo(W, res, target) {
    const out = []; let v = target;
    while (v !== -1) {
      out.push({ n: v, t: res.arr[v], e: res.pe[v] });
      if (res.pe[v] === -1) break;
      const E = W.city.edges[res.pe[v]]; v = E.a === v ? E.b : E.a;
    }
    out.reverse();
    return out;
  }
  function pathKm(W, path) { let m = 0; for (let i = 1; i < path.length; i++) m += W.city.edges[path[i].e].len; return m / 1000; }

  // ---------- simulation ----------
  function readyShare(P, t) { return 1 / (1 + Math.exp(-(t - P.readyMid) / P.readySpread)); }
  function clockOf(P, t) { const h = P.startClock + t; return { day: Math.floor(h / 24) + 1, hour: h % 24 }; }
  function solarKW(P, t) {
    const { hour } = clockOf(P, t);
    if (hour < 6 || hour > 18) return 0;
    const cloud = t < P.landfall + 10 ? 0.25 : t < P.landfall + 34 ? 0.6 : 0.85;
    return P.pvKWp * P.pvDerate * Math.sin(Math.PI * (hour - 6) / 12) * cloud;
  }
  function siteDemand(P, s, t) {
    if (t < P.gridFail + s.backupH || t >= P.gridFail + P.outageHours) return [0, 0];
    if (s.type === 'shelter') {
      const occ = s.occ; if (occ <= 0) return [0, 0];
      const { hour } = clockOf(P, t); const night = hour < 6 || hour >= 18;
      const ess = 1.0 + 0.0015 * occ + (night ? 0.0025 : 0.0006) * occ; // medical, phone charging, lights
      return [ess, ess + 0.006 * occ];                                  // + fans
    }
    if (s.type === 'water') { // pumps fill the elevated tanks in two daily supply windows
      const { hour } = clockOf(P, t); const on = (hour >= 6 && hour < 9) || (hour >= 17 && hour < 20);
      return on ? [s.essKW, s.fullKW] : [0.5, 0.5];
    }
    return [s.essKW, s.fullKW];
  }

  function simulate(P0, stratKey) {
    const P = Object.assign({}, DEFAULTS, P0);
    const W = Object.assign({}, buildWorld(P), { P }); // timeline settings of this run, hazards of the cached world
    const strat = STRATEGIES[stratKey];
    const reserveShare = strat.reserve === null ? P.reserve : strat.reserve;
    const cap = P.busCapacity, full = P.batteryKWh, floorKWh = P.socFloor * full, reserveKWh = reserveShare * full;
    // On a real city a site can be far from both depots, so a powering bus keeps enough to drive back to one.
    const keepAt = (node) => (W.city.atlas ? Math.max(floorKWh, W.homeKm[node] * P.kwhPerKm * 1.25 + 2) : floorKWh);
    const margin = strat.plan ? P.safetyMargin : 0;
    const city = W.city;
    const stops = W.stops.map((s) => Object.assign({}, s, { boarded: 0, boardedV: 0, claimed: 0, trapped: 0 }));
    const sites = W.sites.map((s) => Object.assign({}, s, { occ: 0, reserved: 0, essDem: 0, essSrv: 0, fullDem: 0, fullSrv: 0, firstPower: Infinity }));
    const shelters = sites.filter((s) => s.type === 'shelter');
    const store = W.depots.map(() => P.depotStoreKWh);  // second-life bank state per depot
    const stopAt = new Int32Array(city.nodes.length).fill(-1); stops.forEach((s) => { stopAt[s.node] = s.id; });
    const buses = [];
    for (let i = 0; i < P.buses; i++) {
      const d = W.depots[i % W.depots.length];
      const n = city.nodes[d.node];
      buses.push({ id: i, node: d.node, x: n.x, y: n.y, home: d.id, soc: P.startSoC * full, state: ST.WAIT, path: null, k: 0, checked: false,
        purpose: '', target: -1, duty: -1, hub: -1, load: 0, loadV: 0, claim: 0, until: P.mobilise + (i % 4) * 0.25, site: -1, km: 0, evacKWh: 0, storm: 0, trapped: 0, done: false,
        trips: [], log: [] });
    }
    const K = { evacuated: 0, evacuatedV: 0, trapped: 0, trappedV: 0, stranded: 0, storm: 0, lastDrop: 0, busKm: 0, evacKWh: 0, hubKWh: 0, gridKWh: 0, solarKWh: 0,
      driveEvac: 0, driveRelay: 0, exportDraw: 0, deficit: 0, peakExportKW: 0, events: [] };
    K.startKWh = buses.reduce((a, b) => a + b.soc, 0);
    const pack = sites.map((s) => (strat.power && P.shelterPackKWh > 0 && s.type === 'shelter' ? P.shelterPackKWh : 0)); // part of the VoltArk kit
    K.packStart = pack.reduce((a, x) => a + x, 0); K.toPacks = 0; K.packOut = 0; K.busEss = 0;
    K.level = 1;
    const note = (b, t, kind, extra) => { if (b.log.length < 200) b.log.push(Object.assign({ t, kind }, extra)); };
    const frames = [], series = [];
    const log = (t, text) => { if (K.events.length < 400) K.events.push({ t, text }); };
    const needTotal = stops.reduce((a, s) => a + s.need, 0), needV = stops.reduce((a, s) => a + s.needV, 0);

    const gridUp = (t) => t < P.gridFail || t >= P.gridFail + P.outageHours;
    const moving = (t) => t < P.windStop || t >= P.windResume;
    const avail = (s, t) => Math.max(0, Math.floor(s.need * readyShare(P, t)) - s.boarded);
    const availV = (s, t) => Math.max(0, Math.floor(s.needV * readyShare(P, t)) - s.boardedV);
    const shelterRoom = (sh) => sh.cap - sh.occ - sh.reserved;
    const overflowRoom = (sh) => Math.floor(sh.cap * 1.25) - sh.occ - sh.reserved; // crowded, but nobody is turned away

    function go(b, path, purpose, target, t) {
      b.path = path; b.k = 0; b.checked = false; b.purpose = purpose; b.target = target; b.state = ST.MOVE;
      if (path.length <= 1) arrive(b, t);
    }
    function routeTo(b, node, t) {
      const res = search(W, b.node, t, strat.plan, margin, (u) => u === node);
      return res.hit === node ? pathTo(W, res, node) : null;
    }
    function routeToShelter(b, t, n) {
      const ok = (u) => { const s = W.siteAt[u]; return s >= 0 && sites[s].type === 'shelter' && shelterRoom(sites[s]) >= n; };
      const over = (u) => { const s = W.siteAt[u]; return s >= 0 && sites[s].type === 'shelter' && overflowRoom(sites[s]) >= n; };
      let res = search(W, b.node, t, strat.plan, margin, ok);
      if (res.hit < 0) res = search(W, b.node, t, strat.plan, margin, over);      // every shelter full: overflow
      if (res.hit < 0 && strat.plan) res = search(W, b.node, t, false, 0, over); // no safe route left: take any open road
      return res.hit >= 0 ? { path: pathTo(W, res, res.hit), site: W.siteAt[res.hit] } : null;
    }
    function goHome(b, t) {
      const d = W.depots[b.home];
      if (b.node === d.node) { b.state = gridUp(t) ? ST.CHARGE : ST.PARK; b.done = true; return; }
      const p = routeTo(b, d.node, t);
      if (p) go(b, p, 'depot', d.id, t); else { b.state = ST.PARK; b.done = true; }
    }
    function goCharge(b, t) {
      let best = null;
      for (const d of W.depots) { const p = routeTo(b, d.node, t); if (p && (!best || p[p.length - 1].t < best.p[best.p.length - 1].t)) best = { p, d }; }
      if (best) { go(b, best.p, 'charge', best.d.id, t); return true; }
      return false;
    }
    function siteNeedScore(s, t, self, usable) {
      const horizonH = Math.max(1, P.gridFail + P.outageHours - Math.max(t, P.gridFail + s.backupH));
      const [ess] = siteDemand(P, s, Math.max(t, P.gridFail + s.backupH) + 0.01);
      const essNow = s.type === 'shelter' ? 1.0 + 0.0028 * Math.max(s.occ + s.reserved, 300) : ess;
      const mine = buses.filter((x) => x.site === s.id && x !== self);
      const assigned = mine.reduce((a, x) => a + Math.max(0, x.soc - floorKWh), 0) + pack[s.id];
      const w = s.type === 'shelter' ? s.weight + 2 * (s.occ + s.reserved) / 3000 : s.weight;
      // every site gets its first bus before any site gets a second
      return w * Math.min(Math.max(0, essNow * horizonH - assigned), usable) / (1 + 2 * mine.length);
    }
    function goSite(b, t, latest) {
      const res = search(W, b.node, t, true, P.safetyMargin, null);
      let best = null, bs = 0;
      for (const s of sites) {
        const ta = res.arr[s.node]; if (!isFinite(ta) || ta > latest) continue;
        if (city.atlas && b.soc - pathKm(W, pathTo(W, res, s.node)) * P.kwhPerKm * 1.1 < keepAt(s.node) + 1) continue; // could not get home again
        const score = siteNeedScore(s, t, b, Math.max(1, b.soc - keepAt(s.node))) / (1 + 2 * (ta - t));
        if (score > bs) { bs = score; best = s; }
      }
      if (!best) {
        const here = W.siteAt[b.node];
        if (here >= 0) { b.site = here; b.state = ST.POWER; note(b, t, 'power', { site: here }); return true; }
        return false;
      }
      b.site = best.id;
      go(b, pathTo(W, res, best.node), 'site', best.id, t);
      return true;
    }

    const coveredBy = (s) => buses.filter((b) => b.site === s.id && b.state !== ST.STRANDED && (b.duty === -1) && b.soc > floorKWh + 0.05 * full).length
      + buses.filter((b) => b.duty === s.id).length;
    function prePosition(t) {
      const critical = sites.filter((s) => s.type !== 'shelter').sort((a, b2) => b2.weight - a.weight);
      for (const s of critical) {
        if (coveredBy(s) > 0) continue;
        const target = city.nodes[s.node];
        let best = null, bd = Infinity;
        for (const b of buses) {
          if (b.done || b.load > 0 || b.duty >= 0 || !b.idle || b.soc < floorKWh + 0.9 * reserveKWh + 20) continue; // lives first: only buses with no trip left
          if (!(b.state === ST.WAIT || b.state === ST.CHARGE)) continue;
          const n = city.nodes[b.node]; const d = Math.hypot(n.x - target.x, n.y - target.y);
          if (d < bd) { bd = d; best = b; }
        }
        if (best) { best.duty = s.id; if (best.state === ST.CHARGE) { best.state = ST.WAIT; best.until = t; } }
      }
    }
    function rebalance(t) {
      const dark = sites.filter((s) => siteDemand(P, s, t + 1)[0] > 0 && coveredBy(s) === 0)
        .sort((a, b2) => (b2.weight + (b2.occ || 0) / 1500) - (a.weight + (a.occ || 0) / 1500));
      for (const s of dark) {
        let best = null, bd = Infinity;
        for (const b of buses) {
          if (b.state !== ST.POWER || b.soc < 0.3 * full) continue;
          const host = sites[b.site]; if (!host || coveredBy(host) < 2) continue;
          const res = search(W, b.node, t, true, P.safetyMargin, (u) => u === s.node);
          if (res.hit !== s.node) continue;
          const d = res.arr[s.node] - t; if (d < bd) { bd = d; best = { b, res }; }
        }
        if (!best) continue;
        best.b.site = s.id; go(best.b, pathTo(W, best.res, s.node), 'site', s.id, t);
        log(t, `Bus ${best.b.id + 1} moved to ${s.name}`);
      }
    }

    function dispatchPlanned(b, t) {
      const tEnd = P.windStop - 0.3; // every trip must be finished 18 minutes before the gale
      const res = search(W, b.node, t, true, margin, null);
      const cands = [];
      for (const s of stops) {
        const ta = res.arr[s.node]; if (!isFinite(ta) || ta > tEnd) continue;
        const free = avail(s, ta) - s.claimed; if (free <= 0) continue;
        const n = Math.min(free, cap);
        const slack = Math.max(0.2, W.cutF[s.node] - ta);
        const urgency = 1 + 2.5 / slack;
        const value = n * (1 + 1.5 * s.needV / Math.max(1, s.need)) * urgency;
        const cost = (ta - t) + (n * P.boardSec) / 3600 + W.nearShelterH[s.node] / condition(P, ta) + 0.1;
        cands.push({ s, ta, n, score: value / cost });
      }
      cands.sort((a, b2) => b2.score - a.score);
      let energyBound = false;
      const budget = b.soc - floorKWh - reserveKWh;
      const fits = cands.filter((c) => {
        const est = ((c.ta - t) * 18 + W.nearShelterH[c.s.node] * 26 * 1.12) * P.kwhPerKm;
        if (est > budget) { energyBound = true; return false; }
        return true;
      });
      for (const c of fits.slice(0, 6)) {
        const nv = Math.min(availV(c.s, c.ta), c.n);
        const tb = c.ta + ((c.n - nv) * P.boardSec + nv * P.boardSecVuln) / 3600;
        const r2 = search(W, c.s.node, tb, true, margin, (u) => { const k = W.siteAt[u]; return k >= 0 && sites[k].type === 'shelter' && overflowRoom(sites[k]) >= c.n; });
        if (r2.hit < 0 || r2.arr[r2.hit] > tEnd) continue;
        const p1 = pathTo(W, res, c.s.node), p2 = pathTo(W, r2, r2.hit);
        const kwh = (pathKm(W, p1) + pathKm(W, p2) * 1.12) * P.kwhPerKm;
        if (b.soc - kwh < floorKWh + reserveKWh) { energyBound = true; continue; }
        c.s.claimed += c.n; b.claim = c.n; b.idle = false;
        go(b, p1, 'pickup', c.s.id, t);
        return;
      }
      const future = stops.some((s) => isFinite(res.arr[s.node]) && res.arr[s.node] < tEnd - 0.5 && s.need * readyShare(P, tEnd) - s.boarded - s.claimed >= 1);
      // nothing to do right now: top up while the grid is still on, otherwise wait for more people to be ready
      if (future && gridUp(t) && t < P.gridFail - 0.4 && b.soc < 0.95 * full && goCharge(b, t)) return;
      if (future && t < tEnd - 0.75 && !(energyBound && !fits.length)) { b.until = t + 1 / 6; b.idle = true; return; }
      endEvacuation(b, t);
    }

    function dispatchUsual(b, t) {
      const tEnd = P.windStop - 0.5;
      if (t >= tEnd) { goHome(b, t); return; }
      if (b.soc < floorKWh + 40 && gridUp(t)) { if (goCharge(b, t)) return; }
      const res = search(W, b.node, t, false, 0, null);
      let best = null, crowd = null;
      for (const s of stops) {
        const ta = res.arr[s.node]; if (!isFinite(ta)) continue;
        const free = avail(s, ta) - s.claimed; if (free <= 0) continue;
        const c = { s, ta, n: Math.min(free, cap) };
        if (free >= cap / 2 && (!best || ta < best.ta)) best = c;
        if (!crowd || free > crowd.n) crowd = c;
      }
      best = best || crowd;
      if (!best) {
        const future = stops.some((s) => s.need - s.boarded - s.claimed > 0);
        if (future) { b.until = t + 1 / 6; return; }
        goHome(b, t); return;
      }
      best.s.claimed += best.n; b.claim = best.n;
      go(b, pathTo(W, res, best.s.node), 'pickup', best.s.id, t);
    }

    function endEvacuation(b, t) {
      if (b.done) return;
      if (!strat.power) { goHome(b, t); return; }
      b.done = true;
      if (!goSite(b, t, P.windStop - 0.05)) b.state = ST.PARK;
    }

    function decide(b, t) {
      if (t < b.until || !moving(t)) return;
      if (t < P.windStop) {
        if (b.done) return;
        if (b.duty >= 0) {
          const s = sites[b.duty]; const res = search(W, b.node, t, true, P.safetyMargin, (u) => u === s.node);
          b.duty = -1;
          if (res.hit === s.node && res.arr[s.node] <= P.windStop - 0.05) {
            b.site = s.id; b.done = true; log(t, `Bus ${b.id + 1} pre-positioned to ${s.name}`);
            go(b, pathTo(W, res, s.node), 'site', s.id, t); return;
          }
        }
        if (strat.plan) dispatchPlanned(b, t); else dispatchUsual(b, t);
        return;
      }
      if (strat.power && !gridUp(t)) {
        if (b.soc <= keepAt(b.node) + 0.05 * full) {
          let best = null;
          for (const d of W.depots) { const p = routeTo(b, d.node, t); if (p && (!best || p[p.length - 1].t < best.p[best.p.length - 1].t)) best = { p, d }; }
          if (best) { b.site = -1; b.hub = best.d.id; go(b, best.p, 'hub', best.d.id, t); } else b.until = t + 0.5;
          return;
        }
        if (!goSite(b, t, t + 6)) b.until = t + 0.5;
        return;
      }
      if (city.atlas) { // real cities: depots can be far apart, so a bus finishes at the nearest depot its battery can reach
        b.done = true;
        if (W.depots.some((d) => d.node === b.node)) { b.state = gridUp(t) ? ST.CHARGE : ST.PARK; return; }
        let best = null;
        for (const d of W.depots) {
          const p = routeTo(b, d.node, t);
          if (p && pathKm(W, p) * P.kwhPerKm * 1.15 < b.soc - 1 && (!best || p[p.length - 1].t < best.p[best.p.length - 1].t)) best = { p, d };
        }
        if (best) go(b, best.p, 'depot', best.d.id, t); else b.state = ST.PARK;
        return;
      }
      if (!b.done || b.node !== W.depots[b.home].node) { b.done = true; goHome(b, t); }
    }

    function arrive(b, t) {
      const p = b.purpose;
      b.path = null;
      if (p === 'pickup') {
        const s = stops[b.target];
        s.claimed -= b.claim; b.claim = 0;
        const room = cap - b.load;
        const a = avail(s, t), av = availV(s, t);
        let nv, n;
        if (strat.plan) { nv = Math.min(av, room); n = Math.min(a, room); }
        else { n = Math.min(a, room); nv = a > 0 ? Math.min(av, Math.round(n * av / a)) : 0; }
        nv = Math.min(nv, n);
        s.boarded += n; s.boardedV += nv; b.load += n; b.loadV += nv;
        if (n > 0) b.trips.push({ stop: s.id, tPick: t, n, nv, shelter: -1, tLeave: null, tDrop: null });
        b.state = ST.BOARD; b.until = t + ((n - nv) * P.boardSec + nv * P.boardSecVuln) / 3600;
        return;
      }
      if (p === 'dropoff') {
        const sh = sites[b.target];
        sh.reserved -= b.load; sh.occ += b.load;
        K.evacuated += b.load; K.evacuatedV += b.loadV; K.lastDrop = t;
        const tr = b.trips[b.trips.length - 1]; if (tr && tr.tDrop === null) { tr.tDrop = t; tr.shelter = sh.id; }
        b.state = ST.UNLOAD; b.until = t + (4 * 60 + b.loadV * 20) / 3600; b.load = 0; b.loadV = 0;
        return;
      }
      if (p === 'depot') { b.state = gridUp(t) ? ST.CHARGE : ST.PARK; note(b, t, 'depot', { depot: b.target }); return; }
      if (p === 'charge') { b.state = ST.CHARGE; b.chargeUntil = t + 0.5; note(b, t, 'charge', { depot: b.target }); return; }
      if (p === 'site') { b.state = ST.POWER; note(b, t, 'power', { site: b.target }); return; }
      if (p === 'hub') { b.state = ST.HUB; b.hub = b.target; note(b, t, 'hub', { depot: b.target }); return; }
      b.state = ST.WAIT;
    }

    function afterBoard(b, t) {
      if (b.load === 0) { b.state = ST.WAIT; return; }
      const r = routeToShelter(b, t, b.load);
      const tr = b.trips[b.trips.length - 1];
      if (!r) {
        b.state = ST.STRANDED; K.trapped += b.load; K.trappedV += b.loadV; K.stranded++; b.trapped = b.load;
        if (tr) { tr.trapped = true; stops[tr.stop].trapped += b.load; }
        note(b, t, 'trapped', { n: b.load });
        log(t, `Bus ${b.id + 1} cut off with ${b.load} passenger${b.load === 1 ? '' : 's'}`);
        return;
      }
      sites[r.site].reserved += b.load;
      if (tr && tr.tLeave === null) { tr.tLeave = t; tr.shelter = r.site; }
      go(b, r.path, 'dropoff', r.site, t);
    }

    function replan(b, t) {
      const p = b.purpose;
      if (p === 'pickup') {
        const s = stops[b.target]; const path = routeTo(b, s.node, t);
        if (path) { go(b, path, p, b.target, t); return; }
        s.claimed -= b.claim; b.claim = 0; b.state = ST.WAIT; b.path = null;
        if (b.load > 0) afterBoard(b, t);
        return;
      }
      if (p === 'dropoff') {
        sites[b.target].reserved -= b.load;
        afterBoard(b, t);
        return;
      }
      const dest = p === 'site' ? sites[b.target].node : W.depots[b.target].node;
      const path = routeTo(b, dest, t);
      if (path) { go(b, path, p, b.target, t); return; }
      b.state = ST.WAIT; b.path = null; b.site = p === 'site' ? -1 : b.site;
    }

    function advance(b, t) {
      while (b.path && b.k + 1 < b.path.length) {
        const nx = b.path[b.k + 1];
        if (!b.checked) {
          const dep = Math.max(b.path[b.k].t, t - DT);
          if (closedNow(W, nx.e, dep)) { replan(b, dep); return; }
          b.checked = true;
        }
        if (nx.t > t) break;
        const E = city.edges[nx.e];
        const kwh = E.len / 1000 * P.kwhPerKm * (1 + 0.12 * b.load / cap);
        b.soc -= kwh; b.km += E.len / 1000;
        if (t < P.windResume) { b.evacKWh += kwh; K.driveEvac += kwh; } else K.driveRelay += kwh;
        b.k++; b.node = nx.n; b.checked = false;
        if (b.soc <= 0) {
          K.deficit -= b.soc; b.soc = 0; b.state = ST.STRANDED; K.stranded++; K.trapped += b.load; K.trappedV += b.loadV; b.trapped = b.load;
          const tr = b.trips[b.trips.length - 1]; if (tr && b.load > 0) { tr.trapped = true; stops[tr.stop].trapped += b.load; }
          log(t, `Bus ${b.id + 1} ran flat`); b.path = null; return;
        }
      }
      if (b.path && b.k === b.path.length - 1) arrive(b, t);
    }

    function position(b, t) {
      if (b.state === ST.MOVE && b.path && b.k + 1 < b.path.length) {
        const a = city.nodes[b.path[b.k].n], c = city.nodes[b.path[b.k + 1].n];
        const t0 = b.path[b.k].t, t1 = b.path[b.k + 1].t;
        const f = clamp((t - t0) / Math.max(1e-6, t1 - t0), 0, 1);
        if (city.atlas) return alongEdge(city.edges[b.path[b.k + 1].e], b.path[b.k].n, f);
        return [a.x + (c.x - a.x) * f, a.y + (c.y - a.y) * f];
      }
      const n = city.nodes[b.node]; return [n.x, n.y];
    }

    let nextRec = 0, nextSeries = 0;
    const steps = Math.round(P.horizon / DT);
    for (let i = 0; i <= steps; i++) {
      const t = i * DT;
      // buses
      for (const b of buses) {
        if (b.state === ST.STRANDED) continue;
        if (b.state === ST.MOVE) { advance(b, t); if (!moving(t) && b.state === ST.MOVE) { b.storm += DT; } }
        if (b.state === ST.BOARD && t >= b.until) afterBoard(b, t);
        if (b.state === ST.UNLOAD && t >= b.until) b.state = ST.WAIT;
        if (b.state === ST.CHARGE) {
          if (!gridUp(t)) b.state = b.purpose === 'charge' ? ST.WAIT : ST.PARK;
          else {
            const add = Math.min(P.chargerKW * DT * 0.95, full - b.soc); b.soc += add; K.gridKWh += add;
            if (b.purpose === 'charge' && (b.soc >= 0.95 * full || t >= b.chargeUntil)) { b.state = ST.WAIT; b.purpose = ''; }
          }
        }
        if (b.state === ST.WAIT) decide(b, t);
      }
      // solar hub charging (off-grid) for VoltArk buses
      for (const d of W.depots) {
        const atHub = buses.filter((b) => b.state === ST.HUB && b.hub === d.id);
        const up = gridUp(t);
        const pv = up ? 0 : solarKW(P, t) * d.pvShare;
        const bank = store[d.id] > 0.5 ? Math.min(P.storeKW, store[d.id] * P.storeEff / DT) : 0;
        let drawKW = 0;
        if (atHub.length) {
          const kw = up ? P.chargerKW * P.hubChargers : pv + bank;
          const active = atHub.sort((a, b2) => a.soc - b2.soc).slice(0, P.hubChargers);
          const each = Math.min(P.chargerKW, kw / active.length);
          let added = 0;
          for (const b of active) { const add = Math.min(each * DT * 0.95, full - b.soc); b.soc += add; added += add; }
          K.hubKWh += added; drawKW = added / 0.95 / DT;
          if (up) K.gridKWh += added;
          else {
            const fromPV = Math.min(pv, drawKW), fromBank = drawKW - fromPV;
            K.solarKWh += added * (drawKW > 0 ? fromPV / drawKW : 0); K.storeKWh = (K.storeKWh || 0) + added * (drawKW > 0 ? fromBank / drawKW : 0);
            store[d.id] = Math.max(0, store[d.id] - fromBank * DT / P.storeEff);
          }
        }
        if (!up && P.depotStoreKWh > 0) { // solar the buses cannot take tops up the bank
          const spare = Math.max(0, pv - drawKW);
          const room = P.depotStoreKWh - store[d.id];
          const inKWh = Math.min(spare, P.storeKW) * DT * P.storeEff;
          store[d.id] += Math.min(room, inKWh); K.bankInKWh = (K.bankInKWh || 0) + Math.min(room, inKWh);
        }
        if (!atHub.length) continue;
        const energyLeft = solarKW(P, t + 1) > 1 || store[d.id] > 20;
        for (const b of atHub) if (b.soc >= 0.7 * full || (!energyLeft && !up && b.soc > 0.3 * full) || up) { b.state = ST.WAIT; b.until = t; }
      }
      // shelters and critical sites
      let exportKW = 0;
      for (const s of sites) {
        s.litNow = 0;
        const [ess, fullKW] = siteDemand(P, s, t);
        if (ess <= 0) continue;
        if (W.ac.depth[s.node * W.steps + stepOf(W, t)] > 0.5) continue; // site itself flooded: out of service
        s.essDem += ess * DT; s.fullDem += fullKW * DT;
        const keep = keepAt(s.node);
        const here = buses.filter((b) => b.state === ST.POWER && b.site === s.id && b.soc > keep);
        const hasPack = strat.power && P.shelterPackKWh > 0 && s.type === 'shelter';
        if (!here.length && pack[s.id] < 0.5) continue;
        const busE = here.reduce((a, b) => a + b.soc - keep, 0);
        const stored = busE * P.inverterEff + pack[s.id] * P.storeEff;
        const leftH = P.gridFail + P.outageHours - t;
        const target = stored > ess * leftH * 1.1 ? fullKW : ess; // fans only from surplus energy
        const busCap = here.length * P.exportKW;
        const busServe = Math.min(busCap, target);
        // a bus with plenty of charge also tops up the shelter's own pack, so the lights stay on while it is away recharging
        const room = hasPack ? P.shelterPackKWh - pack[s.id] : 0;
        const packCharge = hasPack && room > 0.5 && busE > P.packChargeAbove * full * here.length ? Math.min(busCap - busServe, P.shelterPackKW, room / P.storeEff / DT) : 0;
        let need = (busServe + packCharge) * DT / P.inverterEff, drawn = 0;
        const list = here.sort((a, b2) => a.soc - b2.soc);
        for (let j = 0; j < list.length; j++) {
          const take = Math.min(need / (list.length - j), list[j].soc - keep);
          list[j].soc -= take; need -= take; drawn += take;
        }
        K.exportDraw += drawn;
        const gotBus = drawn * P.inverterEff / DT;
        const toLoad = Math.min(gotBus, busServe);
        const toPack = Math.max(0, gotBus - toLoad);
        if (toPack > 0) { pack[s.id] = Math.min(P.shelterPackKWh, pack[s.id] + toPack * DT * P.storeEff); K.toPacks += toPack * DT; }
        // the pack covers what the buses cannot
        let fromPack = 0;
        if (pack[s.id] > 0.01 && toLoad < target - 1e-9) {
          fromPack = Math.max(0, Math.min(P.shelterPackKW, target - toLoad, pack[s.id] * P.storeEff / DT));
          pack[s.id] -= fromPack * DT / P.storeEff; K.packOut += fromPack * DT;
        }
        const got = toLoad + fromPack;
        exportKW += got;
        K.busEss += Math.min(toLoad, ess) * DT;
        s.essSrv += Math.min(got, ess) * DT; s.fullSrv += Math.max(0, got) * DT;
        s.litNow = got > 0 ? (toLoad > 0 ? 1 : 2) : 0;
        if (got > 0 && s.firstPower === Infinity) s.firstPower = t;
      }
      if (exportKW > K.peakExportKW) K.peakExportKW = exportKW;
      // planners read the tide and river gauges every 15 minutes and rescale the flood clock if the water runs high
      if (strat.plan && P.assimilate && i % 15 === 0 && t < P.windStop) {
        const f = hazards(P, t, 1), a = hazards(P, t, 1 + P.forecastError);
        let ratio = 0;
        for (let c = 0; c < 3; c++) if (f[c] > 0.25) ratio = Math.max(ratio, a[c] / f[c]);
        const m = Math.min(1.5, Math.max(1, Math.ceil((ratio - 0.02) * 10) / 10));
        if (ratio > 0 && m > K.level) {
          const L = W.level(m); W.fc = L.fc; W.cutF = L.cutF; K.level = m;
          log(t, `Gauges read ${Math.round((ratio - 1) * 100)}% above forecast: every route re-checked on a ${Math.round((m - 1) * 100)}% worse flood clock`);
        }
      }
      // VoltArk: before the winds, send buses to the critical sites that have none
      if (strat.power && t >= P.windStop - 1.25 && t < P.windStop - 0.5 && i % 10 === 0) prePosition(t);
      // VoltArk: after the winds, every hour, move spare buses to sites left dark
      if (strat.power && t >= P.windResume && !gridUp(t) && i % 60 === 0) rebalance(t);
      // a powering bus that runs low heads for the solar hub once roads allow
      if (strat.power && i % 30 === 0 && moving(t) && !gridUp(t)) {
        for (const b of buses) if (b.state === ST.POWER && b.soc <= keepAt(b.node) + 0.03 * full) { b.state = ST.WAIT; b.until = t; decide(b, t); }
      }
      if (strat.power && t >= P.windResume && !gridUp(t)) {
        for (const b of buses) if (b.state === ST.PARK || b.state === ST.CHARGE) { b.state = ST.WAIT; b.until = t; }
      }
      if (t >= P.gridFail + P.outageHours) for (const b of buses) if (b.state === ST.POWER || b.state === ST.HUB) { b.state = ST.PARK; }
      if (t >= P.windStop && t - DT < P.windStop) {
        K.socAtWind = buses.reduce((a, b) => a + b.soc, 0) / buses.length / full;
        K.leftAtWind = stops.reduce((a, s) => a + (s.need - s.boarded), 0);
      }
      // record
      if (t >= nextRec - 1e-9) {
        nextRec += REC;
        const bb = new Float32Array(buses.length * 5);
        buses.forEach((b, j) => { const [x, y] = position(b, t); bb.set([x, y, b.state, b.load, b.soc / full], j * 5); });
        const waiting = new Int32Array(stops.length); stops.forEach((s, j) => { waiting[j] = s.need - s.boarded; });
        const lit = new Uint8Array(sites.length); sites.forEach((s, j) => { lit[j] = s.litNow || 0; }); // 1 bus, 2 shelter pack
        frames.push({ t, buses: bb, waiting, lit, occ: sites.map((s) => s.occ) });
      }
      if (t >= nextSeries - 1e-9) {
        nextSeries += SERIES;
        let dem = 0, srv = 0;
        for (const s of sites) { const d = siteDemand(P, s, t)[0]; dem += d; }
        srv = sites.reduce((a, s) => a + s.essSrv, 0);
        series.push({ t, evacuated: K.evacuated, energy: buses.reduce((a, b) => a + b.soc, 0), essDemKW: dem, essSrvKWh: srv,
          closed: closedShare(W, t) });
      }
    }
    // convert cumulative served energy to average kW per series interval
    for (let i = series.length - 1; i > 0; i--) series[i].essSrvKW = (series[i].essSrvKWh - series[i - 1].essSrvKWh) / SERIES;
    if (series.length) series[0].essSrvKW = 0;

    const sum = (f) => sites.reduce((a, s) => a + f(s), 0);
    const byType = {};
    for (const s of sites) {
      const o = byType[s.type] || (byType[s.type] = { dem: 0, srv: 0, n: 0 });
      o.dem += s.essDem; o.srv += s.essSrv; o.n++;
    }
    const leftBehind = stops.reduce((a, s) => a + (s.need - s.boarded), 0) + K.trapped;
    const deepLeft = stops.reduce((a, s) => a + (W.peakA[s.node] > 0.5 ? s.need - s.boarded : 0), 0) + K.trapped;
    const essDem = sum((s) => s.essDem), essSrv = sum((s) => s.essSrv);
    // Physical limit: people who were only ready to leave after their street flooded, or too late to reach
    // a shelter before the gale, cannot be evacuated by any plan that keeps buses out of water and wind.
    let limit = 0;
    for (const s of stops) {
      const tReach = Math.min(W.cutA[s.node], P.windStop - W.nearShelterH[s.node] / condition(P, P.windStop - 0.5));
      limit += s.need - Math.min(s.need, Math.floor(s.need * readyShare(P, tReach)));
    }
    const areas = {};
    for (const s of stops) {
      const o = areas[s.area] || (areas[s.area] = { need: 0, left: 0, stops: 0 });
      o.need += s.need; o.left += s.need - s.boarded + s.trapped; o.stops++;
    }
    const ledger = {
      start: K.startKWh, grid: K.gridKWh, solar: K.solarKWh, bank: K.storeKWh || 0, bankIn: K.bankInKWh || 0,
      driveEvac: K.driveEvac, driveRelay: K.driveRelay, delivered: K.exportDraw * P.inverterEff, losses: K.exportDraw * (1 - P.inverterEff),
      end: buses.reduce((a, b) => a + b.soc, 0), deficit: K.deficit,
      busEss: K.busEss, toPacks: K.toPacks,
      packs: { start: K.packStart, fromBuses: K.toPacks, served: K.packOut, end: pack.reduce((a, x) => a + x, 0) },
    };
    const trips = buses.reduce((a, b) => a + b.trips.length, 0);
    const kpi = {
      strategy: strat.key, reserve: reserveShare,
      needTotal, needV, evacuated: K.evacuated, evacuatedV: K.evacuatedV, leftBehind, deepLeft,
      trapped: K.trapped, busesStranded: K.stranded, stormBusH: buses.reduce((a, b) => a + b.storm, 0),
      lastDrop: K.lastDrop, busKm: buses.reduce((a, b) => a + b.km, 0), evacKWh: buses.reduce((a, b) => a + b.evacKWh, 0),
      socAtWind: K.socAtWind, essDem, essSrv, essCoverage: essDem > 0 ? essSrv / essDem : 0,
      fullDem: sum((s) => s.fullDem), fullSrv: sum((s) => s.fullSrv), hubKWh: K.hubKWh,
      byType, dieselL: essSrv * P.dieselLPerKWh, co2Kg: essSrv * P.dieselLPerKWh * P.co2PerL,
      shelterOcc: shelters.reduce((a, s) => a + s.occ, 0), shelterCap: shelters.reduce((a, s) => a + s.cap, 0),
      overcrowded: shelters.reduce((a, s) => a + Math.max(0, s.occ - s.cap), 0),
      leftV: needV - K.evacuatedV, trappedV: K.trappedV, limit, areas, ledger, trips, peakExportKW: K.peakExportKW, floodLevel: K.level,
    };
    kpi.bankEnd = store.reduce((a, x) => a + x, 0);
    return { P, W, strat, kpi, frames, series, sites, stops, buses, events: K.events };
  }

  function closedShare(W, t) {
    const s = stepOf(W, t); let c = 0; const E = W.city.edges.length;
    for (let e = 0; e < E; e++) c += W.ac.closed[e * W.steps + s];
    return c / E;
  }

  function compare(P) {
    const out = {};
    for (const k of Object.keys(STRATEGIES)) out[k] = simulate(P, k);
    return out;
  }

  // Sweep the energy reserve: how many people are evacuated vs how much critical power is delivered.
  function frontier(P, levels) {
    const L = levels || [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7];
    return L.map((r) => {
      const run = simulate(Object.assign({}, P, { reserve: r }), 'voltark');
      return { reserve: r, evacuated: run.kpi.evacuated, needTotal: run.kpi.needTotal, essCoverage: run.kpi.essCoverage, essSrv: run.kpi.essSrv };
    });
  }

  // ---------- storms ----------
  // Timeline offsets follow landfall, so every storm stays self-consistent.
  function timeline(L) {
    return { landfall: L, windStop: L - 4, gridFail: L - 6, windResume: L + 5, riverPeakTime: L + 12, pondStart: Math.max(3, L - 13), pondPeakTime: L + 2 };
  }
  const withHorizon = (p) => Object.assign(p, { horizon: Math.max(96, Math.ceil(((p.gridFail != null ? p.gridFail : DEFAULTS.gridFail) + (p.outageHours || DEFAULTS.outageHours) + 2) / 12) * 12) });
  const STORMS = {
    severe: { label: 'Severe cyclone (case study)', blurb: '3.8 m surge, landfall 22 h after the evacuation order, 72 h blackout.', p: {} },
    super: { label: 'Super cyclone', blurb: '5.2 m surge rising faster, heavier rain and river flood, 96 h blackout.', p: withHorizon({ surgePeak: 5.2, surgeRise: 5, pondPeak: 0.9, riverPeak: 3.0, outageHours: 96 }) },
    fast: { label: 'Fast storm, 16 h warning', blurb: 'Landfall only 16 h after the order: less time for people to get ready and for buses to cycle.', p: Object.assign(timeline(16), { readyMid: 5 }) },
    river: { label: 'Monsoon river flood', blurb: 'Weak surge but the river rises 3.6 m before the gale and peaks soon after; 96 h blackout.', p: withHorizon({ surgePeak: 1.2, riverPeak: 3.6, riverPeakTime: 26, riverRise: 12, pondPeak: 1.0, outageHours: 96 }) },
  };

  // Latin-hypercube sample of plausible storms around the case study.
  const STORM_DIMS = [['landfall', 16, 28], ['surgePeak', 2.5, 5.2], ['riverPeak', 1.5, 3.5], ['pondPeak', 0.4, 1.0],
    ['forecastError', -0.1, 0.35], ['readyMid', 4, 8], ['outageHours', 48, 120], ['needShare', 0.08, 0.12]];
  function sampleStorms(n, seed) {
    const rng = mulberry32(seed || 2027);
    const cols = STORM_DIMS.map(() => {
      const a = Array.from({ length: n }, (_, i) => i);
      for (let i = n - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const tmp = a[i]; a[i] = a[j]; a[j] = tmp; }
      return a;
    });
    const out = [];
    for (let i = 0; i < n; i++) {
      const p = {};
      STORM_DIMS.forEach(([k, lo, hi], d) => { p[k] = lo + (hi - lo) * (cols[d][i] + rng()) / n; });
      p.landfall = Math.round(p.landfall * 4) / 4;
      Object.assign(p, timeline(p.landfall));
      for (const k of ['surgePeak', 'riverPeak', 'pondPeak', 'forecastError', 'readyMid']) p[k] = Math.round(p[k] * 100) / 100;
      p.outageHours = Math.round(p.outageHours);
      p.needShare = Math.round(p.needShare * 1000) / 1000;
      out.push(withHorizon(p));
    }
    return out;
  }
  function ensemble(P, storms) {
    return storms.map((st) => {
      const q = Object.assign({}, P, st); const r = {};
      for (const k of Object.keys(STRATEGIES)) {
        const run = simulate(q, k), kp = run.kpi;
        let d = 0, sv = 0; for (const x of run.series) if (x.t >= run.P.windStop && x.t < run.P.windResume) { d += x.essDemKW; sv += x.essSrvKW || 0; }
        r[k] = { evac: kp.evacuated / kp.needTotal, left: kp.leftBehind, trapped: kp.busesStranded, trappedP: kp.trapped, storm: kp.stormBusH, cov: kp.essCoverage, gale: d > 0 ? sv / d : 0, limit: kp.limit, need: kp.needTotal };
      }
      return { storm: st, r };
    });
  }

  // ---------- cost model (planning estimates in INR, shared by the page and the report) ----------
  function costModel(P0, nSites, nShelters = 10) {
    const P = Object.assign({}, DEFAULTS, P0);
    const rows = [
      { item: 'Bidirectional DC unit (40 kW) fixed at each site, plus 4 portable spares', qty: nSites + 4, unit: 'units', each: 1200000, storm: true },
      { item: 'Weatherproof inlet, interlocked changeover switch and earthing at each site', qty: nSites, unit: 'sites', each: 150000, storm: true },
      { item: 'Rooftop and car-park solar at the two depots', qty: P.pvKWp, unit: 'kWp', each: 40000, storm: false },
      { item: "Second-life battery banks at the depots, repurposed from retired bus packs", qty: 2 * P.depotStoreKWh, unit: 'kWh', each: 8000, storm: true },
      { item: `Second-life pack (${P.shelterPackKWh} kWh) and ${P.shelterPackKW} kW hybrid inverter at each shelter`, qty: P.shelterPackKWh > 0 ? nShelters : 0, unit: 'shelters', each: P.shelterPackKWh * 8000 + 150000, storm: true },
      { item: 'Grid-forming inverters and controls so the depots run without the grid', qty: 2, unit: 'depots', each: 2500000, storm: true },
      { item: 'Planning software set-up, driver training and two drills (first year)', qty: 1, unit: 'programme', each: 2000000, storm: true },
    ].filter((r) => r.qty > 0);
    const total = rows.reduce((a, r) => a + r.qty * r.each, 0);
    const stormOnly = rows.filter((r) => r.storm).reduce((a, r) => a + r.qty * r.each, 0);
    const solar = total - stormOnly;
    const solarSaving = P.pvKWp * 4.5 * 365 * 7;
    return { rows, total, stormOnly, solar, solarSaving, payback: solarSaving > 0 ? solar / solarSaving : null };
  }

  function depthAt(W, node, t, actual) {
    const f = actual === false ? W.fc : W.ac;
    return f.depth[node * W.steps + stepOf(W, t)];
  }

  // A point a fraction f of the way along a real street, travelling from node `from`.
  function alongEdge(E, from, f) {
    const pts = E.pts, cum = E.cum, L = cum[cum.length - 1];
    const s = (from === E.a ? f : 1 - f) * L;
    let k = 1; while (k < cum.length - 1 && cum[k] < s) k++;
    const u = clamp((s - cum[k - 1]) / Math.max(1e-6, cum[k] - cum[k - 1]), 0, 1);
    return [pts[2 * k - 2] + (pts[2 * k] - pts[2 * k - 2]) * u, pts[2 * k - 1] + (pts[2 * k + 1] - pts[2 * k - 1]) * u];
  }
  const getCity = (id) => CITIES[id] || null;

  return { DEFAULTS, STRATEGIES, SITE_TYPES, STORMS, ST, buildWorld, simulate, compare, frontier, sampleStorms, ensemble, timeline, costModel, depthAt, clockOf, closedNow, hazards, readyShare, solarKW, condition, siteDemand, registerCity, getCity, floodGrid, alongEdge, DT, FS };
}));
