/*
 * VoltArk Atlas: turns a real coastal city into a VoltArk model, from open data only.
 *
 *  - Streets, coastline, rivers, lakes and facilities: OpenStreetMap, through the Overpass API.
 *  - Ground height: AWS Terrain Tiles (Terrarium encoding, mostly SRTM), with Open-Meteo's
 *    elevation API as a fallback.
 *
 * build() returns a compact, JSON-safe city. unpack() turns it into the structure engine.js
 * expects: nodes, edges and adjacency like the synthetic city, plus a raster of ground height,
 * sea, rivers and lakes that drives a connected-bathtub flood model. Presets are built once in
 * Node (tools/build-city.js); the page can build any other city live with the same code.
 *
 * Zero dependencies. Runs in the browser (window.VoltArkAtlas) and in Node (require).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VoltArkAtlas = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const VERSION = 1;
  const CLS = { LAND: 0, SEA: 1, RIVER: 2, WATER: 3 };
  const UA = 'VoltArk-Atlas/1.0 (open-source cyclone evacuation planner)';
  const OVERPASS = [
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
  ];
  const TERRAIN = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
  const ROAD_RANK = { motorway: 7, trunk: 6, primary: 5, secondary: 4, tertiary: 3, unclassified: 2, residential: 1, living_street: 1 };
  const ARTERIAL = 4; // secondary and above: arterial speed in the engine

  // Cities that ship with the prototype. Bounding boxes are [south, west, north, east].
  const PRESETS = {
    puri: {
      id: 'puri', name: 'Puri, Odisha', short: 'Puri', bbox: [19.775, 85.775, 19.845, 85.895], sea: 'Bay of Bengal',
      population: 200500, popNote: 'Census 2011 population on the OpenStreetMap node for Puri, spread over the box by street length',
      blurb: 'Temple town and fishing settlements on an open sandy coast. Cyclone Fani made landfall near here on 3 May 2019.',
    },
    paradip: {
      id: 'paradip', name: 'Paradip, Odisha', short: 'Paradip', bbox: [20.245, 86.570, 20.335, 86.690], sea: 'Bay of Bengal',
      population: 68585, popNote: 'Census 2011 population of Paradip municipality, spread over the box by street length',
      blurb: 'Port town on the low Mahanadi delta. The 1999 Odisha super cyclone made landfall near here.',
    },
    gopalpur: {
      id: 'gopalpur', name: 'Gopalpur, Odisha', short: 'Gopalpur', bbox: [19.2202, 84.865, 19.2998, 84.945], sea: 'Bay of Bengal',
      blurb: 'Beach and port town in Ganjam district, with fishing villages along the coast. Cyclone Phailin made landfall near here on 12 October 2013.',
    },
  };

  // ---------- small helpers ----------
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const isNode = typeof process !== 'undefined' && !!(process.versions && process.versions.node);
  const hdrs = (extra) => (isNode ? Object.assign({ 'User-Agent': UA }, extra) : Object.assign({}, extra));
  const timeout = (ms) => (typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined);

  function projector(bbox) {
    const [s, w, n, e] = bbox;
    const phi = (s + n) / 2 * Math.PI / 180;
    const ky = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
    const kx = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
    return {
      kx, ky, widthM: (e - w) * kx, heightM: (n - s) * ky,
      x: (lon) => (lon - w) * kx, y: (lat) => (n - lat) * ky,
      lon: (x) => w + x / kx, lat: (y) => n - y / ky,
    };
  }

  function makeGrid(bbox, cell) {
    const p = projector(bbox);
    const W = Math.ceil(p.widthM / cell), H = Math.ceil(p.heightM / cell);
    return { W, H, n: W * H, cell, proj: p };
  }

  // ---------- network: Overpass, terrain tiles ----------
  const broken = new Set(); // mirrors that answered with a server fault this session
  async function overpass(query, opts = {}) {
    let last = null;
    const tries = opts.tries || 16;
    for (let i = 0; i < tries; i++) {
      const live = (opts.endpoints || OVERPASS).filter((e) => !broken.has(e));
      const ep = (live.length ? live : OVERPASS)[i % (live.length || OVERPASS.length)];
      const host = ep.split('/')[2];
      try {
        const r = await fetch(ep, { method: 'POST', headers: hdrs({ 'Content-Type': 'application/x-www-form-urlencoded' }), body: 'data=' + encodeURIComponent(query), signal: timeout(opts.timeoutMs || 240000) });
        const txt = await r.text();
        if (r.ok && txt.trimStart().startsWith('{')) {
          const j = JSON.parse(txt);
          if (j.remark && /runtime error|timed out|out of memory/i.test(j.remark)) throw new Error(j.remark);
          return j;
        }
        if (r.ok && /runtime error: open64|No such file|osm3s_osm_base/.test(txt)) broken.add(ep); // the mirror's database is down
        last = new Error(`${host} answered ${r.status}${r.ok ? ' with an error page' : ''}`);
      } catch (e) { last = new Error(`${host}: ${e.message}`); }
      if (opts.progress) opts.progress(`OpenStreetMap server busy (${last.message}); retrying…`);
      await sleep(Math.min(20000, 1500 * 2 ** Math.floor(i / 2)) + Math.random() * 500);
    }
    throw new Error('OpenStreetMap (Overpass) did not answer: ' + (last && last.message));
  }

  async function fetchBytes(url, opts = {}) {
    let last = null;
    for (let i = 0; i < 4; i++) {
      try {
        const r = await fetch(url, { headers: hdrs(), signal: timeout(opts.timeoutMs || 60000) });
        if (r.ok) return new Uint8Array(await r.arrayBuffer());
        last = new Error(`${url} answered ${r.status}`);
      } catch (e) { last = e; }
      await sleep(800 * (i + 1));
    }
    throw last;
  }

  const bbs = (b) => b.map((v) => v.toFixed(5)).join(',');

  async function fetchOSM(bbox, opts = {}) {
    const bb = bbs(bbox); const say = opts.progress || (() => {});
    // Overpass servers admit a query by the time and memory it declares, so three small queries with modest
    // budgets get through a busy server far more often than one large one.
    say('Counting streets in OpenStreetMap…');
    const c = await overpass(`[out:json][timeout:60][maxsize:16777216];way["highway"~"^(unclassified|residential|living_street)$"](${bb});out count;`, opts);
    const minor = Number((c.elements[0] && c.elements[0].tags && (c.elements[0].tags.ways || c.elements[0].tags.total)) || 0);
    const withMinor = minor <= (opts.maxMinor || 15000);
    const cls = 'motorway|trunk|primary|secondary|tertiary|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link|unclassified' + (withMinor ? '|residential|living_street' : '');
    say(`Downloading ${withMinor ? 'all' : 'main'} streets, the coastline, rivers and lakes…`);
    const geo = await overpass(`[out:json][timeout:120][maxsize:134217728];
(way["highway"~"^(${cls})$"](${bb});
way["natural"="coastline"](${bb});
way["waterway"~"^(river|canal|riverbank)$"](${bb});
way["natural"="water"](${bb});
relation["natural"="water"](${bb}););
out geom;`, opts);
    say('Downloading shelters, hospitals, water works, masts and bus stations…');
    const poi = await overpass(`[out:json][timeout:60][maxsize:33554432];
(nwr["amenity"~"^(hospital|clinic|school|college|university|community_centre|townhall|bus_station|social_facility|shelter)$"](${bb});
nwr["healthcare"~"^(hospital|centre|clinic)$"](${bb});
nwr["emergency"="assembly_point"](${bb});
nwr["name"~"[Cc]yclone|[Ss]helter|[Dd]epot|[Bb]us [Ss]tand|[Bb]us [Tt]erminal"](${bb});
nwr["man_made"~"^(water_works|water_tower|pumping_station|mast|tower|communications_tower)$"](${bb});
nwr["building"~"^(school|college|university|hospital|public|civic|government)$"](${bb});
node["place"~"^(city|town|village|suburb)$"](${bb}););
out center tags;`, opts);
    return { elements: geo.elements.concat(poi.elements), withMinor, minorWays: minor, osmTime: (geo.osm3s && geo.osm3s.timestamp_osm_base) || null };
  }

  const lon2tx = (lon, z) => (lon + 180) / 360 * 2 ** z;
  const lat2ty = (lat, z) => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z; };

  // Ground height per grid cell: the mean of 3 x 3 samples from Terrarium tiles (about 36 m pixels at zoom 12).
  async function fetchTerrain(grid, opts = {}) {
    const z = opts.zoom || 12; const P = grid.proj; const say = opts.progress || (() => {});
    const W0 = P.lon(0), E0 = P.lon(grid.W * grid.cell), N0 = P.lat(0), S0 = P.lat(grid.H * grid.cell);
    const tx0 = Math.floor(lon2tx(W0, z)), tx1 = Math.floor(lon2tx(E0, z)), ty0 = Math.floor(lat2ty(N0, z)), ty1 = Math.floor(lat2ty(S0, z));
    const jobs = [];
    for (let tx = tx0; tx <= tx1; tx++) for (let ty = ty0; ty <= ty1; ty++) jobs.push([tx, ty]);
    if (jobs.length > 64) throw new Error('Area too large for terrain tiles');
    say(`Downloading ${jobs.length} terrain tiles…`);
    const decode = opts.decodePNG || decodePNGBrowser;
    const tiles = new Map();
    await Promise.all(jobs.map(async ([tx, ty]) => {
      const img = await decode(await fetchBytes(`${TERRAIN}/${z}/${tx}/${ty}.png`, opts));
      tiles.set(tx * 65536 + ty, img);
    }));
    const out = new Float32Array(grid.n);
    for (let gy = 0; gy < grid.H; gy++) for (let gx = 0; gx < grid.W; gx++) {
      let sum = 0, cnt = 0;
      for (let sy = 0; sy < 3; sy++) for (let sx = 0; sx < 3; sx++) {
        const fx = lon2tx(P.lon((gx + (sx + 0.5) / 3) * grid.cell), z), fy = lat2ty(P.lat((gy + (sy + 0.5) / 3) * grid.cell), z);
        const t = tiles.get(Math.floor(fx) * 65536 + Math.floor(fy)); if (!t) continue;
        const px = Math.min(t.width - 1, Math.floor((fx - Math.floor(fx)) * t.width)), py = Math.min(t.height - 1, Math.floor((fy - Math.floor(fy)) * t.height));
        const k = (py * t.width + px) * t.channels;
        sum += t.data[k] * 256 + t.data[k + 1] + t.data[k + 2] / 256 - 32768; cnt++;
      }
      out[gy * grid.W + gx] = cnt ? sum / cnt : 0;
    }
    return { z: out, source: `AWS Terrain Tiles (Terrarium, zoom ${z})` };
  }

  // Fallback: Open-Meteo's elevation API (Copernicus DEM, whole metres), 100 points a request.
  async function fetchOpenMeteo(grid, opts = {}) {
    const P = grid.proj; const out = new Float32Array(grid.n); const say = opts.progress || (() => {});
    const pts = []; for (let i = 0; i < grid.n; i++) pts.push(i);
    for (let k = 0; k < pts.length; k += 100) {
      const chunk = pts.slice(k, k + 100);
      const la = chunk.map((i) => P.lat((Math.floor(i / grid.W) + 0.5) * grid.cell).toFixed(5)).join(',');
      const lo = chunk.map((i) => P.lon((i % grid.W + 0.5) * grid.cell).toFixed(5)).join(',');
      const bytes = await fetchBytes(`https://api.open-meteo.com/v1/elevation?latitude=${la}&longitude=${lo}`, opts);
      const j = JSON.parse(new TextDecoder().decode(bytes));
      chunk.forEach((i, q) => { out[i] = j.elevation[q]; });
      if (k % 2000 === 0) say(`Ground height ${Math.round(100 * k / pts.length)}%…`);
    }
    return { z: out, source: 'Open-Meteo elevation API (Copernicus DEM GLO-90)' };
  }

  async function decodePNGBrowser(bytes) {
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(bmp.width, bmp.height) : Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.drawImage(bmp, 0, 0);
    const d = g.getImageData(0, 0, bmp.width, bmp.height);
    return { width: d.width, height: d.height, channels: 4, data: d.data };
  }

  // ---------- geometry ----------
  function ptsOf(geom, P) {
    const out = [];
    for (const g of geom || []) if (g && g.lat != null) out.push(P.x(g.lon), P.y(g.lat));
    return out;
  }

  // Join way pieces of a multipolygon into closed rings (end points match exactly in OSM).
  function assembleRings(ways) {
    const rings = [], open = ways.filter((w) => w.length >= 4).map((w) => w.slice());
    const same = (a, i, b, j) => Math.abs(a[i] - b[j]) < 0.01 && Math.abs(a[i + 1] - b[j + 1]) < 0.01;
    while (open.length) {
      let cur = open.pop();
      let grown = true;
      while (!same(cur, 0, cur, cur.length - 2) && grown) {
        grown = false;
        for (let k = 0; k < open.length; k++) {
          const w = open[k], L = cur.length - 2, M = w.length - 2;
          if (same(cur, L, w, 0)) cur = cur.concat(w.slice(2));
          else if (same(cur, L, w, M)) { const r = []; for (let i = M; i >= 0; i -= 2) r.push(w[i], w[i + 1]); cur = cur.concat(r.slice(2)); }
          else if (same(cur, 0, w, M)) cur = w.slice(0, M).concat(cur);
          else if (same(cur, 0, w, 0)) { const r = []; for (let i = M; i >= 2; i -= 2) r.push(w[i], w[i + 1]); cur = r.concat(cur); }
          else continue;
          open.splice(k, 1); grown = true; break;
        }
      }
      if (cur.length >= 8) rings.push(cur);
    }
    return rings;
  }

  // Even-odd fill of rings into the grid (cell centres).
  function fillRings(G, cls, rings, value) {
    let y0 = Infinity, y1 = -Infinity;
    for (const r of rings) for (let i = 1; i < r.length; i += 2) { y0 = Math.min(y0, r[i]); y1 = Math.max(y1, r[i]); }
    const gy0 = clamp(Math.floor(y0 / G.cell), 0, G.H - 1), gy1 = clamp(Math.ceil(y1 / G.cell), 0, G.H - 1);
    for (let gy = gy0; gy <= gy1; gy++) {
      const yc = (gy + 0.5) * G.cell; const xs = [];
      for (const r of rings) for (let i = 0; i + 3 < r.length; i += 2) {
        const ya = r[i + 1], yb = r[i + 3];
        if ((ya <= yc) !== (yb <= yc)) xs.push(r[i] + (yc - ya) / (yb - ya) * (r[i + 2] - r[i]));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const a = clamp(Math.ceil(xs[k] / G.cell - 0.5), 0, G.W), b = clamp(Math.floor(xs[k + 1] / G.cell - 0.5), -1, G.W - 1);
        for (let gx = a; gx <= b; gx++) cls[gy * G.W + gx] = value;
      }
    }
  }

  // Calls f(cellIndex, x, y, segDx, segDy) every step metres along a polyline, for points inside the grid.
  function walk(G, pts, step, f) {
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const ax = pts[i], ay = pts[i + 1], dx = pts[i + 2] - ax, dy = pts[i + 3] - ay;
      const L = Math.hypot(dx, dy), n = Math.max(1, Math.ceil(L / step));
      for (let k = 0; k <= n; k++) {
        const x = ax + dx * k / n, y = ay + dy * k / n;
        const gx = Math.floor(x / G.cell), gy = Math.floor(y / G.cell);
        if (gx >= 0 && gy >= 0 && gx < G.W && gy < G.H) f(gy * G.W + gx, x, y, dx / (L || 1), dy / (L || 1));
      }
    }
  }

  function strokeLine(G, cls, pts, value, width) {
    const r = Math.max(0, Math.round((width / 2 - G.cell / 2) / G.cell));
    walk(G, pts, G.cell / 3, (i) => {
      if (!r) { cls[i] = value; return; }
      const gx = i % G.W, gy = Math.floor(i / G.W);
      for (let y = Math.max(0, gy - r); y <= Math.min(G.H - 1, gy + r); y++) for (let x = Math.max(0, gx - r); x <= Math.min(G.W - 1, gx + r); x++) cls[y * G.W + x] = value;
    });
  }

  // Sea = everything on the water side of OSM coastline ways (land is on the left of a coastline way).
  // In map coordinates (y grows southwards) the water side of a segment (dx, dy) is the normal (-dy, dx).
  function seaFromCoast(G, cls, coast) {
    if (!coast.length) return 0;
    const wall = new Uint8Array(G.n); const seeds = [];
    for (const line of coast) walk(G, line, G.cell / 4, (i) => { wall[i] = 1; });
    for (const line of coast) walk(G, line, G.cell / 2, (i, x, y, ux, uy) => {
      const sx = x - uy * G.cell * 0.9, sy = y + ux * G.cell * 0.9;
      const gx = Math.floor(sx / G.cell), gy = Math.floor(sy / G.cell);
      if (gx >= 0 && gy >= 0 && gx < G.W && gy < G.H) { const j = gy * G.W + gx; if (!wall[j]) seeds.push(j); }
    });
    const sea = new Uint8Array(G.n); const q = new Int32Array(G.n); let h = 0, t = 0;
    for (const s of seeds) if (!sea[s]) { sea[s] = 1; q[t++] = s; }
    while (h < t) {
      const i = q[h++], gx = i % G.W;
      const nb = [gx > 0 ? i - 1 : -1, gx < G.W - 1 ? i + 1 : -1, i - G.W, i + G.W];
      for (const j of nb) if (j >= 0 && j < G.n && !sea[j] && !wall[j]) { sea[j] = 1; q[t++] = j; }
    }
    let count = 0;
    for (let i = 0; i < G.n; i++) if (sea[i]) { cls[i] = CLS.SEA; count++; }
    return count;
  }

  // Chamfer distance (metres) from source cells, carrying each cell's nearest source.
  function distanceFrom(G, isSrc) {
    const n = G.n, W = G.W, d = new Float32Array(n).fill(Infinity), src = new Int32Array(n).fill(-1);
    for (let i = 0; i < n; i++) if (isSrc(i)) { d[i] = 0; src[i] = i; }
    const a = G.cell, b = G.cell * Math.SQRT2;
    const relax = (i, j, w) => { if (d[j] + w < d[i]) { d[i] = d[j] + w; src[i] = src[j]; } };
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < G.H; y++) for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (x > 0) relax(i, i - 1, a);
        if (y > 0) { relax(i, i - W, a); if (x > 0) relax(i, i - W - 1, b); if (x < W - 1) relax(i, i - W + 1, b); }
      }
      for (let y = G.H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
        const i = y * W + x;
        if (x < W - 1) relax(i, i + 1, a);
        if (y < G.H - 1) { relax(i, i + W, a); if (x < W - 1) relax(i, i + W + 1, b); if (x > 0) relax(i, i + W - 1, b); }
      }
    }
    return { d, src };
  }

  function douglasPeucker(pts, tol) {
    const n = pts.length / 2; if (n <= 2) return pts;
    const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1;
    const stack = [[0, n - 1]];
    while (stack.length) {
      const [a, b] = stack.pop(); let best = -1, bd = tol;
      const ax = pts[2 * a], ay = pts[2 * a + 1], dx = pts[2 * b] - ax, dy = pts[2 * b + 1] - ay, L = Math.hypot(dx, dy) || 1;
      for (let i = a + 1; i < b; i++) { const d = Math.abs((pts[2 * i] - ax) * dy - (pts[2 * i + 1] - ay) * dx) / L; if (d > bd) { bd = d; best = i; } }
      if (best > 0) { keep[best] = 1; stack.push([a, best], [best, b]); }
    }
    const out = []; for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[2 * i], pts[2 * i + 1]);
    return out;
  }
  const polyLen = (p) => { let L = 0; for (let i = 0; i + 3 < p.length; i += 2) L += Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]); return L; };

  // ---------- facilities ----------
  function classifyPOI(t) {
    const name = t.name || t['name:en'] || '';
    const out = [];
    // bus routes, stops and platforms are not places that can take a depot or a shelter
    if (t.type === 'route' || t.type === 'route_master' || t.route || t.highway === 'bus_stop' || /^(platform|stop_position)$/.test(t.public_transport || '')) return out;
    const am = t.amenity || '', hc = t.healthcare || '', mm = t.man_made || '', b = t.building || '';
    if (/^(hospital|clinic)$/.test(am) || /^(hospital|centre|clinic)$/.test(hc) || b === 'hospital') {
      let s = am === 'hospital' || hc === 'hospital' || b === 'hospital' ? 3 : 1;
      if (/district|government|govt|headquarter|medical college|civil|general|\bchc\b|\bphc\b|community health|primary health/i.test(name)) s += 3;
      if (/eye|dental|fertility|test tube|skin|diagnos|lab\b|veterin/i.test(name)) s -= 2;
      out.push(['health', s]);
    }
    const shelterType = t.shelter_type || '';
    if (/cyclone|\bmcs\b|multi.?purpose/i.test(name)) out.push(['shelter', 8]);
    else if (/^(school|college|university)$/.test(am) || /^(school|college|university)$/.test(b)) out.push(['shelter', 4]);
    else if (/^(community_centre|townhall|social_facility)$/.test(am) || t.emergency === 'assembly_point') out.push(['shelter', 3]);
    else if (/^(public|civic|government)$/.test(b) || t.office === 'government') out.push(['shelter', 2]);
    else if (am === 'shelter' && !/gazebo|picnic|public_transport|weather|lean_to|sun|basic_hut|field/.test(shelterType) && /shelter/i.test(name)) out.push(['shelter', 3]);
    if (/^(water_works|pumping_station)$/.test(mm)) out.push(['water', 3]);
    else if (mm === 'water_tower') out.push(['water', 2]);
    if (mm === 'communications_tower' || (/^(mast|tower)$/.test(mm) && (/communication/.test(t['tower:type'] || '') || Object.keys(t).some((k) => k.startsWith('communication:'))))) out.push(['telecom', 2]);
    if (am === 'bus_station' || /bus (stand|station|terminal)|\bdepot\b/i.test(name)) {
      if (!/railway|train/i.test(name) && !/^bus to /i.test(name)) out.push(['depot', /depot/i.test(name) ? 3 : 2]);
    }
    return out;
  }

  // ---------- build ----------
  // spec: { id, name, bbox, cell?, population?, popNote?, sea?, targetNodes? }
  function build(spec, osm, dem, opts = {}) {
    const say = opts.progress || (() => {});
    const cell = spec.cell || 100;
    const G = makeGrid(spec.bbox, cell); const P = G.proj;
    const inBox = (x, y) => x >= 0 && y >= 0 && x <= P.widthM && y <= P.heightM;
    say('Sorting OpenStreetMap features…');
    const roads = [], coast = [], rivers = [], waters = [], pois = [], places = [];
    for (const el of osm.elements) {
      const t = el.tags || {};
      if (el.type === 'way' && el.geometry) {
        const pts = ptsOf(el.geometry, P);
        if (pts.length < 4) continue;
        const hw = (t.highway || '').replace(/_link$/, '');
        if (ROAD_RANK[hw]) roads.push({ nodes: el.nodes, pts, rank: ROAD_RANK[hw], bridge: !!t.bridge && t.bridge !== 'no', name: t.name || '' });
        else if (t.natural === 'coastline') coast.push(pts);
        else if (t.waterway === 'river' || t.waterway === 'canal') rivers.push({ pts, width: parseFloat(t.width) || (t.waterway === 'river' ? 40 : 12), name: t.name || '' });
        else if (t.waterway === 'riverbank' || (t.natural === 'water' && /^(river|canal|oxbow)$/.test(t.water || ''))) waters.push({ rings: [pts], river: true });
        else if (t.natural === 'water') waters.push({ rings: [pts], river: false });
      } else if (el.type === 'relation' && el.members && t.natural === 'water') {
        const rings = assembleRings(el.members.filter((m) => m.type === 'way' && m.geometry).map((m) => ptsOf(m.geometry, P)));
        if (rings.length) waters.push({ rings, river: /^(river|canal|oxbow)$/.test(t.water || '') });
      } else {
        const lat = el.lat != null ? el.lat : el.center && el.center.lat, lon = el.lon != null ? el.lon : el.center && el.center.lon;
        if (lat == null) continue;
        const x = P.x(lon), y = P.y(lat);
        if (!inBox(x, y)) continue;
        if (t.place && t.population) places.push({ name: t.name || '', kind: t.place, pop: parseInt(String(t.population).replace(/[^0-9]/g, ''), 10) || 0 });
        for (const [type, score] of classifyPOI(t)) pois.push({ type, score, name: (t.name || t['name:en'] || '').trim(), x, y });
      }
    }

    // ---- raster: height, sea, rivers, lakes ----
    say('Rasterising coastline, rivers and lakes…');
    const cls = new Uint8Array(G.n);
    for (const w of waters) fillRings(G, cls, w.rings, w.river ? CLS.RIVER : CLS.WATER);
    for (const r of rivers) strokeLine(G, cls, r.pts, CLS.RIVER, r.width);
    let seaCells = seaFromCoast(G, cls, coast);
    const z = new Float32Array(dem.z);
    let seaNote = coast.length ? 'OpenStreetMap coastline' : 'none in this box';
    if (seaCells > 0.92 * G.n || (coast.length && seaCells === 0)) {
      // the coastline did not close the sea off: fall back to low ground connected to the box edge
      for (let i = 0; i < G.n; i++) if (cls[i] === CLS.SEA) cls[i] = CLS.LAND;
      const q = []; const seen = new Uint8Array(G.n);
      for (let i = 0; i < G.n; i++) { const x = i % G.W, y = Math.floor(i / G.W); if ((x === 0 || y === 0 || x === G.W - 1 || y === G.H - 1) && z[i] <= 0.5) { seen[i] = 1; q.push(i); } }
      while (q.length) { const i = q.pop(); cls[i] = CLS.SEA; const x = i % G.W; for (const j of [x > 0 ? i - 1 : -1, x < G.W - 1 ? i + 1 : -1, i - G.W, i + G.W]) if (j >= 0 && j < G.n && !seen[j] && z[j] <= 0.5) { seen[j] = 1; q.push(j); } }
      seaCells = cls.reduce((a, v) => a + (v === CLS.SEA ? 1 : 0), 0);
      seaNote = 'ground at or below 0.5 m joined to the box edge (coastline did not close)';
    }
    for (let i = 0; i < G.n; i++) if (cls[i] === CLS.SEA) z[i] = Math.min(z[i], 0);

    // ---- street graph ----
    say('Building the street network…');
    // split ways into pieces inside the box, then into segments between junctions
    const use = new Map();
    const pieces = [];
    for (const r of roads) {
      let cur = null;
      for (let k = 0; k < r.nodes.length; k++) {
        const x = r.pts[2 * k], y = r.pts[2 * k + 1];
        if (x === undefined) break;
        if (inBox(x, y)) { if (!cur) cur = { ids: [], pts: [], rank: r.rank, bridge: r.bridge, name: r.name }; cur.ids.push(r.nodes[k]); cur.pts.push(x, y); }
        else if (cur) { if (cur.ids.length > 1) pieces.push(cur); cur = null; }
      }
      if (cur && cur.ids.length > 1) pieces.push(cur);
    }
    for (const p of pieces) p.ids.forEach((id, k) => use.set(id, (use.get(id) || 0) + (k === 0 || k === p.ids.length - 1 ? 2 : 1)));
    const jx = new Map(); // junction id -> [x, y]
    const segs = [];
    for (const p of pieces) {
      let s = 0;
      for (let k = 1; k < p.ids.length; k++) {
        if (use.get(p.ids[k]) >= 2 || k === p.ids.length - 1) {
          const pts = p.pts.slice(2 * s, 2 * k + 2);
          const u = p.ids[s], v = p.ids[k];
          if (u !== v) {
            segs.push({ u, v, pts, len: polyLen(pts), rank: p.rank, bridge: p.bridge, name: p.name });
            jx.set(u, [pts[0], pts[1]]); jx.set(v, [pts[pts.length - 2], pts[pts.length - 1]]);
          }
          s = k;
        }
      }
    }
    // cluster junctions on a square grid until the network is small enough for the engine
    const target = spec.targetNodes || opts.targetNodes || 1100;
    let net = null;
    for (let gm = 110; gm < 2000; gm *= 1.15) {
      net = clusterNet(segs, jx, gm);
      if (net.nodes.length <= target) break;
    }
    if (!net || net.nodes.length < 20) throw new Error('Too few connected streets in OpenStreetMap for this box');

    // ---- population on nodes, by street length (residential streets count most) ----
    const wsum = net.weight.reduce((a, v) => a + v, 0) || 1;
    let population = spec.population || 0, popNote = spec.popNote || '';
    if (!population) {
      const big = places.filter((p) => p.kind === 'city' || p.kind === 'town').sort((a, b) => b.pop - a.pop)[0];
      if (big && big.pop > 0) { population = big.pop; popNote = `OpenStreetMap population of ${big.name || 'the main town'}, spread over the box by street length`; }
      else {
        const vill = places.reduce((a, p) => a + p.pop, 0);
        const km = segs.reduce((a, s) => a + (s.rank <= 2 ? s.len : 0), 0) / 1000;
        population = Math.max(vill, Math.round(km * 900));
        popNote = vill ? 'sum of OpenStreetMap place populations in the box' : 'estimated at 900 people per km of residential street (no population in OpenStreetMap)';
      }
    }
    const pop = net.weight.map((w) => Math.round(population * w / wsum));

    // ---- facilities snapped to the nearest node within 700 m ----
    const nodeIndex = gridIndex(net.nodes, 400);
    const keep = [];
    for (const p of pois) {
      const k = nodeIndex.nearest(p.x, p.y, 700); if (k < 0) continue;
      keep.push([p.type, p.name.slice(0, 80), k, p.score]);
    }

    // ---- drawing layers (rounded to whole metres, lightly simplified) ----
    const q1 = (pts) => douglasPeucker(pts, 2.5).map((v) => Math.round(v));
    const roadLines = pieces.map((p) => q1(p.pts)), roadRank = pieces.map((p) => p.rank);
    const riverLines = rivers.map((r) => q1(r.pts)), riverW = rivers.map((r) => Math.round(r.width));
    const waterRings = []; const waterKind = [];
    for (const w of waters) for (const r of w.rings) { waterRings.push(q1(r)); waterKind.push(w.river ? CLS.RIVER : CLS.WATER); }
    const coastLines = coast.map(q1);

    const zdm = new Int16Array(G.n); for (let i = 0; i < G.n; i++) zdm[i] = clamp(Math.round(z[i] * 10), -32000, 32000);
    const nodeXY = new Int32Array(net.nodes.length * 2); net.nodes.forEach((n, i) => { nodeXY[2 * i] = Math.round(n.x); nodeXY[2 * i + 1] = Math.round(n.y); });
    const edgeArr = new Int32Array(net.edges.length * 3);
    net.edges.forEach((e, i) => { edgeArr[3 * i] = e.a; edgeArr[3 * i + 1] = e.b; edgeArr[3 * i + 2] = (e.rank & 15) | (e.bridge ? 16 : 0); });
    const edgeLines = net.edges.map((e) => q1(e.pts));
    say(`Built: ${net.nodes.length} junctions, ${net.edges.length} street links, ${keep.length} facilities.`);
    return {
      v: VERSION, id: spec.id, name: spec.name, short: spec.short || spec.name.split(',')[0], bbox: spec.bbox, cell, W: G.W, H: G.H,
      sea: spec.sea || (coast.length ? 'Sea' : ''), blurb: spec.blurb || '', population, popNote,
      sources: { osm: osm.osmTime, osmStreets: osm.withMinor ? 'all streets' : 'main streets (box has too many minor streets)', dem: dem.source, sea: seaNote, cluster: Math.round(net.gm) },
      z: b64enc(zdm), cls: b64enc(cls),
      nodes: b64enc(nodeXY), pop: b64enc(new Int32Array(pop)), streets: net.streets, street: b64enc(net.street),
      edges: b64enc(edgeArr), edgePts: packLines(edgeLines),
      pois: keep,
      draw: { roads: packLines(roadLines, roadRank), rivers: packLines(riverLines, riverW), water: packLines(waterRings, waterKind), coast: packLines(coastLines) },
    };
  }

  // Merge junctions that share a gm x gm square into one node (the busiest junction in it), keep the
  // fastest link between each pair of nodes, and keep the largest connected piece.
  function clusterNet(segs, jx, gm) {
    const deg = new Map(), best = new Map();
    for (const s of segs) { deg.set(s.u, (deg.get(s.u) || 0) + 1); deg.set(s.v, (deg.get(s.v) || 0) + 1); best.set(s.u, Math.max(best.get(s.u) || 0, s.rank)); best.set(s.v, Math.max(best.get(s.v) || 0, s.rank)); }
    const key = (x, y) => Math.floor(x / gm) * 100003 + Math.floor(y / gm);
    const rep = new Map(); // cluster key -> junction id
    for (const [id, [x, y]] of jx) {
      const k = key(x, y), cur = rep.get(k);
      const score = (deg.get(id) || 0) * 10 + (best.get(id) || 0);
      if (cur === undefined || score > (deg.get(cur) || 0) * 10 + (best.get(cur) || 0)) rep.set(k, id);
    }
    const cl = (id) => { const [x, y] = jx.get(id); return rep.get(key(x, y)); };
    // each node is named after the biggest named street that meets it (for trip sheets and text messages)
    const named = new Map();
    for (const s of segs) {
      if (!s.name) continue;
      for (const c of [cl(s.u), cl(s.v)]) {
        const cur = named.get(c);
        if (!cur || s.rank > cur.rank || (s.rank === cur.rank && s.len > cur.len)) named.set(c, { rank: s.rank, len: s.len, name: s.name });
      }
    }
    const pair = new Map();
    const speed = (rank) => (rank >= ARTERIAL ? 32 : 20);
    for (const s of segs) {
      const a = cl(s.u), b = cl(s.v); if (a === b) continue;
      const A = jx.get(a), B = jx.get(b);
      const pts = [A[0], A[1]].concat(s.pts, [B[0], B[1]]);
      const len = polyLen(pts);
      const k = a < b ? a + ':' + b : b + ':' + a;
      const tt = len / speed(s.rank);
      const cur = pair.get(k);
      if (!cur || tt < cur.tt) pair.set(k, { a, b, pts, len, rank: s.rank, bridge: s.bridge, tt, w: s.len * (s.rank <= 2 ? 1 : s.rank === 3 ? 0.6 : 0.35) });
      else cur.w += s.len * (s.rank <= 2 ? 1 : s.rank === 3 ? 0.6 : 0.35);
    }
    // largest connected component
    const adj = new Map();
    for (const e of pair.values()) { (adj.get(e.a) || adj.set(e.a, []).get(e.a)).push(e.b); (adj.get(e.b) || adj.set(e.b, []).get(e.b)).push(e.a); }
    let bestComp = [];
    const seen = new Set();
    for (const id of adj.keys()) {
      if (seen.has(id)) continue;
      const comp = [id]; seen.add(id);
      for (let i = 0; i < comp.length; i++) for (const n of adj.get(comp[i])) if (!seen.has(n)) { seen.add(n); comp.push(n); }
      if (comp.length > bestComp.length) bestComp = comp;
    }
    const inComp = new Set(bestComp);
    const ids = bestComp.slice().sort((p, q) => { const P1 = jx.get(p), Q1 = jx.get(q); return P1[1] - Q1[1] || P1[0] - Q1[0]; });
    const idx = new Map(ids.map((id, i) => [id, i]));
    const nodes = ids.map((id) => ({ x: jx.get(id)[0], y: jx.get(id)[1] }));
    const weight = new Float64Array(nodes.length);
    const edges = [];
    for (const e of pair.values()) {
      if (!inComp.has(e.a)) continue;
      const a = idx.get(e.a), b = idx.get(e.b);
      edges.push({ a, b, pts: e.pts, rank: e.rank, bridge: e.bridge });
      weight[a] += e.w / 2; weight[b] += e.w / 2;
    }
    const streets = [], sIndex = new Map(), street = new Int16Array(ids.length).fill(-1);
    ids.forEach((id, i) => {
      const n = named.get(id); if (!n) return;
      const nm = n.name.slice(0, 60);
      if (!sIndex.has(nm) && streets.length < 32000) { sIndex.set(nm, streets.length); streets.push(nm); }
      if (sIndex.has(nm)) street[i] = sIndex.get(nm);
    });
    return { nodes, edges, weight: Array.from(weight), gm, streets, street };
  }

  function gridIndex(nodes, size) {
    const m = new Map(); const key = (x, y) => Math.floor(x / size) * 100003 + Math.floor(y / size);
    nodes.forEach((n, i) => { const k = key(n.x, n.y); (m.get(k) || m.set(k, []).get(k)).push(i); });
    return {
      nearest(x, y, maxD) {
        let best = -1, bd = maxD;
        const gx = Math.floor(x / size), gy = Math.floor(y / size), r = Math.ceil(maxD / size);
        for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
          for (const i of m.get((gx + dx) * 100003 + gy + dy) || []) { const d = Math.hypot(nodes[i].x - x, nodes[i].y - y); if (d < bd) { bd = d; best = i; } }
        }
        return best;
      },
    };
  }

  // ---------- packing ----------
  function b64enc(arr) {
    const u8 = arr instanceof Uint8Array ? arr : new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
    if (typeof Buffer !== 'undefined') return Buffer.from(u8).toString('base64');
    let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function b64dec(str, Type) {
    let u8;
    if (typeof Buffer !== 'undefined') { const b = Buffer.from(str, 'base64'); u8 = new Uint8Array(b.length); u8.set(b); }
    else { const s = atob(str); u8 = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i); }
    return Type === Uint8Array ? u8 : new Type(u8.buffer, 0, u8.byteLength / Type.BYTES_PER_ELEMENT);
  }
  function packLines(lines, kinds) {
    const off = new Int32Array(lines.length + 1); let n = 0;
    lines.forEach((l, i) => { off[i] = n; n += l.length; }); off[lines.length] = n;
    const pts = new Int32Array(n); let k = 0; for (const l of lines) for (const v of l) pts[k++] = v;
    const out = { pts: b64enc(pts), off: b64enc(off) };
    if (kinds) out.k = b64enc(new Int32Array(kinds));
    return out;
  }
  function unpackLines(p) {
    const pts = b64dec(p.pts, Int32Array), off = b64dec(p.off, Int32Array);
    const k = p.k ? b64dec(p.k, Int32Array) : null;
    const lines = []; for (let i = 0; i + 1 < off.length; i++) lines.push({ pts: pts.subarray(off[i], off[i + 1]), k: k ? k[i] : 0 });
    return lines;
  }

  // ---------- unpack: the structure engine.js runs on ----------
  function unpack(d) {
    const P = projector(d.bbox);
    const G = { W: d.W, H: d.H, n: d.W * d.H, cell: d.cell };
    const zdm = b64dec(d.z, Int16Array);
    G.z = new Float32Array(G.n); for (let i = 0; i < G.n; i++) G.z[i] = zdm[i] / 10;
    G.cls = b64dec(d.cls, Uint8Array);
    const sea = distanceFrom(G, (i) => G.cls[i] === CLS.SEA);
    const riv = distanceFrom(G, (i) => G.cls[i] === CLS.RIVER);
    G.dc = sea.d; G.dr = riv.d;
    G.zr = new Float32Array(G.n);
    const hasRiver = riv.src.some((s) => s >= 0);
    for (let i = 0; i < G.n; i++) { G.zr[i] = riv.src[i] >= 0 ? G.z[riv.src[i]] : -1000; if (!isFinite(G.dc[i])) G.dc[i] = 1e7; if (!isFinite(G.dr[i])) G.dr[i] = 1e7; }
    // rain ponding: only the bottoms of real hollows collect water. A cell's share is 1 at the lowest (smoothed) ground
    // in its 1.1 km neighbourhood, falling to 0 at 0.6 m above it, scaled by the neighbourhood's relief (full at 1.5 m),
    // so dead-flat ground with nowhere for water to run to does not count as one big hollow. Radar heights are noisy,
    // so a looser rule would flood half the city in any rain.
    const zs = smoothLand(G, 1);
    G.low = new Float32Array(G.n);
    for (let y = 0; y < G.H; y++) for (let x = 0; x < G.W; x++) {
      const i = y * G.W + x; if (G.cls[i] !== CLS.LAND) continue;
      let m = Infinity, M = -Infinity;
      for (let v = Math.max(0, y - 5); v <= Math.min(G.H - 1, y + 5); v++) for (let u = Math.max(0, x - 5); u <= Math.min(G.W - 1, x + 5); u++) {
        const k = v * G.W + u; if (G.cls[k] === CLS.LAND) { if (zs[k] < m) m = zs[k]; if (zs[k] > M) M = zs[k]; }
      }
      G.low[i] = clamp(1 - (zs[i] - m) / 0.6, 0, 1) * clamp((M - m) / 1.5, 0, 1);
    }
    G.seaIdx = Int32Array.from(idxWhere(G.cls, CLS.SEA)); G.riverIdx = Int32Array.from(idxWhere(G.cls, CLS.RIVER));
    G.decay = {};
    const cellAt = (x, y) => clamp(Math.floor(y / G.cell), 0, G.H - 1) * G.W + clamp(Math.floor(x / G.cell), 0, G.W - 1);
    const nearestLand = (i0) => {
      if (G.cls[i0] === CLS.LAND) return i0;
      const gx = i0 % G.W, gy = Math.floor(i0 / G.W);
      for (let r = 1; r < 6; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const x = gx + dx, y = gy + dy; if (x < 0 || y < 0 || x >= G.W || y >= G.H) continue;
        if (G.cls[y * G.W + x] === CLS.LAND) return y * G.W + x;
      }
      return i0;
    };
    const xy = b64dec(d.nodes, Int32Array), pop = b64dec(d.pop, Int32Array);
    const sIdx = d.street ? b64dec(d.street, Int16Array) : null;
    const nodes = [];
    for (let i = 0; i < xy.length / 2; i++) {
      const x = xy[2 * i], y = xy[2 * i + 1], c = nearestLand(cellAt(x, y));
      nodes.push({ id: i, x, y, cell: c, z: G.z[c], dc: G.dc[c], dr: G.dr[c], base: G.zr[c] + 1.9, low: G.low[c], side: 0, pop: pop[i], street: sIdx && sIdx[i] >= 0 ? d.streets[sIdx[i]] : '' });
    }
    const ea = b64dec(d.edges, Int32Array), el = unpackLines(d.edgePts);
    const edges = [], adj = nodes.map(() => []);
    for (let i = 0; i < ea.length / 3; i++) {
      const a = ea[3 * i], b = ea[3 * i + 1], rank = ea[3 * i + 2] & 15, bridge = (ea[3 * i + 2] & 16) !== 0;
      const pts = Float32Array.from(el[i].pts);
      pts[0] = nodes[a].x; pts[1] = nodes[a].y; pts[pts.length - 2] = nodes[b].x; pts[pts.length - 1] = nodes[b].y;
      const cum = new Float32Array(pts.length / 2); for (let k = 1; k < cum.length; k++) cum[k] = cum[k - 1] + Math.hypot(pts[2 * k] - pts[2 * k - 2], pts[2 * k + 1] - pts[2 * k - 1]);
      const len = Math.max(1, cum[cum.length - 1]);
      // the land cells the street runs over decide when it closes; bridges stay open
      const cells = [];
      if (!bridge) { const seen = new Set(); walk(G, pts, G.cell / 2, (c) => { if (G.cls[c] === CLS.LAND && !seen.has(c)) { seen.add(c); cells.push(c); } }); }
      const e = { id: i, a, b, kind: rank >= ARTERIAL ? 'arterial' : 'local', rank, len, bridge, pts, cum, cells: Int32Array.from(cells) };
      edges.push(e); adj[a].push({ e: i, to: b }); adj[b].push({ e: i, to: a });
    }
    const pois = d.pois.map(([type, name, node, score]) => ({ type, name, node, score }));
    const draw = { roads: unpackLines(d.draw.roads), rivers: unpackLines(d.draw.rivers), water: unpackLines(d.draw.water), coast: unpackLines(d.draw.coast) };
    return {
      atlas: true, id: d.id, name: d.name, short: d.short, bbox: d.bbox, sea: d.sea, blurb: d.blurb, sources: d.sources,
      population: d.population, popNote: d.popNote, hasRiver,
      widthM: G.W * G.cell, heightM: G.H * G.cell, grid: G, nodes, edges, adj, pois, draw, proj: P,
      S: 300, // nominal spacing, used only for symbol sizes
    };
  }
  function idxWhere(arr, v) { const out = []; for (let i = 0; i < arr.length; i++) if (arr[i] === v) out.push(i); return out; }
  // mean ground height of land cells within r cells (summed-area table)
  function smoothLand(G, r) {
    const W = G.W, H = G.H, S = new Float64Array((W + 1) * (H + 1)), C = new Float64Array((W + 1) * (H + 1));
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, land = G.cls[i] === CLS.LAND ? 1 : 0, k = (y + 1) * (W + 1) + x + 1;
      S[k] = S[k - 1] + S[k - W - 1] - S[k - W - 2] + land * G.z[i];
      C[k] = C[k - 1] + C[k - W - 1] - C[k - W - 2] + land;
    }
    const out = new Float32Array(G.n);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - r), y0 = Math.max(0, y - r), x1 = Math.min(W, x + r + 1), y1 = Math.min(H, y + r + 1);
      const a = y1 * (W + 1) + x1, b = y0 * (W + 1) + x1, c = y1 * (W + 1) + x0, e = y0 * (W + 1) + x0;
      const cnt = C[a] - C[b] - C[c] + C[e];
      out[y * W + x] = cnt > 0 ? (S[a] - S[b] - S[c] + S[e]) / cnt : G.z[y * W + x];
    }
    return out;
  }

  // ---------- one call: fetch everything and build ----------
  async function fetchAndBuild(spec, opts = {}) {
    const G = makeGrid(spec.bbox, spec.cell || 100);
    const [osm, dem] = await Promise.all([
      fetchOSM(spec.bbox, opts),
      fetchTerrain(G, opts).catch((e) => { if (opts.progress) opts.progress(`Terrain tiles failed (${e.message}); using Open-Meteo…`); return fetchOpenMeteo(G, opts); }),
    ]);
    return build(spec, osm, dem, opts);
  }

  return { VERSION, CLS, PRESETS, projector, makeGrid, fetchOSM, fetchTerrain, fetchOpenMeteo, build, fetchAndBuild, unpack, classifyPOI, assembleRings, b64enc, b64dec };
}));
