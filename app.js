{
  const V = window.VoltArk;
  const ST = V.ST;
  const $ = (s) => document.querySelector(s);
  const COL = { usual: '#9aa9a7', clock: '#7fb3ff', voltark: '#ffe14d' };
  const STORE = 'voltark-inputs-v1';
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const nf = new Intl.NumberFormat('en-GB');
  const fmt = (n) => nf.format(Math.round(n));
  const pct = (v, d = 0) => (100 * v).toFixed(d) + '%';

  const FIELDS = [
    { k: 'buses', label: 'Electric buses in the fleet', min: 8, max: 48, step: 1, f: (v) => v, note: 'City buses taken off normal service for the evacuation.' },
    { k: 'batteryKWh', label: 'Battery per bus', min: 150, max: 350, step: 10, f: (v) => v + ' kWh', note: 'Indian 12 m e-buses mostly carry 150–250 kWh.' },
    { k: 'reserve', label: 'Battery held back for power', min: 0, max: 0.7, step: 0.05, f: (v) => pct(v), note: 'VoltArk only. More keeps sites powered longer but can cost evacuees.' },
    { k: 'exportKW', label: 'Export power per bus', min: 10, max: 80, step: 5, f: (v) => v + ' kW', note: 'Rating of the bidirectional charger or on-board inverter.' },
    { k: 'pvKWp', label: 'Solar on depot roofs', min: 0, max: 3000, step: 100, f: (v) => fmt(v) + ' kWp', note: 'Recharges buses in daylight while the grid is down.' },
    { k: 'outageHours', label: 'Grid outage', min: 24, max: 120, step: 6, f: (v) => v + ' h', note: 'From the pre-emptive shutdown to restoration.' },
    { k: 'forecastError', label: 'Flood worse than forecast', min: -0.2, max: 0.4, step: 0.05, f: (v) => (v >= 0 ? '+' : '') + pct(v), note: 'Tests how each plan copes with a bad forecast.' },
    { k: 'safetyMargin', label: 'Flood-clock safety margin', min: 0, max: 2, step: 0.25, f: (v) => Math.round(v * 60) + ' min', note: 'How long before its forecast closure a road is dropped from plans.' },
    { k: 'needShare', label: 'Zone residents who need a bus', min: 0.05, max: 0.12, step: 0.01, f: (v) => pct(v), note: 'No car, no lift, or unable to walk to a shelter.' },
  ];
  const BASE = Object.fromEntries(FIELDS.map((x) => [x.k, V.DEFAULTS[x.k]]));

  let P = Object.assign({}, BASE);
  try { const s = JSON.parse(localStorage.getItem(STORE) || 'null'); if (s) for (const x of FIELDS) if (typeof s[x.k] === 'number') P[x.k] = s[x.k]; } catch (e) { /* storage unavailable */ }

  let runs = null, front = null, strat = 'voltark', t = 0, playing = false, last = 0, tour = null, view = null, staticCv = null, dirty = true;
  const W = () => runs.voltark.W;
  const run = () => runs[strat];
  const frameAt = (r, tt) => r.frames[Math.max(0, Math.min(r.frames.length - 1, Math.round(tt * 12)))];

  // ---------- strategy picker ----------
  const seg = $('#seg');
  seg.innerHTML = Object.values(V.STRATEGIES).map((s) => `<button type="button" role="tab" data-k="${s.key}" aria-selected="${s.key === strat}">${s.label}</button>`).join('');
  seg.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setStrat(b.dataset.k); });
  function setStrat(k) {
    strat = k;
    for (const b of seg.querySelectorAll('button')) b.setAttribute('aria-selected', String(b.dataset.k === k));
    $('#blurb').textContent = V.STRATEGIES[k].blurb;
    dirty = true;
  }

  // ---------- inputs ----------
  const form = $('#form');
  form.innerHTML = FIELDS.map((x) => `<div class="field"><label for="f-${x.k}">${x.label}<output id="o-${x.k}"></output></label>
    <input id="f-${x.k}" type="range" min="${x.min}" max="${x.max}" step="${x.step}" value="${P[x.k]}"><small>${x.note}</small></div>`).join('');
  const syncOut = () => { for (const x of FIELDS) $('#o-' + x.k).textContent = x.f(Number($('#f-' + x.k).value)); };
  form.addEventListener('input', syncOut);
  form.addEventListener('submit', (e) => e.preventDefault());
  syncOut();
  $('#run').addEventListener('click', () => {
    for (const x of FIELDS) P[x.k] = Number($('#f-' + x.k).value);
    try { localStorage.setItem(STORE, JSON.stringify(P)); } catch (e) { /* ignore */ }
    compute();
  });
  $('#reset').addEventListener('click', () => {
    P = Object.assign({}, BASE);
    for (const x of FIELDS) $('#f-' + x.k).value = P[x.k];
    syncOut();
    try { localStorage.removeItem(STORE); } catch (e) { /* ignore */ }
    compute();
  });

  function compute(done) {
    $('#busy').hidden = false;
    $('#runmsg').textContent = 'Running…';
    setTimeout(() => {
      const t0 = performance.now();
      runs = V.compare(P);
      front = V.frontier(P, [...new Set([0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, P.reserve])].sort((x, y) => x - y));
      $('#busy').hidden = true;
      $('#runmsg').textContent = `${3 + front.length} full storms simulated in ${((performance.now() - t0) / 1000).toFixed(1)} s.`;
      layout();
      renderAll();
      if (done) done();
    }, 40);
  }

  // ---------- headline figures ----------
  function renderFigs() {
    const u = runs.usual.kpi, v = runs.voltark.kpi;
    const figs = [
      [pct(v.evacuated / v.needTotal, 1), 'of people who need a bus are evacuated', `Business as usual: ${pct(u.evacuated / u.needTotal, 1)}`],
      [fmt(v.leftBehind), 'people left behind', `Business as usual: ${fmt(u.leftBehind)}`],
      [String(v.busesStranded), 'buses trapped by floodwater', `Business as usual: ${u.busesStranded}, with ${fmt(u.trapped)} people aboard`],
      [pct(v.essCoverage), `of essential load powered through a ${P.outageHours} h blackout`, 'Business as usual: none from the fleet'],
      [fmt(v.dieselL), 'litres of diesel not trucked in', `${(v.co2Kg / 1000).toFixed(1)} t of CO₂ avoided`],
    ];
    $('#figs').innerHTML = figs.map(([b, s, m]) => `<div class="fig"><b>${b}</b><span>${s}</span><small>${m}</small></div>`).join('');
  }

  // ---------- map ----------
  function layout() {
    const cv = $('#map'); const r = cv.getBoundingClientRect();
    if (!runs || r.width < 10) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
    const c = W().city; const x0 = -250, y0 = -250, ww = c.widthM + 500, hh = c.heightM + 900;
    const sc = Math.min(r.width / ww, r.height / hh);
    view = { dpr, w: r.width, h: r.height, sc, ox: (r.width - ww * sc) / 2 - x0 * sc, oy: (r.height - hh * sc) / 2 - y0 * sc };
    buildStatic();
    dirty = true;
  }
  const X = (x) => view.ox + x * view.sc;
  const Y = (y) => view.oy + y * view.sc;

  function buildStatic() {
    const c = W().city;
    staticCv = document.createElement('canvas'); staticCv.width = view.w * view.dpr; staticCv.height = view.h * view.dpr;
    const g = staticCv.getContext('2d'); g.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    g.fillStyle = '#0d3550'; g.fillRect(0, 0, view.w, view.h);
    const half = c.S * view.sc * 0.56;
    for (const n of c.nodes) {
      const k = Math.min(1, n.z / 8);
      g.fillStyle = `rgb(${Math.round(20 + 26 * k)},${Math.round(50 + 34 * k)},${Math.round(54 + 26 * k)})`;
      g.fillRect(X(n.x) - half, Y(n.y) - half, half * 2, half * 2);
    }
    // sea beyond the coastline
    g.beginPath();
    for (let x = -300; x <= c.widthM + 300; x += 50) g.lineTo(X(x), Y(c.coastY(x)));
    g.lineTo(X(c.widthM + 300), view.h + 10); g.lineTo(X(-300), view.h + 10); g.closePath();
    g.fillStyle = '#0d3550'; g.fill();
    g.strokeStyle = 'rgba(127,211,255,.35)'; g.lineWidth = 1; g.stroke();
    // river
    g.beginPath();
    for (let y = -300; y <= c.heightM + 600; y += 40) g.lineTo(X(c.riverX(y)), Y(y));
    g.strokeStyle = '#1b5b84'; g.lineWidth = Math.max(3, 150 * view.sc); g.lineCap = 'round'; g.stroke();
    g.font = '600 12px Barlow, sans-serif'; g.fillStyle = 'rgba(234,243,241,.55)';
    g.fillText('Bay', X(c.widthM * 0.08), Y(c.heightM + 520));
    g.fillText('River', X(c.riverX(300)) + 10, Y(300));
  }

  function drawMap() {
    if (!view || !runs) return;
    const cv = $('#map'); const g = cv.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(staticCv, 0, 0);
    g.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    const w = W(), c = w.city, r = run(), f = frameAt(r, t);
    // flood water
    const rad = c.S * view.sc * 0.62;
    for (const n of c.nodes) {
      const d = V.depthAt(w, n.id, t, true);
      if (d < 0.04) continue;
      g.fillStyle = `rgba(61,155,233,${Math.min(0.92, 0.28 + d / 1.4).toFixed(2)})`;
      g.beginPath(); g.arc(X(n.x), Y(n.y), rad, 0, 7); g.fill();
    }
    // roads: open, closing within 2 h on the forecast, closed now
    const s = Math.min(w.steps - 1, Math.floor(t * 12));
    for (const e of c.edges) {
      const A = c.nodes[e.a], B = c.nodes[e.b];
      const closed = w.ac.closed[e.id * w.steps + s] === 1;
      let soon = false;
      if (!closed) for (let k = s; k < Math.min(w.steps, s + 24); k++) if (w.fc.closed[e.id * w.steps + k]) { soon = true; break; }
      g.beginPath(); g.moveTo(X(A.x), Y(A.y)); g.lineTo(X(B.x), Y(B.y));
      g.setLineDash(closed ? [4, 3] : []);
      g.strokeStyle = closed ? '#ff6a55' : soon ? '#ff9f43' : e.kind === 'arterial' ? 'rgba(210,230,226,.62)' : 'rgba(190,215,212,.34)';
      g.lineWidth = (e.kind === 'arterial' ? 2.4 : 1.3) + (closed || soon ? 0.6 : 0) + (e.bridge ? 1 : 0);
      g.stroke();
    }
    g.setLineDash([]);
    // waiting people
    r.stops.forEach((st, j) => {
      const n = c.nodes[st.node]; const k = f.waiting[j];
      const wet = V.depthAt(w, st.node, t, true) > w.P.wadeLimit;
      g.beginPath();
      if (k > 0) {
        g.arc(X(n.x), Y(n.y), 2.2 + Math.sqrt(k) * 0.33, 0, 7);
        g.fillStyle = 'rgba(255,255,255,.88)'; g.fill();
        if (wet) { g.strokeStyle = '#ff6a55'; g.lineWidth = 2.5; g.stroke(); }
      } else { g.arc(X(n.x), Y(n.y), 2, 0, 7); g.fillStyle = 'rgba(255,255,255,.22)'; g.fill(); }
    });
    // depots
    for (const d of w.depots) {
      const n = c.nodes[d.node]; const x = X(n.x), y = Y(n.y);
      g.fillStyle = '#0c2124'; g.strokeStyle = '#7fd3ff'; g.lineWidth = 2;
      g.fillRect(x - 10, y - 10, 20, 20); g.strokeRect(x - 10, y - 10, 20, 20);
      g.fillStyle = '#7fd3ff'; g.font = '700 12px Barlow, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('D', x, y + 1);
      const sun = V.solarKW(Object.assign({}, V.DEFAULTS, P), t) > 1;
      g.beginPath(); g.arc(x + 12, y - 12, 4.5, 0, 7); g.fillStyle = sun ? '#ffe14d' : '#4d6466'; g.fill();
    }
    // shelters and critical sites
    r.sites.forEach((site, j) => {
      const n = c.nodes[site.node]; const x = X(n.x), y = Y(n.y);
      const lit = f.lit[j] === 1;
      const needs = siteNeeds(site, t);
      g.save();
      if (lit) { g.shadowColor = '#ffe14d'; g.shadowBlur = 16; }
      g.fillStyle = lit ? '#ffe14d' : '#0c2124';
      g.strokeStyle = lit ? '#ffe14d' : needs ? '#ff6a55' : '#eaf3f1';
      g.lineWidth = 2;
      g.beginPath();
      if (site.type === 'shelter') g.roundRect(x - 10, y - 10, 20, 20, 4); else g.arc(x, y, 9, 0, 7);
      g.fill(); g.stroke(); g.restore();
      g.fillStyle = lit ? '#1b1b0a' : '#eaf3f1'; g.font = '700 12px Barlow, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      const glyph = site.type === 'shelter' ? site.name.slice(-1) : site.type === 'health' ? '+' : site.type === 'water' ? 'W' : 'T';
      g.fillText(glyph, x, y + 1);
      if (site.type === 'shelter') {
        const occ = f.occ[j] / site.cap;
        g.fillStyle = 'rgba(0,0,0,.5)'; g.fillRect(x - 10, y + 12, 20, 4);
        g.fillStyle = '#eaf3f1'; g.fillRect(x - 10, y + 12, 20 * Math.min(1, occ), 4);
      }
    });
    // buses
    const slots = new Map();
    const n = f.buses.length / 5;
    for (let j = 0; j < n; j++) {
      let x = X(f.buses[j * 5]), y = Y(f.buses[j * 5 + 1]);
      const stt = f.buses[j * 5 + 2], load = f.buses[j * 5 + 3];
      if (stt !== ST.MOVE) {
        const key = Math.round(x) + ',' + Math.round(y); const i = slots.get(key) || 0; slots.set(key, i + 1);
        const ang = i * 1.15 + 0.6, rr = 16 + 5 * Math.floor(i / 6);
        x += Math.cos(ang) * rr; y += Math.sin(ang) * rr;
      }
      g.save();
      const col = busColor(stt, load);
      if (stt === ST.POWER) { g.shadowColor = '#ffe14d'; g.shadowBlur = 10; }
      g.fillStyle = col; g.strokeStyle = '#06110f'; g.lineWidth = 1.2;
      g.beginPath(); g.roundRect(x - 5.5, y - 3.5, 11, 7, 2); g.fill(); g.stroke();
      g.restore();
      if (stt === ST.STRANDED) {
        g.strokeStyle = '#ff6a55'; g.lineWidth = 2.2; g.beginPath();
        g.moveTo(x - 8, y - 8); g.lineTo(x + 8, y + 8); g.moveTo(x + 8, y - 8); g.lineTo(x - 8, y + 8); g.stroke();
      }
    }
    drawOverlay(r, f);
  }

  function busColor(stt, load) {
    if (stt === ST.STRANDED) return '#ff6a55';
    if (stt === ST.POWER) return '#ffe14d';
    if (stt === ST.CHARGE || stt === ST.HUB) return '#7fd3ff';
    if (stt === ST.PARK) return '#6f8f8c';
    if (load > 0 || stt === ST.BOARD || stt === ST.UNLOAD) return '#ffffff';
    return '#9fd0ff';
  }
  function siteNeeds(site, tt) {
    const p = run().P;
    if (tt < p.gridFail + site.backupH || tt >= p.gridFail + p.outageHours) return false;
    return site.type !== 'shelter' || site.occ > 0;
  }

  function drawOverlay(r, f) {
    const p = r.P;
    const { day, hour } = V.clockOf(p, t);
    const hh = Math.floor(hour), mm = Math.floor((hour - hh) * 60);
    const rel = t < p.landfall ? `Landfall in ${dur(p.landfall - t)}` : `${dur(t - p.landfall)} after landfall`;
    $('#clock').innerHTML = `<b>Day ${day} · ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}</b><span>${rel}</span>`;
    const grid = t < p.gridFail || t >= p.gridFail + p.outageHours;
    const gale = t >= p.windStop && t < p.windResume;
    const ser = r.series[Math.min(r.series.length - 1, Math.round(t * 4))];
    $('#badges').innerHTML = [
      `<span class="badge ${grid ? '' : 'bad'}">${grid ? 'Grid on' : 'Grid off'}</span>`,
      `<span class="badge ${gale ? 'bad' : ''}">${gale ? 'Gale: every bus must be parked' : t < p.windStop ? `Driving allowed for ${dur(p.windStop - t)}` : 'Roads open to buses'}</span>`,
      `<span class="badge">${pct(ser.closed)} of roads under water</span>`,
    ].join('');
    // live numbers
    let waiting = 0; for (const k of f.waiting) waiting += k;
    let energy = 0; const nb = f.buses.length / 5; for (let j = 0; j < nb; j++) energy += f.buses[j * 5 + 4];
    const needSites = r.sites.filter((s) => siteNeeds(s, t)).length;
    const litN = f.lit.reduce((a, b) => a + b, 0);
    $('#live').innerHTML = [
      [fmt(ser.evacuated), 'people in shelters'],
      [fmt(waiting), t < p.windStop ? 'still waiting at stops' : 'left behind in the flood zone'],
      [fmt(energy * p.batteryKWh / 1000) + ' MWh', 'left in the fleet'],
      [needSites ? `${litN} of ${needSites}` : '—', 'sites without grid, powered'],
    ].map(([b, s]) => `<div><b>${b}</b><span>${s}</span></div>`).join('');
    const counts = {};
    for (let j = 0; j < nb; j++) { const s = f.buses[j * 5 + 2], l = f.buses[j * 5 + 3]; const k = s === ST.STRANDED ? 'x' : s === ST.POWER ? 'p' : (s === ST.CHARGE || s === ST.HUB) ? 'c' : s === ST.PARK ? 'k' : (l > 0 || s === ST.BOARD || s === ST.UNLOAD) ? 'l' : 'e'; counts[k] = (counts[k] || 0) + 1; }
    const rows = [['e', '#9fd0ff', 'Empty, heading to a stop'], ['l', '#ffffff', 'Carrying evacuees'], ['p', '#ffe14d', 'Powering a site'], ['c', '#7fd3ff', 'Charging (grid or solar)'], ['k', '#6f8f8c', 'Parked at a depot'], ['x', '#ff6a55', 'Trapped by water or flat']];
    $('#fleet').innerHTML = rows.map(([k, c, l]) => `<div><i style="background:${c}"></i>${l}<em>${counts[k] || 0}</em></div>`).join('');
    $('#scrub').value = t;
  }
  const dur = (h) => { const m = Math.round(h * 60), H = Math.floor(m / 60), M = m % 60; return H ? `${H} h ${String(M).padStart(2, '0')} min` : `${M} min`; };

  // tooltip
  $('#map').addEventListener('mousemove', (e) => {
    if (!runs || !view) return;
    const rc = e.currentTarget.getBoundingClientRect(); const mx = e.clientX - rc.left, my = e.clientY - rc.top;
    const w = W(), c = w.city, r = run(), f = frameAt(r, t);
    let best = null, bd = 16;
    r.sites.forEach((s, j) => { const n = c.nodes[s.node]; const d = Math.hypot(X(n.x) - mx, Y(n.y) - my); if (d < bd) { bd = d; best = { kind: 'site', s, j }; } });
    r.stops.forEach((s, j) => { const n = c.nodes[s.node]; const d = Math.hypot(X(n.x) - mx, Y(n.y) - my); if (d < bd) { bd = d; best = { kind: 'stop', s, j }; } });
    w.depots.forEach((d0) => { const n = c.nodes[d0.node]; const d = Math.hypot(X(n.x) - mx, Y(n.y) - my); if (d < bd) { bd = d; best = { kind: 'depot', s: d0 }; } });
    const tip = $('#tip');
    if (!best) { tip.hidden = true; return; }
    let html = '';
    if (best.kind === 'site') {
      const s = best.s; const T = V.SITE_TYPES[s.type];
      html = `<b>${esc(s.name)}</b><br>${esc(T.label)}`;
      if (s.type === 'shelter') html += `<br>${fmt(f.occ[best.j])} of ${fmt(s.cap)} places taken`;
      if (s.essDem > 0) html += `<br>Essential energy supplied over the outage: ${pct(s.essSrv / s.essDem)}`;
      if (s.backupH) html += `<br>Own backup: ${s.backupH} h`;
    } else if (best.kind === 'stop') {
      const s = best.s; const cut = w.cutF[s.node];
      html = `<b>Evacuation stop</b><br>${fmt(f.waiting[best.j])} of ${fmt(s.need)} people still to collect<br>${fmt(s.needV)} need help boarding`;
      html += `<br>Flood clock: ${isFinite(cut) ? 'street floods at ' + clockStr(cut) : 'stays passable'}`;
    } else html = `<b>${esc(best.s.name)}</b><br>Grid chargers until the shutdown, then solar charging in daylight`;
    tip.innerHTML = html; tip.hidden = false;
    tip.style.left = Math.min(mx + 14, rc.width - 250) + 'px'; tip.style.top = Math.min(my + 14, rc.height - 110) + 'px';
  });
  $('#map').addEventListener('mouseleave', () => { $('#tip').hidden = true; });
  const spoken = (tt) => { const { hour } = V.clockOf(run().P, tt); const h = Math.round(hour) % 24; return h === 0 ? 'midnight' : h === 12 ? 'noon' : h < 12 ? `${h} in the morning` : h < 18 ? `${h - 12} in the afternoon` : `${h - 12} at night`; };
  const clockStr = (tt) => { const { day, hour } = V.clockOf(run().P, tt); const hh = Math.floor(hour); return `day ${day}, ${String(hh).padStart(2, '0')}:${String(Math.floor((hour - hh) * 60)).padStart(2, '0')}`; };
  const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

  // ---------- comparison ----------
  function renderCompare() {
    const ks = Object.keys(V.STRATEGIES);
    const M = [
      { h: 'Evacuated', f: (k) => k.evacuated / k.needTotal, s: (v) => pct(v, 1), max: 1 },
      { h: 'Older and disabled residents evacuated', f: (k) => k.evacuatedV / k.needV, s: (v) => pct(v, 1), max: 1 },
      { h: 'People left behind', f: (k) => k.leftBehind, s: fmt },
      { h: 'Buses trapped by water', f: (k) => k.busesStranded, s: (v) => String(v) },
      { h: 'Bus-hours driven in gale-force wind', f: (k) => k.stormBusH, s: (v) => v.toFixed(1) },
      { h: 'Essential load powered in the blackout', f: (k) => k.essCoverage, s: (v) => pct(v), max: 1 },
    ];
    $('#cmp').innerHTML = M.map((m) => {
      const vals = ks.map((k) => m.f(runs[k].kpi));
      const max = m.max || Math.max(1e-9, ...vals);
      return `<div class="metric"><h3>${m.h}</h3>${ks.map((k, i) => `<div class="row"><span>${V.STRATEGIES[k].label}</span><span class="bar"><i style="width:${(100 * vals[i] / max).toFixed(1)}%;background:${COL[k]}"></i></span><b>${m.s(vals[i])}</b></div>`).join('')}</div>`;
    }).join('');
  }

  // ---------- charts ----------
  function chart(svg, o) {
    const w = svg.clientWidth || 600, h = svg.clientHeight || 240;
    const L = 52, R = 14, T = 12, B = 30;
    const sx = (x) => L + (x - o.x[0]) / (o.x[1] - o.x[0]) * (w - L - R);
    const sy = (y) => h - B - (y - o.y[0]) / (o.y[1] - o.y[0]) * (h - T - B);
    let out = '';
    for (const b of o.bands || []) out += `<rect x="${sx(b.x0)}" y="${T}" width="${Math.max(0, sx(b.x1) - sx(b.x0))}" height="${h - T - B}" fill="${b.c}"/><text x="${sx(b.x0) + 4}" y="${T + 14}">${b.l}</text>`;
    for (const yt of o.yt) out += `<line x1="${L}" x2="${w - R}" y1="${sy(yt)}" y2="${sy(yt)}" stroke="#24494e"/><text x="${L - 6}" y="${sy(yt) + 4}" text-anchor="end">${o.yf(yt)}</text>`;
    for (const xt of o.xt) out += `<text x="${sx(xt)}" y="${h - 10}" text-anchor="middle">${o.xf(xt)}</text>`;
    for (const s of o.series) {
      const d = s.pts.map((p, i) => `${i ? 'L' : 'M'}${sx(p[0]).toFixed(1)},${sy(p[1]).toFixed(1)}`).join('');
      if (s.fill) out += `<path d="${d}L${sx(s.pts[s.pts.length - 1][0])},${sy(o.y[0])}L${sx(s.pts[0][0])},${sy(o.y[0])}Z" fill="${s.fill}"/>`;
      out += `<path d="${d}" fill="none" stroke="${s.c}" stroke-width="${s.w || 2.5}" stroke-linejoin="round"/>`;
      if (s.dots) for (const p of s.pts) out += `<circle cx="${sx(p[0])}" cy="${sy(p[1])}" r="4" fill="${s.c}"/>`;
      if (s.label) { const p = s.pts[s.labelAt != null ? s.labelAt : s.pts.length - 1]; out += `<text class="lab" x="${sx(p[0]) + (s.dx || -6)}" y="${sy(p[1]) + (s.dy || -8)}" text-anchor="end" fill="${s.c}" style="fill:${s.c}">${s.label}</text>`; }
    }
    for (const m of o.rings || []) out += `<circle cx="${sx(m[0])}" cy="${sy(m[1])}" r="8" fill="none" stroke="#eaf3f1" stroke-width="2"/>`;
    if (o.cursor != null) out += `<line x1="${sx(o.cursor)}" x2="${sx(o.cursor)}" y1="${T}" y2="${h - B}" stroke="#eaf3f1" stroke-dasharray="3 3"/>`;
    svg.innerHTML = out;
  }

  function renderFrontier() {
    const xs = front.map((f) => f.reserve);
    const ev = front.map((f) => f.evacuated);
    const lo = Math.floor(Math.min(...ev) / 500) * 500, hi = Math.ceil(front[0].needTotal / 500) * 500;
    const near = front.reduce((a, f) => (Math.abs(f.reserve - P.reserve) < Math.abs(a.reserve - P.reserve) ? f : a), front[0]);
    const xt = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7].filter((x) => x <= xs[xs.length - 1] + 1e-9);
    chart($('#fr1'), {
      x: [0, xs[xs.length - 1]], y: [lo, hi], xt, xf: (x) => pct(x), yt: ticks(lo, hi, 4), yf: fmt,
      series: [{ pts: front.map((f) => [f.reserve, f.evacuated]), c: COL.voltark, dots: true },
        { pts: [[0, front[0].needTotal], [xs[xs.length - 1], front[0].needTotal]], c: '#a7c0bd', w: 1, label: 'Everyone who needs a bus', dy: 16 }],
      rings: [[near.reserve, near.evacuated]],
    });
    chart($('#fr2'), {
      x: [0, xs[xs.length - 1]], y: [0, 1], xt, xf: (x) => pct(x), yt: [0, 0.25, 0.5, 0.75, 1], yf: (v) => pct(v),
      series: [{ pts: front.map((f) => [f.reserve, f.essCoverage]), c: COL.voltark, dots: true }],
      rings: [[near.reserve, near.essCoverage]],
    });
  }
  function ticks(lo, hi, n) { const step = niceStep((hi - lo) / n); const out = []; for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(v); return out; }
  function niceStep(x) { const p = Math.pow(10, Math.floor(Math.log10(x))); const m = x / p; return (m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10) * p; }

  function renderTimeline() {
    const p = runs.voltark.P;
    const need = runs.voltark.kpi.needTotal;
    const ks = Object.keys(V.STRATEGIES);
    chart($('#tl1'), {
      x: [0, 24], y: [0, Math.ceil(need / 5000) * 5000], xt: [0, 6, 12, 18, 24], xf: (x) => `${x} h`, yt: ticks(0, Math.ceil(need / 5000) * 5000, 4), yf: fmt,
      bands: [{ x0: p.windStop, x1: 24, c: 'rgba(255,106,85,.12)', l: 'Gale' }],
      series: ks.map((k) => ({ pts: runs[k].series.filter((s) => s.t <= 24).map((s) => [s.t, s.evacuated]), c: COL[k], label: k === 'usual' ? 'Business as usual' : k === 'clock' ? '' : 'VoltArk', labelAt: k === 'usual' ? 64 : 52, dy: k === 'usual' ? 26 : -12 })),
      cursor: t <= 24 ? t : null,
    });
    const ser = runs.voltark.series;
    const ymax = Math.ceil(Math.max(...ser.map((s) => s.essDemKW)) / 50) * 50 || 50;
    chart($('#tl2'), {
      x: [0, p.horizon], y: [0, ymax], xt: [0, 24, 48, 72, 96], xf: (x) => `${x} h`, yt: ticks(0, ymax, 4), yf: (v) => fmt(v),
      bands: [{ x0: p.windStop, x1: p.windResume, c: 'rgba(255,106,85,.14)', l: 'Gale' }],
      series: [
        { pts: ser.map((s) => [s.t, s.essSrvKW || 0]), c: COL.voltark, fill: 'rgba(255,225,77,.28)', w: 1.5 },
        { pts: ser.map((s) => [s.t, s.essDemKW]), c: '#eaf3f1', w: 1.5, label: 'Needed', labelAt: 160, dy: -8 },
      ],
      cursor: t,
    });
  }

  // ---------- cost ----------
  function renderCost() {
    const p = Object.assign({}, V.DEFAULTS, P);
    const nSites = W().sites.length;
    const rows = [
      ['Export capability per bus: bidirectional DC unit or on-board inverter, cable set, protection', p.buses, 'buses', 800000],
      ['Weatherproof inlet, changeover switch and earthing at each shelter and critical site', nSites, 'sites', 150000],
      ['Rooftop and car-park solar at the two depots', p.pvKWp, 'kWp', 40000],
      ['Off-grid inverter and charge controls so depot chargers run on solar alone', 2, 'depots', 2500000],
      ['Planning software set-up, driver training and two drills (first year)', 1, 'programme', 2000000],
    ];
    const total = rows.reduce((a, r) => a + r[1] * r[3], 0);
    const solar = p.pvKWp * 40000 + 2 * 2500000;
    const saving = p.pvKWp * 4.5 * 365 * 7;
    const inr = (v) => (v >= 1e7 ? `₹${(v / 1e7).toFixed(2)} crore` : `₹${(v / 1e5).toFixed(1)} lakh`);
    $('#costtab').innerHTML = `<thead><tr><th>Item</th><th class="n">Quantity</th><th class="n">Unit cost</th><th class="n">Cost</th></tr></thead><tbody>`
      + rows.map((r) => `<tr><td>${r[0]}</td><td class="n">${fmt(r[1])} ${r[2]}</td><td class="n">${inr(r[3])}</td><td class="n">${inr(r[1] * r[3])}</td></tr>`).join('')
      + `<tr class="tot"><td>Total for this city</td><td></td><td></td><td class="n">${inr(total)}</td></tr></tbody>`;
    const v = runs.voltark.kpi;
    $('#costside').innerHTML = [
      [inr(total - solar), 'for everything except the solar, the part that only exists for storms'],
      [saving > 0 ? `${(solar / saving).toFixed(1)} years` : '—', 'for the depot solar to pay for itself by charging buses every day'],
      [fmt(v.dieselL) + ' L', `of diesel replaced in this one storm (${fmt(v.essSrv)} kWh delivered)`],
    ].map(([b, s]) => `<div><b>${b}</b>${s}</div>`).join('');
  }

  function renderAll() {
    renderFigs(); renderCompare(); renderFrontier(); renderTimeline(); renderCost();
    setStrat(strat);
    drawMap();
  }

  // ---------- playback ----------
  $('#play').addEventListener('click', () => { if (tour) endTour(); setPlaying(!playing); });
  $('#speed').addEventListener('change', () => { dirty = true; });
  $('#scrub').addEventListener('input', (e) => { if (tour) endTour(); t = Number(e.target.value); dirty = true; });
  function setPlaying(on) {
    playing = on; if (on && t >= 95.9) t = 0;
    $('#play').textContent = on ? 'Pause' : 'Play';
    $('#play').setAttribute('aria-label', on ? 'Pause' : 'Play');
  }
  let tlTick = 0;
  function loop(now) {
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0; last = now;
    if (runs) {
      if (tour) tourTick(now);
      else if (playing) { t = Math.min(96, t + dt * Number($('#speed').value)); dirty = true; if (t >= 96) setPlaying(false); }
      if (dirty) { drawMap(); if (now - tlTick > 250) { renderTimeline(); tlTick = now; } dirty = false; }
    }
    requestAnimationFrame(loop);
  }

  // ---------- guided tour (for the video) ----------
  const TOUR = [
    { sel: '#top', strat: 'voltark', t0: 0, t1: 0, x: () => `When a cyclone heads for a coastal city, two things go wrong at once. People without cars must be moved before the water rises. And after landfall the power goes out for days, at the very shelters where those people are waiting. This is VoltArk: one electric bus fleet, two jobs.` },
    { sel: '#stage', strat: 'voltark', t0: 9, t1: 16.5, x: () => `This synthetic city has ${fmt(W().city.nodes.reduce((a, n) => a + n.pop, 0))} residents, a river and a low shoreline. ${fmt(runs.voltark.kpi.needTotal)} people in the evacuation zone need a bus. Watch the roads. Each one gets a flood clock: the time the forecast says the water will pass thirty centimetres, the deepest a bus can safely drive through. Orange roads close within two hours. Red roads are already under water.` },
    { sel: '#stage', strat: 'usual', t0: 11, t1: 19, x: () => { const u = runs.usual.kpi; return `First, business as usual. Buses go to the nearest crowd, and drivers avoid only the water they can see. The coastal streets that flood first are reached too late. ${fmt(u.leftBehind)} people are left behind, ${u.busesStranded} ${u.busesStranded === 1 ? 'bus is' : 'buses are'} cut off by water with ${fmt(u.trapped)} passengers aboard, and some buses are still driving when gale-force winds arrive.`; } },
    { sel: '#stage', strat: 'voltark', t0: 3, t1: 18, x: () => { const v = runs.voltark.kpi; return `Now VoltArk. The dispatcher sends buses first to the stops whose flood clock runs out soonest, checks every route against the forecast with a safety margin, and boards wheelchair users and older people first, using the ramps of low-floor electric buses. ${pct(v.evacuated / v.needTotal, 1)} of people get out, including ${pct(v.evacuatedV / v.needV, 1)} of the most vulnerable, and no bus is caught by water.`; } },
    { sel: '#stage', strat: 'voltark', t0: 15.5, t1: 27, x: () => `At ${spoken(run().P.gridFail)}, six hours before landfall, the utility switches the grid off. VoltArk has held back ${pct(P.reserve)} of every battery. Before the winds arrive, buses park at cyclone shelters, health centres, water pumps and telecom towers: the places a city cannot afford to lose.` },
    { sel: '#stage', strat: 'voltark', t0: 27, t1: 80, x: () => { const v = runs.voltark.kpi; return `After landfall, each bus powers its site through a bidirectional charger or an export inverter. Essential loads come first: medical fridges, lights at night, phone charging, and water pumping in supply hours. Fans run only on surplus. When a bus runs low and roads reopen, it recharges at a solar depot and returns. Over ${P.outageHours} hours the fleet keeps ${pct(v.essCoverage)} of essential load powered: ${(v.essSrv / 1000).toFixed(1)} megawatt-hours that would otherwise need ${fmt(v.dieselL)} litres of diesel trucked in over broken roads.`; } },
    { sel: '#compare', strat: 'voltark', t0: 80, t1: 80, x: () => { const u = runs.usual.kpi, v = runs.voltark.kpi; return `Side by side: VoltArk evacuates ${fmt(v.evacuated - u.evacuated)} more people than business as usual, traps no buses, and turns a parked fleet into the city's backup grid.`; } },
    { sel: '#frontier', strat: 'voltark', t0: 80, t1: 80, x: () => { const f0 = front[0], fr = front.reduce((a, f) => (Math.abs(f.reserve - P.reserve) < Math.abs(a.reserve - P.reserve) ? f : a), front[0]); return `Every kilowatt-hour spent driving is one that cannot light a shelter, and VoltArk makes that trade visible. Holding back ${pct(fr.reserve)} of each battery costs ${fmt(Math.max(0, f0.evacuated - fr.evacuated))} evacuees, ${pct(Math.max(0, f0.evacuated - fr.evacuated) / f0.needTotal, 1)} of the total, and lifts essential power from ${pct(f0.essCoverage)} to ${pct(fr.essCoverage)}. The planner chooses; the model shows the price.`; } },
    { sel: '#cost', strat: 'voltark', t0: 80, t1: 80, x: () => `The hardware is modest: an export kit per bus, a weatherproof socket and changeover switch at each site, and solar on depot roofs that pays for itself by charging buses every day. No new vehicles. India alone is adding ten thousand electric buses under PM e-Bus Sewa, and each one could be a lifeboat before the storm and a power bank after it.` },
    { sel: '#top', strat: 'voltark', t0: 0, t1: 0, x: () => `VoltArk is open source and runs in any browser. Plug in a real road network and a hydraulic flood model, and any city with an electric bus fleet can plan for its next storm. One fleet, two jobs: evacuate first, then energize.` },
  ];
  document.body.firstElementChild.id = 'top';
  $('#tourBtn').addEventListener('click', () => (tour ? endTour() : startTour()));
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && tour) endTour(); });
  function startTour() {
    if (!runs) return;
    setPlaying(false);
    tour = { i: -1 };
    $('#tourBtn').textContent = 'Stop the tour';
    nextStep();
  }
  function nextStep() {
    tour.i++;
    if (tour.i >= TOUR.length) { endTour(); return; }
    const s = TOUR[tour.i]; const text = s.x();
    tour.step = { s, text, dur: Math.max(7, text.split(/\s+/).length / 2.5 + 1.5), began: performance.now(), speaking: false };
    setStrat(s.strat);
    const el = document.querySelector(s.sel); if (el) el.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    const cap = $('#caption'); cap.textContent = text; cap.hidden = false;
    if ($('#voice').checked && 'speechSynthesis' in window) {
      try {
        speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text); u.lang = 'en-GB'; u.rate = 1;
        const st = tour.step; st.speaking = true; u.onend = () => { st.speaking = false; }; u.onerror = () => { st.speaking = false; };
        speechSynthesis.speak(u);
      } catch (e) { tour.step.speaking = false; }
    }
  }
  function tourTick(now) {
    const st = tour.step; const pr = Math.min(1, (now - st.began) / 1000 / st.dur);
    t = st.s.t0 + (st.s.t1 - st.s.t0) * pr; dirty = true;
    if (pr >= 1 && !st.speaking) nextStep();
  }
  function endTour() {
    tour = null; $('#caption').hidden = true; $('#tourBtn').textContent = 'Play the 5-minute tour';
    try { speechSynthesis.cancel(); } catch (e) { /* ignore */ }
  }

  const ro = new ResizeObserver(() => { layout(); if (runs) { renderFrontier(); renderTimeline(); } });
  ro.observe($('#map'));
  // #at-<minutes>-<strategy>[-<section>] opens a given moment (used for the report figures)
  function fromHash() {
    const m = /^#at-(\d+)-(usual|clock|voltark)(?:-([a-z]+))?$/.exec(location.hash);
    if (!m || !runs) return;
    t = Math.min(96, Number(m[1]) / 60); setStrat(m[2]); dirty = true;
    if (m[3] === 'shot') { document.body.classList.add('shot'); layout(); }
    else if (m[3]) { const el = document.getElementById(m[3]); if (el) el.scrollIntoView(); }
  }
  addEventListener('hashchange', fromHash);
  setStrat(strat);
  compute(fromHash);
  requestAnimationFrame(loop);
}
