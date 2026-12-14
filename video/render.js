// Renders the VoltArk video from the live model: real simulation frames, burned-in captions and narration.
// render.html?auto=1 records and uploads it (see serve.py); render.html?at=SECONDS draws one frame.
(async function () {
  'use strict';
  const V = window.VoltArk, M = window.VoltArkMap, A = window.VOLTARK_ANALYSIS;
  const W = 1280, H = 720, FPS = 30;
  const cv = document.getElementById('c'); const g = cv.getContext('2d');
  const qs = new URLSearchParams(location.search);
  const status = (s) => { document.getElementById('status').textContent = s; document.title = s; };
  const nf = new Intl.NumberFormat('en-GB');
  const fmt = (n) => nf.format(Math.round(n));
  const pct = (v, d = 0) => (100 * v).toFixed(d) + '%';
  const HEAD = '"Barlow Semi Condensed", "Arial Narrow", sans-serif', BODY = 'Barlow, system-ui, sans-serif';
  const C = { bg: '#0c2124', panel: '#14353a', line: '#24494e', ink: '#eaf3f1', mute: '#a7c0bd', acc: '#ffe14d', bad: '#ff6a55', usual: '#9aa9a7', clock: '#7fb3ff', volt: '#ffe14d', water: '#3d9be9' };

  const script = await (await fetch('script.json')).json();
  const durs = await (await fetch('narration/durations.json')).json();
  try { await document.fonts.load(`700 40px ${HEAD}`); await document.fonts.load(`500 20px ${BODY}`); await document.fonts.ready; } catch (e) { /* fallback fonts */ }

  const R = V.compare({});
  const P = R.voltark.P;
  const mapW = 820, mapH = 680;
  const mcv = document.createElement('canvas'); mcv.width = mapW; mcv.height = mapH;
  const mg = mcv.getContext('2d');
  const view = M.makeView(R.voltark.W, mapW, mapH, 1);
  const stat = M.drawStatic(view, R.voltark.W);
  const sld = new Image(); sld.src = '../sld.svg';
  try { await sld.decode(); } catch (e) { /* drawn without it */ }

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

  // ---------- drawing helpers ----------
  const ease = (p) => (p < 0 ? 0 : p > 1 ? 1 : p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);
  function rr(x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function text(s, x, y, font, color, align = 'left', base = 'alphabetic') { g.font = font; g.fillStyle = color; g.textAlign = align; g.textBaseline = base; g.fillText(s, x, y); }
  function wrap(s, maxW, font) {
    g.font = font; const words = s.split(' '); const lines = []; let cur = '';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (g.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
    if (cur) lines.push(cur); return lines;
  }
  function para(s, x, y, maxW, font, color, lh) { const ls = wrap(s, maxW, font); ls.forEach((l, i) => text(l, x, y + i * lh, font, color)); return ls.length * lh; }
  function clockOf(t) { const { day, hour } = V.clockOf(P, t); const hh = Math.floor(hour), mm = Math.floor((hour - hh) * 60); return `Day ${day} · ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`; }
  const dur = (h) => { const m = Math.round(h * 60), Hh = Math.floor(m / 60), Mi = m % 60; return Hh ? `${Hh} h ${String(Mi).padStart(2, '0')} min` : `${Mi} min`; };

  function drawMapAt(r, t, x, y) {
    const f = M.drawFrame(mg, view, r, t, stat, { highlight: -1 });
    g.save(); rr(x, y, mapW, mapH, 12); g.clip(); g.drawImage(mcv, x, y); g.restore();
    g.strokeStyle = C.line; g.lineWidth = 1.5; rr(x, y, mapW, mapH, 12); g.stroke();
    return f;
  }
  function stats(r, t, f) {
    const ser = r.series[Math.min(r.series.length - 1, Math.round(t * 4))];
    let waiting = 0; for (const k of f.waiting) waiting += k;
    const needSites = r.sites.filter((s) => M.siteNeeds(r.P, s, t)).length;
    const lit = f.lit.reduce((a, b) => a + (b ? 1 : 0), 0);
    let trapped = 0, energy = 0; const nb = f.buses.length / 5;
    for (let j = 0; j < nb; j++) { if (f.buses[j * 5 + 2] === V.ST.STRANDED) trapped++; energy += f.buses[j * 5 + 4]; }
    return { evac: ser.evacuated, waiting, needSites, lit, trapped, energy: energy * r.P.batteryKWh / 1000, closed: ser.closed };
  }

  // ---------- scenes ----------
  function sceneTitle(sc, lt) {
    drawMapAt(R.voltark, 0, 230, 20);
    g.fillStyle = 'rgba(12,33,36,.82)'; g.fillRect(0, 0, W, H);
    const a = Math.min(1, lt / 1.2); g.globalAlpha = a;
    text('VoltArk', 90, 250, `700 120px ${HEAD}`, C.acc);
    text('One electric bus fleet, two jobs', 92, 320, `600 46px ${HEAD}`, C.ink);
    text('Evacuate before the flood. Power the shelters after it.', 92, 372, `500 30px ${BODY}`, C.mute);
    text('2027 WFEO Hackathon · Challenge 4: Resilient Urban and Territorial Transport Systems', 92, 440, `500 20px ${BODY}`, C.mute);
    g.globalAlpha = 1;
  }
  function sceneMap(sc, lt) {
    const r = R[sc.strat];
    const p = ease((lt - 0.4) / Math.max(1, sc.dur - 1.6));
    const t = sc.t0 + (sc.t1 - sc.t0) * p;
    const f = drawMapAt(r, t, 20, 20);
    const s = stats(r, t, f);
    const x = 864, colr = sc.strat === 'usual' ? C.usual : C.volt;
    rr(x, 20, 396, 54, 10); g.fillStyle = colr; g.fill();
    text(sc.strat === 'usual' ? 'Business as usual' : 'VoltArk', x + 198, 56, `700 30px ${HEAD}`, '#14200f', 'center');
    text(clockOf(t), x, 128, `700 44px ${HEAD}`, C.ink);
    const rel = t < r.P.landfall ? `Landfall in ${dur(r.P.landfall - t)}` : `${dur(t - r.P.landfall)} after landfall`;
    text(rel, x, 158, `500 20px ${BODY}`, C.mute);
    const grid = t < r.P.gridFail || t >= r.P.gridFail + r.P.outageHours, gale = t >= r.P.windStop && t < r.P.windResume;
    const badge = (label, bad, bx, bw) => { rr(bx, 176, bw, 34, 17); g.fillStyle = 'rgba(8,22,24,.9)'; g.fill(); g.strokeStyle = bad ? C.bad : C.line; g.lineWidth = 1.5; g.stroke(); text(label, bx + bw / 2, 199, `600 17px ${BODY}`, bad ? '#ffd4cc' : C.ink, 'center'); };
    badge(grid ? 'Grid on' : 'Grid off', !grid, x, 110);
    badge(gale ? 'Gale: no driving' : t < r.P.windStop ? `Driving for ${dur(r.P.windStop - t)}` : 'Roads reopen', gale, x + 120, 276);
    const tiles = [
      [fmt(s.evac), 'people in shelters'],
      [fmt(s.waiting), t < r.P.windStop ? 'still waiting at stops' : 'left in the flood zone'],
      [s.needSites ? `${s.lit} of ${s.needSites}` : '—', 'sites powered, no grid'],
      [String(s.trapped), 'buses trapped by water'],
    ];
    tiles.forEach(([b, l], i) => {
      const tx = x + (i % 2) * 204, ty = 228 + Math.floor(i / 2) * 104;
      rr(tx, ty, 192, 92, 10); g.fillStyle = C.panel; g.fill();
      text(b, tx + 14, ty + 46, `700 36px ${HEAD}`, i === 3 && s.trapped ? C.bad : C.ink);
      text(l, tx + 14, ty + 74, `500 17px ${BODY}`, C.mute);
    });
    const key = [['#ffffff', 'Carrying evacuees'], ['#9fd0ff', 'Empty, to a stop'], ['#ffe14d', 'Powering a site'], ['#7fd3ff', 'Charging'], ['#ff6a55', 'Trapped / road under water'], ['#ff9f43', 'Road floods within 2 h']];
    key.forEach(([c, l], i) => { const kx = x + (i % 2) * 204, ky = 452 + Math.floor(i / 2) * 30; g.fillStyle = c; rr(kx, ky - 11, 18, 11, 3); g.fill(); text(l, kx + 26, ky, `500 16px ${BODY}`, C.mute); });
  }
  function title(s, sub) { text(s, 70, 92, `700 50px ${HEAD}`, C.ink); if (sub) text(sub, 72, 130, `500 22px ${BODY}`, C.mute); }
  function sceneStorms(sc, lt) {
    title('60 different storms, the same 24 buses', 'Landfall 16–28 h after the order · surge 2.5–5.2 m · flood up to 35% worse than forecast');
    const S = A.summary;
    const figs = [
      ['0', 'VoltArk buses trapped by water', C.volt],
      [fmt(S.usual.busesTrapped), `buses trapped with business as usual, ${fmt(S.usual.peopleTrapped)} people aboard`, C.bad],
      [`${S.voltarkVsUsual.stormsBetter} of 60`, 'storms in which VoltArk evacuates more people', C.volt],
    ];
    figs.forEach(([b, l, c], i) => {
      const a = Math.max(0, Math.min(1, (lt - 0.5 - i * 0.6) / 0.6)); g.globalAlpha = a;
      const y = 200 + i * 150; text(b, 70, y + 50, `700 64px ${HEAD}`, c); para(l, 70, y + 88, 470, `500 22px ${BODY}`, C.ink, 28);
      g.globalAlpha = 1;
    });
    // strip plot of evacuated share
    const x0 = 620, y0 = 180, w = 600, h = 430;
    rr(x0, y0, w, h, 12); g.fillStyle = C.panel; g.fill();
    text('Share of people who need a bus who are evacuated', x0 + 20, y0 + 32, `600 19px ${BODY}`, C.ink);
    const L = x0 + 64, Rr = x0 + w - 16, Tt = y0 + 56, B = y0 + h - 44;
    const sy = (v) => B - (Math.max(0.5, v) - 0.5) / 0.5 * (B - Tt);
    for (const v of [0.5, 0.6, 0.7, 0.8, 0.9, 1]) { g.strokeStyle = C.line; g.lineWidth = 1; g.beginPath(); g.moveTo(L, sy(v)); g.lineTo(Rr, sy(v)); g.stroke(); text(pct(v), L - 10, sy(v) + 5, `500 15px ${BODY}`, C.mute, 'right'); }
    const KS = ['usual', 'clock', 'voltark'], LB = ['Business as usual', 'Flood clock only', 'VoltArk'], CL = [C.usual, C.clock, C.volt];
    const cw = (Rr - L) / 3; const shown = Math.floor(Math.min(1, lt / 4) * A.ensemble.length);
    KS.forEach((k, j) => {
      const cx = L + cw * (j + 0.5);
      A.ensemble.slice(0, shown).forEach((e, i) => { const jit = ((i * 37) % 60 / 60 - 0.5) * cw * 0.55; g.fillStyle = CL[j]; g.globalAlpha = 0.8; g.beginPath(); g.arc(cx + jit, sy(e[k].evac), 4.2, 0, 7); g.fill(); g.globalAlpha = 1; });
      if (shown >= A.ensemble.length) { const vals = A.ensemble.map((e) => e[k].evac).sort((a, b) => a - b); const med = vals[Math.floor(vals.length / 2)]; g.strokeStyle = C.ink; g.lineWidth = 3; g.beginPath(); g.moveTo(cx - cw * 0.36, sy(med)); g.lineTo(cx + cw * 0.36, sy(med)); g.stroke(); }
      text(LB[j], cx, B + 30, `600 17px ${BODY}`, CL[j], 'center');
    });
  }
  function barRow(label, v, max, col, x, y, w, a) {
    text(label, x, y + 22, `500 21px ${BODY}`, C.ink);
    const bx = x + 220, bw = w - 220 - 120;
    rr(bx, y + 4, bw, 26, 6); g.fillStyle = '#0b1d20'; g.fill();
    rr(bx, y + 4, Math.max(4, bw * Math.min(1, v / max) * a), 26, 6); g.fillStyle = col; g.fill();
    text(pct(v, 1), x + w, y + 25, `700 24px ${HEAD}`, C.ink, 'right');
  }
  function sceneEquity(sc, lt) {
    title('Who is left behind', 'Share of people who need a bus who are not evacuated, case-study storm');
    const a = ease(lt / 2.2);
    const groups = [
      [`Coastal settlements (${fmt(R.voltark.kpi.areas.coast.need)} people need a bus)`, (k) => R[k].kpi.areas.coast.left / R[k].kpi.areas.coast.need],
      [`Older and disabled residents (${fmt(R.voltark.kpi.needV)} people)`, (k) => R[k].kpi.leftV / R[k].kpi.needV],
    ];
    groups.forEach(([lbl, f], gi) => {
      const y = 200 + gi * 220;
      text(lbl, 70, y, `600 26px ${HEAD}`, C.acc);
      [['usual', 'Business as usual', C.usual], ['clock', 'Flood clock only', C.clock], ['voltark', 'VoltArk', C.volt]].forEach(([k, l, c], i) => barRow(l, f(k), 0.15, c, 70, y + 18 + i * 46, 1140, a));
    });
  }
  function sceneSchedule(sc, lt) {
    title('Every decision becomes an instruction', 'Schedule of all 24 buses over the storm, a trip sheet for each driver, a text message for each stop');
    const r = R.voltark, fr = r.frames, nb = r.buses.length, Hh = r.P.horizon;
    const x0 = 70, y0 = 160, w = 700, rowH = 17;
    const sx = (x) => x0 + 56 + x / Hh * (w - 56);
    const col = { e: '#9fd0ff', l: '#ffffff', p: '#ffe14d', c: '#7fd3ff', k: '#4c6b6d', x: '#ff6a55' };
    const cat = (s, l) => (s === V.ST.STRANDED ? 'x' : s === V.ST.POWER ? 'p' : s === V.ST.CHARGE || s === V.ST.HUB ? 'c' : s === V.ST.PARK || s === V.ST.WAIT ? 'k' : (l > 0 || s === V.ST.BOARD || s === V.ST.UNLOAD) ? 'l' : 'e');
    g.fillStyle = 'rgba(255,106,85,.16)'; g.fillRect(sx(r.P.windStop), y0 - 4, sx(r.P.windResume) - sx(r.P.windStop), nb * rowH + 6);
    const upto = Math.min(fr.length, Math.floor(ease(lt / 3) * fr.length));
    for (let j = 0; j < nb; j++) {
      const y = y0 + j * rowH; let start = 0, cur = null;
      for (let i = 0; i <= upto; i++) {
        const cc = i < upto ? cat(fr[i].buses[j * 5 + 2], fr[i].buses[j * 5 + 3]) : null;
        if (cc !== cur) { if (cur !== null) { g.fillStyle = col[cur]; g.fillRect(sx(fr[start].t), y + 2, Math.max(0.8, sx(fr[i - 1].t + 1 / 12) - sx(fr[start].t)), rowH - 4); } cur = cc; start = i; }
      }
      if (j % 3 === 0) text(`Bus ${j + 1}`, x0 + 48, y + rowH - 4, `500 13px ${BODY}`, C.mute, 'right');
    }
    for (let xh = 12; xh <= Hh; xh += 12) text(`${xh} h`, sx(xh), y0 + nb * rowH + 20, `500 13px ${BODY}`, C.mute, 'center');
    text('Gale', sx(r.P.windStop) + 4, y0 - 8, `600 14px ${BODY}`, '#ffd4cc');
    // trip sheet
    const b = r.buses[0]; const ev = [];
    for (const tr of b.trips.slice(0, 4)) { ev.push([tr.tPick, `Collect at Stop ${tr.stop + 1}`, `${tr.n} aboard`]); if (tr.tDrop != null && tr.shelter >= 0) ev.push([tr.tDrop, `Drop at ${r.sites[tr.shelter].name}`, '']); }
    const tx = 810, ty = 160;
    rr(tx, ty, 400, 280, 12); g.fillStyle = C.panel; g.fill();
    text('Trip sheet · Bus 1', tx + 18, ty + 34, `700 24px ${HEAD}`, C.acc);
    ev.slice(0, 7).forEach(([tt, a, n], i) => { const yy = ty + 70 + i * 30; text(clockOf(tt).replace('Day ', 'D'), tx + 18, yy, `600 16px ${BODY}`, C.ink); text(a, tx + 132, yy, `500 16px ${BODY}`, C.ink); text(n, tx + 384, yy, `500 15px ${BODY}`, C.mute, 'right'); });
    const first = b.trips[0];
    rr(tx, ty + 296, 400, 176, 12); g.fillStyle = '#0b1d20'; g.fill(); g.strokeStyle = C.line; g.lineWidth = 1.5; g.stroke();
    text('Text message to the stop', tx + 18, ty + 326, `700 20px ${HEAD}`, C.ink);
    if (first) para(`VoltArk alert for Stop ${first.stop + 1}: your evacuation bus comes at about ${clockOf(first.tPick).slice(-5)}. Bring medicines, ID, water and a phone charger. Wheelchair users and older people board first.`, tx + 18, ty + 354, 366, `500 16px ${BODY}`, C.mute, 22);
  }
  function sceneElectrical(sc, lt) {
    title('A 40 kW connection any shelter can take', 'The shelter pack forms the island, the bus follows it, and an interlock keeps both off the dead grid');
    rr(60, 160, 1160, 470, 14); g.fillStyle = '#ffffff'; g.fill();
    if (sld.complete && sld.naturalWidth) g.drawImage(sld, 70, 166, 1140, 456);
  }
  function sceneClose(sc, lt) {
    drawMapAt(R.voltark, 61, 230, 20);
    g.fillStyle = 'rgba(12,33,36,.86)'; g.fillRect(0, 0, W, H);
    const S = A.summary; const c = V.costModel({}, R.voltark.W.sites.length, 10);
    const zone = R.voltark.W.city.nodes.filter((n) => n.zone).reduce((a, n) => a + n.pop, 0);
    const figs = [['No new', 'vehicles to buy'], [`₹${fmt(c.stormOnly / zone)}`, 'per resident of the evacuation zone, once'], [`${c.payback.toFixed(1)} years`, 'for the depot solar to pay for itself'], [`${fmt(R.voltark.kpi.dieselL)} L`, 'of diesel not trucked in, per storm']];
    figs.forEach(([b, l], i) => {
      const a = Math.max(0, Math.min(1, (lt - 0.4 - i * 0.5) / 0.5)); g.globalAlpha = a;
      const x = 70 + i * 290; text(b, x, 190, `700 52px ${HEAD}`, C.acc); para(l, x, 226, 250, `500 20px ${BODY}`, C.ink, 26);
      g.globalAlpha = 1;
    });
    const last = sc.lines[sc.lines.length - 1];
    const a2 = Math.max(0, Math.min(1, (lt - (last.start - sc.start) + 0.2) / 0.8));
    g.globalAlpha = a2;
    text('VoltArk', 640, 430, `700 110px ${HEAD}`, C.acc, 'center');
    text('Evacuate first, then energize.', 640, 490, `600 40px ${HEAD}`, C.ink, 'center');
    text('Open-source prototype: runs in any browser', 640, 540, `500 22px ${BODY}`, C.mute, 'center');
    g.globalAlpha = 1;
  }
  const DRAW = { title: sceneTitle, map: sceneMap, storms: sceneStorms, equity: sceneEquity, schedule: sceneSchedule, electrical: sceneElectrical, close: sceneClose };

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

  // single frame for checks
  if (qs.has('at')) { drawAt(Number(qs.get('at'))); status(`frame at ${qs.get('at')} s of ${TOTAL.toFixed(1)} s`); return; }
  drawAt(0.8);
  status(`ready: ${TOTAL.toFixed(1)} s`);

  async function record() {
    status('preparing audio');
    const ac = new AudioContext({ sampleRate: 48000 });
    try { await ac.resume(); } catch (e) { /* ignore */ }
    const dest = ac.createMediaStreamDestination();
    const bufs = {};
    for (const sc of scenes) for (const l of sc.lines) { const ab = await (await fetch(`narration/${l.id}.wav`)).arrayBuffer(); bufs[l.id] = await ac.decodeAudioData(ab); }
    const stream = cv.captureStream(FPS);
    stream.addTrack(dest.stream.getAudioTracks()[0]);
    const types = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    const type = types.find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 3000000, audioBitsPerSecond: 128000 });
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
    const resp = await fetch(`VoltArk-video.${ext}`, { method: 'PUT', body: blob });
    status(resp.ok ? `done ${ext} ${(blob.size / 1e6).toFixed(1)} MB ${TOTAL.toFixed(1)} s` : `upload failed ${resp.status}`);
  }
  document.getElementById('go').addEventListener('click', () => record().catch((e) => status('error ' + e.message)));
  if (qs.has('auto')) record().catch((e) => status('error ' + e.message));
})();
