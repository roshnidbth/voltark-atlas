/* VoltArk map renderer, shared by the prototype (app.js) and the video renderer (video.js). */
(function (root) {
  'use strict';
  const V = root.VoltArk;
  const ST = V.ST;

  function makeView(W, w, h, dpr) {
    const c = W.city;
    const pad = c.atlas ? Math.max(c.widthM, c.heightM) * 0.03 : 250;
    const x0 = -pad, y0 = -pad, ww = c.widthM + 2 * pad, hh = c.heightM + (c.atlas ? 2 * pad : 900);
    const sc = Math.min(w / ww, h / hh);
    return { dpr: dpr || 1, w, h, sc, ox: (w - ww * sc) / 2 - x0 * sc, oy: (h - hh * sc) / 2 - y0 * sc };
  }
  const X = (v, x) => v.ox + x * v.sc;
  const Y = (v, y) => v.oy + y * v.sc;
  const canvas = (w, h) => ((typeof OffscreenCanvas !== 'undefined') ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h }));

  // ---------- real cities (VoltArk Atlas) ----------
  function lineTo(g, view, pts) {
    g.moveTo(X(view, pts[0]), Y(view, pts[1]));
    for (let i = 2; i < pts.length; i += 2) g.lineTo(X(view, pts[i]), Y(view, pts[i + 1]));
  }
  // opts.only draws one layer on a transparent canvas ('terrain', 'water', 'roads', 'coast', 'labels'), for the video
  function drawStaticAtlas(view, W, opts) {
    const c = W.city, G = c.grid, only = opts && opts.only;
    const want = (k) => !only || only === k;
    const cv = canvas(Math.round(view.w * view.dpr), Math.round(view.h * view.dpr));
    const g = cv.getContext('2d'); g.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    if (!only) { g.fillStyle = '#081d29'; g.fillRect(0, 0, view.w, view.h); }
    // terrain: land shaded by height within the city's own range, sea, rivers and lakes
    const land = []; for (let i = 0; i < G.n; i += 3) if (G.cls[i] === 0) land.push(G.z[i]);
    land.sort((a, b) => a - b);
    const lo = land.length ? land[Math.floor(land.length * 0.05)] : 0, hi = land.length ? land[Math.floor(land.length * 0.95)] : 10;
    const small = canvas(G.W, G.H); const sg = small.getContext('2d'); const im = sg.createImageData(G.W, G.H);
    for (let i = 0; i < G.n; i++) {
      const k = i * 4, cl = G.cls[i];
      let r, gg, b;
      if (cl === 1) { r = 13; gg = 53; b = 80; } else if (cl === 2 || cl === 3) { r = 27; gg = 91; b = 132; } else {
        const u = Math.max(0, Math.min(1, (G.z[i] - lo) / (hi - lo || 1)));
        r = 20 + 34 * u; gg = 48 + 40 * u; b = 50 + 26 * u;
      }
      im.data[k] = r; im.data[k + 1] = gg; im.data[k + 2] = b; im.data[k + 3] = 255;
    }
    sg.putImageData(im, 0, 0);
    g.imageSmoothingEnabled = true;
    if (want('terrain')) g.drawImage(small, X(view, 0), Y(view, 0), G.W * G.cell * view.sc, G.H * G.cell * view.sc);
    g.save(); g.beginPath(); g.rect(X(view, 0), Y(view, 0), c.widthM * view.sc, c.heightM * view.sc); g.clip(); // the box the data covers
    if (want('water')) {
      g.fillStyle = '#1b5b84';
      for (const r of c.draw.water) { if (r.pts.length < 6) continue; g.beginPath(); lineTo(g, view, r.pts); g.closePath(); g.fill(); }
      g.strokeStyle = '#1b5b84'; g.lineCap = 'round'; g.lineJoin = 'round';
      for (const r of c.draw.rivers) { g.lineWidth = Math.max(1.5, (r.k || 30) * view.sc); g.beginPath(); lineTo(g, view, r.pts); g.stroke(); }
    }
    // streets, minor first
    const style = [[1, 'rgba(190,215,212,.20)', 0.7], [2, 'rgba(190,215,212,.26)', 0.8], [3, 'rgba(205,225,221,.40)', 1.2], [4, 'rgba(215,232,228,.58)', 1.7]];
    if (want('roads')) for (const [rank, col, wd] of style) {
      g.strokeStyle = col; g.lineWidth = wd; g.beginPath();
      for (const r of c.draw.roads) if ((r.k >= 4 ? 4 : r.k) === rank) lineTo(g, view, r.pts);
      g.stroke();
    }
    if (want('coast')) {
      g.strokeStyle = 'rgba(127,211,255,.45)'; g.lineWidth = 1;
      g.beginPath(); for (const r of c.draw.coast) lineTo(g, view, r.pts); g.stroke();
    }
    g.restore();
    if (!want('labels')) return cv;
    // labels: the sea at the middle of its cells, the city near the middle of its junctions
    g.font = '600 13px Barlow, sans-serif'; g.fillStyle = 'rgba(234,243,241,.55)'; g.textAlign = 'center';
    if (c.sea) {
      // the open sea: the sea cell farthest from any land (an estuary or harbour counts as sea but is no place for the label)
      const far = new Float32Array(G.n).fill(Infinity), q = [];
      for (let i = 0; i < G.n; i++) if (G.cls[i] !== 1) { far[i] = 0; q.push(i); }
      for (let h = 0; h < q.length; h++) {
        const i = q[h], x = i % G.W;
        for (const j of [x > 0 ? i - 1 : -1, x < G.W - 1 ? i + 1 : -1, i - G.W, i + G.W]) if (j >= 0 && j < G.n && far[j] === Infinity) { far[j] = far[i] + 1; q.push(j); }
      }
      let best = -1, bd = 3;
      for (let i = 0; i < G.n; i++) if (G.cls[i] === 1 && far[i] !== Infinity && far[i] > bd) { bd = far[i]; best = i; }
      if (best >= 0) {
        const tw = g.measureText(c.sea).width / 2 + 8;
        const x0 = X(view, 0), x1 = X(view, c.widthM), y0 = Y(view, 0), y1 = Y(view, c.heightM);
        g.fillText(c.sea, Math.max(x0 + tw, Math.min(x1 - tw, X(view, (best % G.W + 0.5) * G.cell))), Math.max(y0 + 16, Math.min(y1 - 8, Y(view, (Math.floor(best / G.W) + 0.5) * G.cell))));
      }
    }
    g.textAlign = 'left';
    g.fillText(`${c.short || c.name} · map data © OpenStreetMap contributors`, 10, view.h - 10);
    return cv;
  }
  function floodLayer(w, t) {
    const c = w.city, G = c.grid;
    const s = Math.min(w.steps - 1, Math.floor(t * 12));
    if (w.__fl && w.__fl.s === s) return w.__fl.cv;
    const d = V.floodGrid(w, t, true);
    const cv = (w.__fl && w.__fl.cv) || canvas(G.W, G.H);
    const g = cv.getContext('2d'); const im = g.createImageData(G.W, G.H);
    for (let i = 0; i < G.n; i++) {
      const v = d[i]; if (v < 0.1 || G.cls[i] !== 0) continue; // a few centimetres of rain water is not drawn
      const k = i * 4; im.data[k] = 61; im.data[k + 1] = 155; im.data[k + 2] = 233; im.data[k + 3] = Math.round(255 * Math.min(0.9, 0.12 + v / 1.1));
    }
    g.putImageData(im, 0, 0);
    w.__fl = { s, cv };
    return cv;
  }

  // land shaded by height, sea beyond the coast, the river channel
  function drawStatic(view, W, opts) {
    if (W.city.atlas) return drawStaticAtlas(view, W, opts);
    const c = W.city;
    const cv = canvas(Math.round(view.w * view.dpr), Math.round(view.h * view.dpr));
    const g = cv.getContext('2d'); g.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    g.fillStyle = '#0d3550'; g.fillRect(0, 0, view.w, view.h);
    const half = c.S * view.sc * 0.56;
    for (const n of c.nodes) {
      const k = Math.min(1, n.z / 8);
      g.fillStyle = `rgb(${Math.round(20 + 26 * k)},${Math.round(50 + 34 * k)},${Math.round(54 + 26 * k)})`;
      g.fillRect(X(view, n.x) - half, Y(view, n.y) - half, half * 2, half * 2);
    }
    g.beginPath();
    for (let x = -300; x <= c.widthM + 300; x += 50) g.lineTo(X(view, x), Y(view, c.coastY(x)));
    g.lineTo(X(view, c.widthM + 300), view.h + 10); g.lineTo(X(view, -300), view.h + 10); g.closePath();
    g.fillStyle = '#0d3550'; g.fill();
    g.strokeStyle = 'rgba(127,211,255,.35)'; g.lineWidth = 1; g.stroke();
    g.beginPath();
    for (let y = -300; y <= c.heightM + 600; y += 40) g.lineTo(X(view, c.riverX(y)), Y(view, y));
    g.strokeStyle = '#1b5b84'; g.lineWidth = Math.max(3, 150 * view.sc); g.lineCap = 'round'; g.stroke();
    g.font = '600 12px Barlow, sans-serif'; g.fillStyle = 'rgba(234,243,241,.55)';
    g.fillText('Bay of Bengal', X(view, c.widthM * 0.06), Y(view, c.heightM + 560));
    g.fillText('River', X(view, c.riverX(300)) + 10, Y(view, 300));
    return cv;
  }

  function busColor(stt, load) {
    if (stt === ST.STRANDED) return '#ff6a55';
    if (stt === ST.POWER) return '#ffe14d';
    if (stt === ST.CHARGE || stt === ST.HUB) return '#7fd3ff';
    if (stt === ST.PARK) return '#6f8f8c';
    if (load > 0 || stt === ST.BOARD || stt === ST.UNLOAD) return '#ffffff';
    return '#9fd0ff';
  }
  function siteNeeds(P, site, t) {
    if (t < P.gridFail + site.backupH || t >= P.gridFail + P.outageHours) return false;
    return site.type !== 'shelter' || site.occ > 0;
  }
  function frameAt(r, t) { return r.frames[Math.max(0, Math.min(r.frames.length - 1, Math.round(t * 12)))]; }

  // one moment of one run: flood, roads, waiting people, depots, sites and buses
  function drawFrame(g, view, r, t, staticCv, opts) {
    const o = opts || {};
    const w = r.W, c = w.city, f = frameAt(r, t), P = r.P;
    g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(staticCv, 0, 0);
    g.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    const s = Math.min(w.steps - 1, Math.floor(t * 12));
    if (c.atlas) {
      g.imageSmoothingEnabled = true;
      g.drawImage(floodLayer(w, t), X(view, 0), Y(view, 0), c.grid.W * c.grid.cell * view.sc, c.grid.H * c.grid.cell * view.sc);
      // only streets that are under water, or that the forecast closes within 2 h, are drawn over the street map
      const shut = [], soonL = [];
      for (const e of c.edges) {
        if (w.ac.closed[e.id * w.steps + s] === 1) { shut.push(e); continue; }
        if (t < P.windStop) for (let k = s; k < Math.min(w.steps, s + 24); k++) if (w.fc.closed[e.id * w.steps + k]) { soonL.push(e); break; }
      }
      g.lineWidth = 2; g.strokeStyle = '#ff9f43'; g.beginPath(); for (const e of soonL) lineTo(g, view, e.pts); g.stroke();
      g.setLineDash([4, 3]); g.strokeStyle = '#ff6a55'; g.beginPath(); for (const e of shut) lineTo(g, view, e.pts); g.stroke();
      g.setLineDash([]);
    }
    const rad = c.S * view.sc * 0.62;
    if (!c.atlas) for (const n of c.nodes) {
      const d = w.ac.depth[n.id * w.steps + s];
      if (d < 0.04) continue;
      g.fillStyle = `rgba(61,155,233,${Math.min(0.92, 0.28 + d / 1.4).toFixed(2)})`;
      g.beginPath(); g.arc(X(view, n.x), Y(view, n.y), rad, 0, 7); g.fill();
    }
    if (!c.atlas) for (const e of c.edges) {
      const A = c.nodes[e.a], B = c.nodes[e.b];
      const closed = w.ac.closed[e.id * w.steps + s] === 1;
      let soon = false;
      if (!closed && t < P.windStop) for (let k = s; k < Math.min(w.steps, s + 24); k++) if (w.fc.closed[e.id * w.steps + k]) { soon = true; break; }
      g.beginPath(); g.moveTo(X(view, A.x), Y(view, A.y)); g.lineTo(X(view, B.x), Y(view, B.y));
      g.setLineDash(closed ? [4, 3] : []);
      g.strokeStyle = closed ? '#ff6a55' : soon ? '#ff9f43' : e.kind === 'arterial' ? 'rgba(210,230,226,.62)' : 'rgba(190,215,212,.34)';
      g.lineWidth = (e.kind === 'arterial' ? 2.4 : 1.3) + (closed || soon ? 0.6 : 0) + (e.bridge ? 1 : 0);
      g.stroke();
    }
    g.setLineDash([]);
    r.stops.forEach((st, j) => {
      const n = c.nodes[st.node]; const k = f.waiting[j];
      const wet = w.ac.depth[st.node * w.steps + s] > P.wadeLimit;
      g.beginPath();
      if (k > 0) {
        g.arc(X(view, n.x), Y(view, n.y), 2.2 + Math.sqrt(k) * 0.33, 0, 7);
        g.fillStyle = 'rgba(255,255,255,.88)'; g.fill();
        if (wet) { g.strokeStyle = '#ff6a55'; g.lineWidth = 2.5; g.stroke(); }
      } else { g.arc(X(view, n.x), Y(view, n.y), 2, 0, 7); g.fillStyle = 'rgba(255,255,255,.22)'; g.fill(); }
    });
    const sun = V.solarKW(P, t) > 1;
    for (const d of w.depots) {
      const n = c.nodes[d.node]; const x = X(view, n.x), y = Y(view, n.y);
      g.fillStyle = '#0c2124'; g.strokeStyle = '#7fd3ff'; g.lineWidth = 2;
      g.fillRect(x - 10, y - 10, 20, 20); g.strokeRect(x - 10, y - 10, 20, 20);
      g.fillStyle = '#7fd3ff'; g.font = '700 12px Barlow, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('D', x, y + 1);
      g.beginPath(); g.arc(x + 12, y - 12, 4.5, 0, 7); g.fillStyle = sun ? '#ffe14d' : '#4d6466'; g.fill();
    }
    r.sites.forEach((site, j) => {
      const n = c.nodes[site.node]; const x = X(view, n.x), y = Y(view, n.y);
      const lit = f.lit[j] > 0, own = f.lit[j] === 2;
      const needs = siteNeeds(P, site, t);
      g.save();
      if (lit) { g.shadowColor = '#ffe14d'; g.shadowBlur = own ? 8 : 16; }
      g.fillStyle = lit ? (own ? '#e0b84a' : '#ffe14d') : '#0c2124';
      g.strokeStyle = lit ? (own ? '#e0b84a' : '#ffe14d') : needs ? '#ff6a55' : '#eaf3f1';
      g.lineWidth = 2;
      g.beginPath();
      if (site.type === 'shelter') { if (g.roundRect) g.roundRect(x - 10, y - 10, 20, 20, 4); else g.rect(x - 10, y - 10, 20, 20); } else g.arc(x, y, 9, 0, 7);
      g.fill(); g.stroke(); g.restore();
      const glyph = site.type === 'shelter' ? (site.code || site.name.slice(-1)) : site.type === 'health' ? '+' : site.type === 'water' ? 'W' : 'T';
      g.fillStyle = lit ? '#1b1b0a' : '#eaf3f1'; g.font = `700 ${glyph.length > 1 ? 10 : 12}px Barlow, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(glyph, x, y + 1);
      if (site.type === 'shelter') {
        const occ = f.occ[j] / site.cap;
        g.fillStyle = 'rgba(0,0,0,.5)'; g.fillRect(x - 10, y + 12, 20, 4);
        g.fillStyle = occ > 1 ? '#ff9f43' : '#eaf3f1'; g.fillRect(x - 10, y + 12, 20 * Math.min(1, occ), 4);
      }
    });
    const slots = new Map();
    const nb = f.buses.length / 5;
    for (let j = 0; j < nb; j++) {
      let x = X(view, f.buses[j * 5]), y = Y(view, f.buses[j * 5 + 1]);
      const stt = f.buses[j * 5 + 2], load = f.buses[j * 5 + 3];
      if (stt !== ST.MOVE) {
        const key = Math.round(x) + ',' + Math.round(y); const i = slots.get(key) || 0; slots.set(key, i + 1);
        const ang = i * 1.15 + 0.6, rr = 16 + 5 * Math.floor(i / 6);
        x += Math.cos(ang) * rr; y += Math.sin(ang) * rr;
      }
      g.save();
      if (stt === ST.POWER) { g.shadowColor = '#ffe14d'; g.shadowBlur = 10; }
      g.fillStyle = busColor(stt, load); g.strokeStyle = o.highlight === j ? '#ff2d7a' : '#06110f'; g.lineWidth = o.highlight === j ? 3 : 1.2;
      g.beginPath(); if (g.roundRect) g.roundRect(x - 5.5, y - 3.5, 11, 7, 2); else g.rect(x - 5.5, y - 3.5, 11, 7); g.fill(); g.stroke();
      g.restore();
      if (stt === ST.STRANDED) {
        g.strokeStyle = '#ff6a55'; g.lineWidth = 2.2; g.beginPath();
        g.moveTo(x - 8, y - 8); g.lineTo(x + 8, y + 8); g.moveTo(x + 8, y - 8); g.lineTo(x - 8, y + 8); g.stroke();
      }
    }
    return f;
  }

  root.VoltArkMap = { makeView, drawStatic, drawFrame, busColor, siteNeeds, frameAt, X, Y };
})(typeof self !== 'undefined' ? self : this);
