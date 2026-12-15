// Renders the VoltArk Atlas video from the live model: real cities, real simulation frames, burned-in captions and narration.
// atlas.html?auto=1 records it and uploads it (see serve.py); atlas.html?at=SECONDS draws one frame for checking.
(async function () {
  'use strict';
  const V = window.VoltArk, M = window.VoltArkMap, AT = window.VoltArkAtlas;
  const W = 1280, H = 720;
  const cv = document.getElementById('c'); const g = cv.getContext('2d');
  const qs = new URLSearchParams(location.search);
  // ?fps=15&vbps=220000&abps=48000&out=VoltArk-Atlas-video-small records a smaller copy (browser upload limits)
  const FPS = Number(qs.get('fps')) || 30;
  const status = (s) => { document.getElementById('status').textContent = s; document.title = s; };
  const nf = new Intl.NumberFormat('en-GB');
  const fmt = (n) => nf.format(Math.round(n));
  const pct = (v, d = 0) => (100 * v).toFixed(d) + '%';
  const HEAD = '"Barlow Semi Condensed", "Arial Narrow", sans-serif', BODY = 'Barlow, system-ui, sans-serif';
  const C = { bg: '#0c2124', panel: '#14353a', line: '#24494e', ink: '#eaf3f1', mute: '#a7c0bd', acc: '#ffe14d', bad: '#ff6a55', usual: '#9aa9a7', clock: '#7fb3ff', volt: '#ffe14d', water: '#3d9be9', cool: '#7fd3ff' };

  const script = await (await fetch('atlas-script.json', { cache: 'no-store' })).json(); // never a stale script
  const durs = await (await fetch('atlas-narration/durations.json', { cache: 'no-store' })).json();
  try { await document.fonts.load(`700 40px ${HEAD}`); await document.fonts.load(`500 20px ${BODY}`); await document.fonts.ready; } catch (e) { /* fallback fonts */ }

  const CITY = {};
  for (const id of ['puri', 'paradip', 'gopalpur']) { CITY[id] = AT.unpack(window.VOLTARK_CITIES[id]); V.registerCity(CITY[id]); }
  const ANA = window.VOLTARK_ANALYSES || {};

  // runs and map views, cached per city and storm
  const runCache = {};
  const runs = (city, storm) => { const k = city + '|' + storm; if (!runCache[k]) runCache[k] = V.compare(Object.assign({}, V.STORMS[storm].p, { city })); return runCache[k]; };
  const viewCache = {};
  function mapView(r, w, h, key) {
    const k = r.W.city.id + '|' + w + 'x' + h + '|' + (key || '');
    if (!viewCache[k]) {
      const cvs = document.createElement('canvas'); cvs.width = w; cvs.height = h;
      const view = M.makeView(r.W, w, h, 1);
      viewCache[k] = { cvs, g: cvs.getContext('2d'), view, stat: M.drawStatic(view, r.W) };
    }
    return viewCache[k];
  }

  // ---------- timeline ----------
  const GAP = 0.32, PRE = 0.7, POST = 0.8;
  let T = 0; const scenes = [];
  for (const s of script) {
    const sc = Object.assign({}, s, { start: T, lines: [] });
    let t = T + PRE;
    s.lines.forEach((text, i) => { const id = `${s.id}_${i + 1}`; const d = durs[id]; sc.lines.push({ id, text, start: t, dur: d }); t += d + GAP; });
    sc.end = t - GAP + POST; sc.dur = sc.end - sc.start; T = sc.end; scenes.push(sc);
  }
  const TOTAL = T + 0.6;
  const lineAt = (sc, i) => sc.lines[Math.min(i, sc.lines.length - 1)].start - sc.start; // scene-local start of line i

  // ---------- drawing helpers ----------
  const ease = (p) => (p < 0 ? 0 : p > 1 ? 1 : p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);
  const fadeIn = (lt, t0, d = 0.6) => Math.max(0, Math.min(1, (lt - t0) / d));
  function rr(x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function text(s, x, y, font, color, align = 'left', base = 'alphabetic') { g.font = font; g.fillStyle = color; g.textAlign = align; g.textBaseline = base; g.fillText(s, x, y); }
  function wrap(s, maxW, font) {
    g.font = font; const words = s.split(' '); const lines = []; let cur = '';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (g.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
    if (cur) lines.push(cur); return lines;
  }
  function para(s, x, y, maxW, font, color, lh) { const ls = wrap(s, maxW, font); ls.forEach((l, i) => text(l, x, y + i * lh, font, color)); return ls.length * lh; }
  const clockOf = (P, t) => { const { day, hour } = V.clockOf(P, t); const hh = Math.floor(hour), mm = Math.floor((hour - hh) * 60); return `Day ${day} · ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`; };
  const dur = (h) => { const m = Math.round(h * 60), Hh = Math.floor(m / 60), Mi = m % 60; return Hh ? `${Hh} h ${String(Mi).padStart(2, '0')} min` : `${Mi} min`; };
  function title(s, sub) { text(s, 70, 92, `700 50px ${HEAD}`, C.ink); if (sub) text(sub, 72, 130, `500 22px ${BODY}`, C.mute); }
  function chip(label, x, y, col, ink = '#14200f', w) {
    g.font = `700 24px ${HEAD}`; const tw = w || g.measureText(label).width + 30;
    rr(x, y, tw, 40, 10); g.fillStyle = col; g.fill(); text(label, x + tw / 2, y + 28, `700 24px ${HEAD}`, ink, 'center'); return tw;
  }

  function drawMapAt(r, t, x, y, w, h, key) {
    const m = mapView(r, w, h, key);
    const f = M.drawFrame(m.g, m.view, r, t, m.stat, { highlight: -1 });
    g.save(); rr(x, y, w, h, 12); g.clip(); g.drawImage(m.cvs, x, y); g.restore();
    g.strokeStyle = C.line; g.lineWidth = 1.5; rr(x, y, w, h, 12); g.stroke();
    return f;
  }
  function stats(r, t, f) {
    const ser = r.series[Math.min(r.series.length - 1, Math.round(t * 4))];
    let waiting = 0; for (const k of f.waiting) waiting += k;
    const needSites = r.sites.filter((s) => M.siteNeeds(r.P, s, t)).length;
    const lit = f.lit.reduce((a, b) => a + (b ? 1 : 0), 0);
    let trapped = 0; const nb = f.buses.length / 5;
    for (let j = 0; j < nb; j++) if (f.buses[j * 5 + 2] === V.ST.STRANDED) trapped++;
    return { evac: ser.evacuated, waiting, needSites, lit, trapped, closed: ser.closed };
  }

  // ---------- scenes ----------
  function sceneTitle(sc, lt) {
    const r = runs('puri', 'severe').voltark;
    drawMapAt(r, 30, 0, 0, W, H, 'full');
    g.fillStyle = 'rgba(12,33,36,.80)'; g.fillRect(0, 0, W, H);
    g.globalAlpha = Math.min(1, lt / 1.2);
    text('VoltArk', 90, 250, `700 120px ${HEAD}`, C.acc);
    g.font = `700 120px ${HEAD}`; const wv = g.measureText('VoltArk ').width;
    text('Atlas', 90 + wv, 250, `600 120px ${HEAD}`, C.cool);
    text('One electric bus fleet, two jobs', 92, 320, `600 46px ${HEAD}`, C.ink);
    text('Evacuate before the flood. Power the shelters after it. On any real coastal city.', 92, 372, `500 28px ${BODY}`, C.mute);
    text('Map: Puri, Odisha, built from OpenStreetMap · LaunchHacks V', 92, 430, `500 20px ${BODY}`, C.mute);
    g.globalAlpha = 1;
  }
  const STEPS = [
    ['Flood clock', 'The forecast becomes a closing time for every road. Gauges correct it every 15 minutes.', C.water],
    ['Lives first', 'Evacuation may use every kilowatt-hour. Every trip ends before the gale.', C.water],
    ['Shelter battery', 'A retired 150 kWh bus pack at each shelter carries the gale night.', C.acc],
    ['Solar relay', 'Buses recharge from depot solar and second-life banks and power the darkest site.', C.acc],
  ];
  function sceneSteps(sc, lt) {
    title('How VoltArk plans the storm', 'The same planner runs on the synthetic city and on every real one');
    const at = [0, lineAt(sc, 1), lineAt(sc, 2), lineAt(sc, 2) + 4];
    STEPS.forEach(([h, b, col], i) => {
      const a = fadeIn(lt, at[i] - 0.2); if (!a) return;
      g.globalAlpha = a;
      const x = 70 + i * 290, y = 210;
      rr(x, y, 270, 300, 12); g.fillStyle = C.panel; g.fill();
      g.fillStyle = col; g.fillRect(x, y, 270, 6);
      text(String(i + 1), x + 20, y + 70, `700 48px ${HEAD}`, col);
      text(h, x + 20, y + 120, `700 32px ${HEAD}`, C.ink);
      para(b, x + 20, y + 160, 230, `500 20px ${BODY}`, C.mute, 27);
      g.globalAlpha = 1;
    });
  }
  function sceneBuild(sc, lt) {
    const id = sc.city, c = CITY[id], r = runs(id, 'severe').voltark, w = r.W;
    const mw = 820, mh = 620, mx = 20, my = 20;
    const k = id + '|layers';
    if (!viewCache[k]) {
      const view = M.makeView(w, mw, mh, 1);
      viewCache[k] = { view, layers: ['terrain', 'water', 'coast', 'roads', 'labels'].map((only) => M.drawStatic(view, w, { only })) };
    }
    const L = viewCache[k];
    const span = sc.dur - 1;
    const p = [fadeIn(lt, 0.3, 2), fadeIn(lt, 2.2, 1.5), fadeIn(lt, 3.5, 1.2), fadeIn(lt, lineAt(sc, 1) - 0.5, 3), fadeIn(lt, lineAt(sc, 1) + 2, 1)];
    g.save(); rr(mx, my, mw, mh, 12); g.clip();
    g.fillStyle = '#081d29'; g.fillRect(mx, my, mw, mh);
    L.layers.forEach((cvs, i) => { if (p[i] > 0) { g.globalAlpha = p[i]; g.drawImage(cvs, mx, my); } });
    g.globalAlpha = 1;
    // facilities pop in with the third line
    const pf = fadeIn(lt, lineAt(sc, 2) - 0.3, 2.5);
    if (pf > 0) {
      const view = L.view;
      w.sites.concat(w.depots.map((d) => Object.assign({ type: 'depot' }, d))).forEach((s, i, all) => {
        if (i / all.length > pf) return;
        const n = c.nodes[s.node], x = mx + M.X(view, n.x), y = my + M.Y(view, n.y);
        const col = s.type === 'health' ? '#ff6a55' : s.type === 'shelter' ? C.acc : s.type === 'water' ? C.cool : s.type === 'depot' ? '#7fffa0' : '#c78cff';
        g.beginPath(); g.arc(x, y, 7, 0, 7); g.fillStyle = s.src === 'assumed' ? 'rgba(0,0,0,.6)' : col; g.fill();
        g.lineWidth = 2.5; g.strokeStyle = col; g.setLineDash(s.src === 'assumed' ? [3, 2] : []); g.stroke(); g.setLineDash([]);
      });
    }
    g.restore();
    g.strokeStyle = C.line; g.lineWidth = 1.5; rr(mx, my, mw, mh, 12); g.stroke();
    // what was downloaded and built
    const x = 864;
    text(c.name, x, 64, `700 40px ${HEAD}`, C.ink);
    const by = (type, src) => w.sites.filter((s) => s.type === type && s.src === src).length;
    const rows = [
      [p[0], 'Ground height', `${c.grid.W} × ${c.grid.H} cells of 100 m from terrain tiles`],
      [p[1], 'Sea and water', `coastline, ${c.hasRiver ? 'river, ' : ''}lakes from OpenStreetMap`],
      [p[3], 'Streets', `${fmt(c.nodes.length)} junctions, ${fmt(c.edges.length)} links`],
      [pf, 'Facilities', `${c.pois.filter((q) => q.type === 'health').length} health, ${c.pois.filter((q) => q.type === 'water').length} water, ${c.pois.filter((q) => q.type === 'depot').length} bus stations mapped`],
      [pf, 'Gaps filled', `${by('shelter', 'assumed')} shelters and ${w.depots.filter((d) => d.src === 'assumed').length} depot marked "assumed"`],
      [pf, 'People', `${fmt(c.population)} residents; ${fmt(r.kpi.needTotal)} need a bus`],
    ];
    rows.forEach(([a, h, b], i) => {
      if (!a) return; g.globalAlpha = Math.min(1, a * 1.5);
      const y = 120 + i * 82;
      rr(x, y, 396, 70, 10); g.fillStyle = C.panel; g.fill();
      text(h, x + 16, y + 30, `700 22px ${HEAD}`, i >= 4 ? C.acc : C.cool);
      text(b, x + 16, y + 56, `500 16.5px ${BODY}`, C.ink);
      g.globalAlpha = 1;
    });
    void span;
  }
  function header(r, t, x, label, col) {
    chip(label, x, 20, col, '#14200f', 396);
    text(clockOf(r.P, t), x, 120, `700 44px ${HEAD}`, C.ink);
    const rel = t < r.P.landfall ? `Landfall in ${dur(r.P.landfall - t)}` : `${dur(t - r.P.landfall)} after landfall`;
    text(rel, x, 150, `500 20px ${BODY}`, C.mute);
    const grid = t < r.P.gridFail || t >= r.P.gridFail + r.P.outageHours, gale = t >= r.P.windStop && t < r.P.windResume;
    const badge = (lab, bad, bx, bw) => { rr(bx, 166, bw, 34, 17); g.fillStyle = 'rgba(8,22,24,.9)'; g.fill(); g.strokeStyle = bad ? C.bad : C.line; g.lineWidth = 1.5; g.stroke(); text(lab, bx + bw / 2, 189, `600 17px ${BODY}`, bad ? '#ffd4cc' : C.ink, 'center'); };
    badge(grid ? 'Grid on' : 'Grid off', !grid, x, 110);
    badge(gale ? 'Gale: no driving' : t < r.P.windStop ? `Driving for ${dur(r.P.windStop - t)}` : 'Roads reopen', gale, x + 120, 276);
  }
  function sceneMap(sc, lt) {
    const R = runs(sc.city, sc.storm), r = R[sc.strat];
    const p = ease((lt - 0.4) / Math.max(1, sc.dur - 1.6));
    const t = sc.t0 + (sc.t1 - sc.t0) * p;
    const f = drawMapAt(r, t, 20, 20, 820, 680);
    const s = stats(r, t, f);
    const x = 864;
    header(r, t, x, `${CITY[sc.city].short} · ${sc.strat === 'usual' ? 'Business as usual' : 'VoltArk'}`, sc.strat === 'usual' ? C.usual : C.volt);
    const tiles = [
      [fmt(s.evac), 'people in shelters'],
      [fmt(s.waiting), t < r.P.windStop ? 'still waiting at stops' : 'left in the flood zone'],
      [s.needSites ? `${s.lit} of ${s.needSites}` : '—', 'sites powered, no grid'],
      [String(s.trapped), 'buses trapped by water'],
    ];
    tiles.forEach(([b, l], i) => {
      const tx = x + (i % 2) * 204, ty = 218 + Math.floor(i / 2) * 104;
      rr(tx, ty, 192, 92, 10); g.fillStyle = C.panel; g.fill();
      text(b, tx + 14, ty + 46, `700 36px ${HEAD}`, i === 3 && s.trapped ? C.bad : C.ink);
      text(l, tx + 14, ty + 74, `500 17px ${BODY}`, C.mute);
    });
    const key = [['#ffffff', 'Carrying evacuees'], ['#9fd0ff', 'Empty, to a stop'], ['#ffe14d', 'Powering a site'], ['#7fd3ff', 'Charging'], ['#ff6a55', 'Trapped / road flooded'], ['#ff9f43', 'Road floods within 2 h']];
    key.forEach(([c, l], i) => { const kx = x + (i % 2) * 204, ky = 444 + Math.floor(i / 2) * 30; g.fillStyle = c; rr(kx, ky - 11, 18, 11, 3); g.fill(); text(l, kx + 26, ky, `500 16px ${BODY}`, C.mute); });
  }
  function sceneDuo(sc, lt) {
    const R = runs(sc.city, sc.storm);
    const p = ease((lt - 0.4) / Math.max(1, sc.dur - 1.6));
    const t = sc.t0 + (sc.t1 - sc.t0) * p;
    [['usual', 'Business as usual', C.usual, 20], ['voltark', 'VoltArk', C.volt, 650]].forEach(([k, lab, col, x]) => {
      const r = R[k];
      const f = drawMapAt(r, t, x, 80, 610, 446, 'duo');
      const s = stats(r, t, f);
      chip(lab, x, 34, col, '#14200f', 610);
      rr(x, 534, 610, 50, 10); g.fillStyle = C.panel; g.fill();
      text(`${s.trapped}`, x + 20, 569, `700 32px ${HEAD}`, s.trapped ? C.bad : C.ink);
      text(s.trapped === 1 ? 'bus trapped' : 'buses trapped', x + 60, 567, `500 19px ${BODY}`, C.mute);
      text(`${fmt(s.evac)} in shelters`, x + 590, 567, `600 19px ${BODY}`, C.ink, 'right');
    });
    const r0 = R.usual;
    text(`${CITY[sc.city].short} · fast storm · ${clockOf(r0.P, t)}`, 640, 8, `600 17px ${BODY}`, C.mute, 'center', 'top');
  }
  const LOG = (c) => ['Counting streets in OpenStreetMap…', 'Downloading 4 terrain tiles…', 'Downloading all streets, the coastline, rivers and lakes…', 'Downloading shelters, hospitals, water works, masts and bus stations…', 'Building the street network…', `Built: ${c.nodes.length} junctions, ${c.edges.length} street links.`, 'Running the storm…'];
  function sceneAny(sc, lt) {
    const c = CITY[sc.city];
    // left: the builder as it appears on the page
    rr(20, 20, 520, 680, 12); g.fillStyle = C.panel; g.fill();
    text('+ Any coastal city', 44, 70, `700 30px ${HEAD}`, C.cool);
    const typed = 'Gopalpur, Odisha'.slice(0, Math.floor(Math.max(0, lt - 0.6) * 9));
    rr(44, 96, 360, 48, 8); g.fillStyle = C.bg; g.fill(); g.strokeStyle = C.line; g.lineWidth = 1.5; g.stroke();
    text(typed + (Math.floor(lt * 2) % 2 && typed.length < 16 ? '|' : ''), 58, 128, `500 22px ${BODY}`, C.ink);
    rr(414, 96, 102, 48, 8); g.fillStyle = C.acc; g.fill(); text('Find', 465, 128, `700 22px ${HEAD}`, '#1b1b0a', 'center');
    const log = LOG(c); const t0 = 3.2, step = Math.max(0.6, (lineAt(sc, 1) - t0) / log.length);
    log.forEach((l, i) => {
      const a = fadeIn(lt, t0 + i * step, 0.3); if (!a) return;
      g.globalAlpha = a; para(`${i + 1}. ${l}`, 44, 190 + i * 62, 460, `500 19px ${BODY}`, i === log.length - 1 ? C.acc : C.ink, 24); g.globalAlpha = 1;
    });
    // right: the city it built, after landfall, buses powering sites
    const a = fadeIn(lt, lineAt(sc, 1), 1.2);
    const R = runs(sc.city, 'severe');
    rr(560, 20, 700, 680, 12); g.fillStyle = '#081d29'; g.fill();
    if (a > 0) {
      g.globalAlpha = a; drawMapAt(R.voltark, 34, 560, 20, 700, 680, 'any'); g.globalAlpha = 1;
      chip(`${c.short}, built live`, 580, 40, C.cool, '#06202b');
    }
  }
  function sceneStorms(sc, lt) {
    title('60 storms in every city, the same 24 buses', 'Landfall 16–28 h after the order · surge 2.5–5.2 m · flood up to 35% worse than forecast');
    const cities = [['Synthetic case study', window.VOLTARK_ANALYSIS], ['Puri', ANA.puri], ['Paradip', ANA.paradip], ['Gopalpur', ANA.gopalpur]];
    const cols = [['Storms with a bus trapped', (S, k) => S[k].stormsWithTrapped, 60], ['Storms driving in the gale', (S, k) => S[k].stormsWithGaleDriving, 60], ['Median essential load powered', (S, k) => S[k].covMedian, 1]];
    const x0 = 70, y0 = 180;
    cols.forEach(([h], j) => text(h, x0 + 300 + j * 300, y0 + 8, `600 19px ${BODY}`, C.ink));
    cities.forEach(([name, A], i) => {
      const a = fadeIn(lt, 0.6 + i * 0.7, 0.5); if (!a || !A) return;
      g.globalAlpha = a;
      const y = y0 + 22 + i * 100;
      rr(x0, y, 1140, 90, 10); g.fillStyle = C.panel; g.fill();
      text(name, x0 + 20, y + 54, `700 28px ${HEAD}`, C.ink);
      cols.forEach(([, f, max], j) => {
        const bx = x0 + 300 + j * 300;
        [['usual', C.usual, 'Business as usual'], ['voltark', C.volt, 'VoltArk']].forEach(([k, col], m) => {
          const v = f(A.summary, k), by = y + 18 + m * 32;
          rr(bx, by, 180, 22, 5); g.fillStyle = '#0b1d20'; g.fill();
          if (v > 0) { rr(bx, by, Math.max(5, 180 * Math.min(1, v / max) * ease(fadeIn(lt, 1 + i * 0.7, 1.2))), 22, 5); g.fillStyle = col; g.fill(); }
          text(max === 1 ? pct(v) : String(v), bx + 196, by + 18, `700 21px ${HEAD}`, k === 'voltark' && max !== 1 && v === 0 ? C.acc : C.ink);
        });
      });
      g.globalAlpha = 1;
    });
    text('Grey: business as usual · yellow: VoltArk', x0 + 1140, 160, `500 17px ${BODY}`, C.mute, 'right');
  }
  function sceneTech(sc, lt) {
    title('How it is built', 'Open source · runs entirely in the browser');
    const items = [
      ['Open data', 'OpenStreetMap through the Overpass API, AWS Terrain Tiles, Nominatim place search'],
      ['Flood model', 'Connected bathtub on a 100 m grid: surge, river and rain; only water that can flow there'],
      ['Planner', 'Time-dependent routing on real streets, lives-first dispatch, power relay, energy ledger'],
      ['Zero dependencies', 'Plain JavaScript and Canvas; a Web Worker runs 60 storms for any city you build'],
      ['23 tests', 'People and energy conserved, nobody beats the physical limit, no planned bus ever trapped'],
    ];
    items.forEach(([h, b], i) => {
      const a = fadeIn(lt, 0.5 + i * (i < 3 ? 1.2 : 0) + (i >= 3 ? lineAt(sc, 1) - 2.4 + (i - 3) * 1.2 : 0), 0.5); if (!a) return;
      g.globalAlpha = a;
      const y = 160 + i * 86;
      rr(70, y, 1140, 74, 10); g.fillStyle = C.panel; g.fill();
      text(h, 92, y + 46, `700 28px ${HEAD}`, i === 4 ? C.acc : C.cool);
      text(b, 380, y + 45, `500 21px ${BODY}`, C.ink);
      g.globalAlpha = 1;
    });
  }
  function sceneClose(sc, lt) {
    const r = runs('paradip', 'severe').voltark;
    drawMapAt(r, 34, 0, 0, W, H, 'full');
    g.fillStyle = 'rgba(12,33,36,.86)'; g.fillRect(0, 0, W, H);
    const figs = [['No new', 'vehicles to buy'], ['A socket', 'and a changeover switch at every shelter'], ['Retired', 'bus batteries at shelters and depots'], ['Open data', 'any coastal city, in your browser']];
    figs.forEach(([b, l], i) => {
      const a = fadeIn(lt, 0.4 + i * 0.5, 0.5); g.globalAlpha = a;
      const x = 70 + i * 290; text(b, x, 170, `700 46px ${HEAD}`, C.acc); para(l, x, 206, 250, `500 20px ${BODY}`, C.ink, 26);
      g.globalAlpha = 1;
    });
    g.globalAlpha = fadeIn(lt, lineAt(sc, 1) - 0.2, 0.8);
    text('VoltArk', 640 - 70, 420, `700 110px ${HEAD}`, C.acc, 'right');
    text('Atlas', 640 - 50, 420, `600 110px ${HEAD}`, C.cool, 'left');
    text('Evacuate first, then energize.', 640, 480, `600 40px ${HEAD}`, C.ink, 'center');
    text('Built by Roshni with Claude Code (AI coding assistant) · Map data © OpenStreetMap contributors · Terrain: AWS Terrain Tiles', 640, 540, `500 18px ${BODY}`, C.mute, 'center');
    g.globalAlpha = 1;
  }
  // the plan as instructions: one driver's trip sheet, the text message to its first stop, the downloads
  function scenePlan(sc, lt) {
    const R = runs(sc.city, 'severe'), r = R.voltark, P0 = r.P;
    const stopName = (st) => `Stop ${st.id + 1}${st.street ? `, near ${st.street}` : ''}`;
    const bus = r.buses.find((b) => b.trips.length >= 3 && r.stops[b.trips[0].stop].street) || r.buses[0];
    const ev = [];
    for (const tr of bus.trips.slice(0, 4)) {
      ev.push([tr.tPick, `Collect at ${stopName(r.stops[tr.stop])}`, `${tr.n} aboard`]);
      if (tr.tDrop != null && tr.shelter >= 0) ev.push([tr.tDrop, `Drop at ${r.sites[tr.shelter].name.replace(/^Shelter ([A-Z]):.*$/, 'Shelter $1')}`, `${tr.n} sheltered`]);
    }
    for (const l of bus.log) if (l.kind === 'power') { ev.push([l.t, `Park and power ${r.sites[l.site].name.replace(/^Shelter ([A-Z]):.*$/, 'Shelter $1')}`, '']); break; }
    ev.sort((a, b) => a[0] - b[0]);
    title('A plan a depot can work from', `${CITY[sc.city].name} · VoltArk · every stop named after its real street`);
    // trip sheet
    rr(70, 160, 720, 470, 12); g.fillStyle = C.panel; g.fill();
    text(`Trip sheet · Bus ${bus.id + 1}`, 92, 200, `700 28px ${HEAD}`, C.acc);
    ev.slice(0, 9).forEach(([tt, a, n], i) => {
      const al = fadeIn(lt, 0.4 + i * 0.35, 0.4); if (!al) return; g.globalAlpha = al;
      const y = 244 + i * 42;
      text(clockOf(P0, tt).replace('Day ', 'D'), 92, y, `600 18px ${BODY}`, C.ink);
      const lab = wrap(a, 440, `500 18px ${BODY}`)[0];
      text(lab + (lab.length < a.length ? '…' : ''), 230, y, `500 18px ${BODY}`, C.ink);
      text(n, 770, y, `500 17px ${BODY}`, C.mute, 'right');
      g.globalAlpha = 1;
    });
    // text message to the first stop
    const first = bus.trips[0], st = r.stops[first.stop];
    const a2 = fadeIn(lt, 1.6, 0.6);
    g.globalAlpha = a2;
    rr(820, 160, 390, 250, 14); g.fillStyle = '#0b1d20'; g.fill(); g.strokeStyle = C.line; g.lineWidth = 1.5; g.stroke();
    text('Text message to the stop', 842, 196, `700 22px ${HEAD}`, C.ink);
    para(`VoltArk alert for ${stopName(st)}: your evacuation bus comes at about ${clockOf(P0, first.tPick).slice(-5)}. Bring medicines, ID, water and a phone charger. Wheelchair users and older people board first.`, 842, 230, 350, `500 17px ${BODY}`, C.mute, 23);
    g.globalAlpha = 1;
    // downloads
    const a3 = fadeIn(lt, lineAt(sc, 1) - 0.3, 0.6);
    g.globalAlpha = a3;
    ['Download bus schedule (CSV)', 'Download stop list (CSV)'].forEach((lab, i) => {
      const y = 430 + i * 60; rr(820, y, 390, 48, 10); g.fillStyle = C.panel; g.fill(); g.strokeStyle = C.cool; g.lineWidth = 1.5; g.stroke();
      text(lab, 1015, y + 31, `600 19px ${BODY}`, C.cool, 'center');
    });
    text(`${fmt(r.buses.reduce((a, b) => a + b.trips.length, 0))} trips · ${fmt(r.stops.length)} stops`, 1015, 572, `500 16px ${BODY}`, C.mute, 'center');
    g.globalAlpha = 1;
  }
  const DRAW = { title: sceneTitle, steps: sceneSteps, build: sceneBuild, map: sceneMap, duo: sceneDuo, any: sceneAny, storms: sceneStorms, tech: sceneTech, close: sceneClose, plan: scenePlan };

  function caption(now) {
    let line = null;
    for (const sc of scenes) for (const l of sc.lines) if (now >= l.start - 0.05 && now < l.start + l.dur + GAP) line = l;
    if (!line) return;
    const font = `600 25px ${BODY}`; const ls = wrap(line.text, 1080, font);
    const h = ls.length * 33 + 22, y = H - h - 16;
    rr(100, y, 1080, h, 10); g.fillStyle = 'rgba(5,14,16,.88)'; g.fill();
    ls.forEach((l, i) => text(l, 640, y + 34 + i * 33, font, C.ink, 'center'));
  }
  function drawAt(now) {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = C.bg; g.fillRect(0, 0, W, H);
    const sc = scenes.find((s) => now >= s.start && now < s.end) || scenes[scenes.length - 1];
    const lt = now - sc.start;
    DRAW[sc.kind](sc, lt);
    caption(now);
    const fade = Math.min(1, Math.min(lt, sc.dur - lt) / 0.35);
    if (fade < 1 && !(sc === scenes[scenes.length - 1] && lt > sc.dur - 0.35)) { g.fillStyle = `rgba(6,17,15,${(1 - Math.max(0, fade)).toFixed(3)})`; g.fillRect(0, 0, W, H); }
  }

  // warm the runs and map layers before anything is shown or recorded
  status('simulating');
  for (const sc of scenes) { if (sc.city && sc.storm) runs(sc.city, sc.storm); }
  runs('puri', 'severe'); runs('paradip', 'severe'); runs('gopalpur', 'severe');
  for (const sc of scenes) drawAt(sc.start + 1);

  if (qs.has('at')) { drawAt(Number(qs.get('at'))); status(`frame at ${qs.get('at')} s of ${TOTAL.toFixed(1)} s`); return; }
  if (qs.has('scenes')) { status(JSON.stringify(scenes.map((s) => [s.id, +s.start.toFixed(1), +s.end.toFixed(1)]))); return; }
  drawAt(0.8);
  status(`ready: ${TOTAL.toFixed(1)} s`);

  async function record() {
    status('preparing audio');
    const ac = new AudioContext({ sampleRate: 48000 });
    try { await ac.resume(); } catch (e) { /* ignore */ }
    const dest = ac.createMediaStreamDestination();
    const bufs = {};
    for (const sc of scenes) for (const l of sc.lines) { const ab = await (await fetch(`atlas-narration/${l.id}.wav`, { cache: 'no-store' })).arrayBuffer(); bufs[l.id] = await ac.decodeAudioData(ab); }
    const stream = cv.captureStream(FPS);
    stream.addTrack(dest.stream.getAudioTracks()[0]);
    const types = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    const type = types.find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: Number(qs.get('vbps')) || 3500000, audioBitsPerSecond: Number(qs.get('abps')) || 128000 });
    const chunks = []; rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    const done = new Promise((res) => { rec.onstop = res; });
    drawAt(0);
    rec.start(1000);
    const t0 = ac.currentTime + 0.25;
    for (const sc of scenes) for (const l of sc.lines) { const src = ac.createBufferSource(); src.buffer = bufs[l.id]; src.connect(dest); if (!qs.has('auto')) src.connect(ac.destination); src.start(t0 + l.start); }
    status(`recording ${type}`);
    await new Promise((res) => {
      const iv = setInterval(() => {
        const now = ac.currentTime - t0;
        drawAt(Math.max(0, now));
        if (now > TOTAL) { clearInterval(iv); res(); }
      }, 1000 / FPS);
    });
    rec.stop(); await done;
    const blob = new Blob(chunks, { type });
    const ext = type.startsWith('video/mp4') ? 'mp4' : 'webm';
    status(`uploading ${(blob.size / 1e6).toFixed(1)} MB`);
    const resp = await fetch(`${qs.get('out') || 'VoltArk-Atlas-video'}.${ext}`, { method: 'PUT', body: blob });
    status(resp.ok ? `done ${ext} ${(blob.size / 1e6).toFixed(1)} MB ${TOTAL.toFixed(1)} s` : `upload failed ${resp.status}`);
  }
  document.getElementById('go').addEventListener('click', () => record().catch((e) => status('error ' + e.message)));
  if (qs.has('auto')) record().catch((e) => status('error ' + e.message));
})();
