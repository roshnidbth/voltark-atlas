/* VoltArk map renderer, shared by the prototype (app.js) and the video renderer (video.js). */
(function (root) {
  'use strict';
  const V = root.VoltArk;
  const ST = V.ST;

  function makeView(W, w, h, dpr) {
    const c = W.city; const x0 = -250, y0 = -250, ww = c.widthM + 500, hh = c.heightM + 900;
    const sc = Math.min(w / ww, h / hh);
    return { dpr: dpr || 1, w, h, sc, ox: (w - ww * sc) / 2 - x0 * sc, oy: (h - hh * sc) / 2 - y0 * sc };
  }
  const X = (v, x) => v.ox + x * v.sc;
  const Y = (v, y) => v.oy + y * v.sc;

  // land shaded by height, sea beyond the coast, the river channel
  function drawStatic(view, W) {
    const c = W.city;
    const cv = (typeof OffscreenCanvas !== 'undefined') ? new OffscreenCanvas(Math.round(view.w * view.dpr), Math.round(view.h * view.dpr)) : Object.assign(document.createElement('canvas'), { width: Math.round(view.w * view.dpr), height: Math.round(view.h * view.dpr) });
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
    const rad = c.S * view.sc * 0.62;
    for (const n of c.nodes) {
      const d = w.ac.depth[n.id * w.steps + s];
      if (d < 0.04) continue;
      g.fillStyle = `rgba(61,155,233,${Math.min(0.92, 0.28 + d / 1.4).toFixed(2)})`;
      g.beginPath(); g.arc(X(view, n.x), Y(view, n.y), rad, 0, 7); g.fill();
    }
    for (const e of c.edges) {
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
      const glyph = site.type === 'shelter' ? site.name.slice(-1) : site.type === 'health' ? '+' : site.type === 'water' ? 'W' : 'T';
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
