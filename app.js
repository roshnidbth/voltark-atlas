{
  const V = window.VoltArk;
  const M = window.VoltArkMap;
  const AT = window.VoltArkAtlas;
  const analysisFor = (id) => (id ? ((window.VOLTARK_ANALYSES || {})[id] || null) : (window.VOLTARK_ANALYSIS || null));
  let A = analysisFor('');
  const ST = V.ST;
  const $ = (s) => document.querySelector(s);
  const KS = ['usual', 'clock', 'voltark'];
  const COL = { usual: '#9aa9a7', clock: '#7fb3ff', voltark: '#ffe14d' };
  const LABEL = { usual: 'Business as usual', clock: 'Flood clock only', voltark: 'VoltArk' };
  const AREA = { coast: 'Coastal settlements', river: 'Riverbank settlements', lowland: 'Low-lying inland' };
  const STORE = 'voltark-inputs-v2';
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const nf = new Intl.NumberFormat('en-GB');
  const fmt = (n) => nf.format(Math.round(n));
  const pct = (v, d = 0) => (100 * v).toFixed(d) + '%';
  const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const dur = (h) => { const m = Math.round(h * 60), Hh = Math.floor(m / 60), Mi = m % 60; return Hh ? `${Hh} h ${String(Mi).padStart(2, '0')} min` : `${Mi} min`; };
  const inr = (v) => (v >= 1e7 ? `₹${(v / 1e7).toFixed(2)} crore` : v >= 1e5 ? `₹${(v / 1e5).toFixed(1)} lakh` : `₹${fmt(v)}`);
  const stopName = (s) => `Stop ${s.id + 1}${s.street ? `, near ${s.street}` : ''}`;

  const FIELDS = [
    { k: 'buses', label: 'Electric buses in the fleet', min: 8, max: 48, step: 1, f: (v) => v, note: 'City buses taken off normal service for the evacuation.' },
    { k: 'batteryKWh', label: 'Battery per bus', min: 150, max: 350, step: 10, f: (v) => v + ' kWh', note: 'Indian 12 m e-buses mostly carry 150–250 kWh.' },
    { k: 'exportKW', label: 'Export power per bus', min: 10, max: 80, step: 5, f: (v) => v + ' kW', note: 'Rating of the bidirectional DC unit at each site.' },
    { k: 'pvKWp', label: 'Solar on depot roofs', min: 0, max: 3000, step: 100, f: (v) => fmt(v) + ' kWp', note: 'Recharges buses in daylight while the grid is down.' },
    { k: 'depotStoreKWh', label: 'Second-life bank per depot', min: 0, max: 3000, step: 250, f: (v) => fmt(v) + ' kWh', note: 'Retired bus packs: full when the grid goes off, refilled by spare solar.' },
    { k: 'shelterPackKWh', label: 'Second-life pack per shelter', min: 0, max: 300, step: 25, f: (v) => fmt(v) + ' kWh', note: 'One retired bus battery: carries the gale night, when no bus can move.' },
    { k: 'outageHours', label: 'Grid outage', min: 24, max: 120, step: 6, f: (v) => v + ' h', note: 'From the pre-emptive shutdown to restoration.' },
    { k: 'forecastError', label: 'Flood worse than forecast', min: -0.2, max: 0.4, step: 0.05, f: (v) => (v >= 0 ? '+' : '') + pct(v), note: 'Gauges reveal it; the planner then re-checks every route.' },
    { k: 'safetyMargin', label: 'Flood-clock safety margin', min: 0, max: 2, step: 0.25, f: (v) => Math.round(v * 60) + ' min', note: 'How long before its forecast closure a road is dropped from plans.' },
    { k: 'needShare', label: 'Zone residents who need a bus', min: 0.05, max: 0.12, step: 0.01, f: (v) => pct(v), note: 'No car, no lift, or unable to walk to a shelter.' },
    { k: 'reserve', label: 'Hard battery reserve', min: 0, max: 0.7, step: 0.05, f: (v) => (v ? pct(v) : 'none (lives first)'), note: 'Energy evacuation trips may not touch. Buys power, costs evacuees.' },
    { k: 'groundCorrection', label: 'Ground height correction', min: -4, max: 2, step: 0.5, f: (v) => (v > 0 ? '+' : '') + v.toFixed(1) + ' m', note: 'Real cities only. Radar heights read tree tops and roofs, so true ground is often lower: try −2 m.', atlas: true },
  ];
  const BASE = Object.fromEntries(FIELDS.map((x) => [x.k, V.DEFAULTS[x.k]]));
  let P = Object.assign({}, BASE);
  let storm = 'severe';
  let cityId = '';
  try {
    const s = JSON.parse(localStorage.getItem(STORE) || 'null');
    if (s && s.P) for (const x of FIELDS) if (typeof s.P[x.k] === 'number') P[x.k] = s.P[x.k];
    if (s && V.STORMS[s.storm]) storm = s.storm;
    if (s && typeof s.city === 'string' && (s.city === '' || (AT && AT.PRESETS[s.city]))) cityId = s.city;
  } catch (e) { /* storage unavailable */ }
  // ?city=puri opens a preset city (shareable links, report figures)
  const qsCity = new URLSearchParams(location.search).get('city');
  if (qsCity !== null && (qsCity === '' || (AT && AT.PRESETS[qsCity]))) cityId = qsCity;
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify({ P, storm, city: cityId })); } catch (e) { /* ignore */ } };

  let runs = null, front = null, strat = 'voltark', t = 0, playing = false, last = 0, tour = null, view = null, staticCv = null, dirty = true, selBus = 0, srHour = -1;
  const run = () => runs[strat];
  const H = () => runs.voltark.P.horizon;
  const isCase = () => storm === 'severe' && FIELDS.every((x) => P[x.k] === BASE[x.k]);
  const cityObj = () => (cityId ? V.getCity(cityId) : null);
  const cityName = () => (cityObj() ? cityObj().short : 'This simulated city');
  const fullParams = () => {
    const p = Object.assign({}, V.STORMS[storm].p, P, { city: cityId });
    if (!cityId) p.groundCorrection = 0;
    const gf = p.gridFail != null ? p.gridFail : V.DEFAULTS.gridFail;
    p.horizon = Math.max(96, Math.ceil((gf + p.outageHours + 2) / 12) * 12);
    return p;
  };

  // ---------- strategy picker ----------
  const seg = $('#seg');
  seg.innerHTML = KS.map((k) => `<button type="button" role="tab" data-k="${k}" aria-selected="${k === strat}">${LABEL[k]}</button>`).join('');
  seg.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setStrat(b.dataset.k); });
  function setStrat(k) {
    const changed = k !== strat; strat = k;
    for (const b of seg.querySelectorAll('button')) b.setAttribute('aria-selected', String(b.dataset.k === k));
    $('#blurb').textContent = V.STRATEGIES[k].blurb;
    dirty = true;
    if (runs && changed) { renderGantt(); renderTrip(); renderSankey(); }
  }

  // ---------- storms and inputs ----------
  $('#storms').innerHTML = Object.entries(V.STORMS).map(([k, s]) => `<button type="button" role="radio" data-k="${k}" aria-checked="${k === storm}"><b>${esc(s.label)}</b><span>${esc(s.blurb)}</span></button>`).join('');
  $('#storms').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    storm = b.dataset.k;
    for (const x of $('#storms').querySelectorAll('button')) x.setAttribute('aria-checked', String(x.dataset.k === storm));
    $('#f-outageHours').value = V.STORMS[storm].p.outageHours || V.DEFAULTS.outageHours;
    syncOut();
    $('#runmsg').textContent = 'Storm chosen: press Re-run the storm.';
  });
  const form = $('#form');
  form.innerHTML = FIELDS.map((x) => `<div class="field"${x.atlas ? ' data-atlas' : ''}><label for="f-${x.k}">${x.label}<output id="o-${x.k}"></output></label>
    <input id="f-${x.k}" type="range" min="${x.min}" max="${x.max}" step="${x.step}" value="${P[x.k]}"><small>${x.note}</small></div>`).join('');
  const syncOut = () => { for (const x of FIELDS) $('#o-' + x.k).textContent = x.f(Number($('#f-' + x.k).value)); };
  const syncCityFields = () => { for (const el of form.querySelectorAll('[data-atlas]')) el.hidden = !cityId; };
  form.addEventListener('input', syncOut);
  form.addEventListener('submit', (e) => e.preventDefault());
  syncOut(); syncCityFields();
  $('#run').addEventListener('click', () => {
    for (const x of FIELDS) P[x.k] = Number($('#f-' + x.k).value);
    save();
    compute();
  });
  $('#reset').addEventListener('click', () => {
    P = Object.assign({}, BASE); storm = 'severe';
    for (const x of FIELDS) $('#f-' + x.k).value = P[x.k];
    for (const x of $('#storms').querySelectorAll('button')) x.setAttribute('aria-checked', String(x.dataset.k === storm));
    syncOut();
    save();
    compute();
  });

  // ---------- cities ----------
  const CITIES = [{ id: '', short: 'Case study', name: 'Synthetic case study' }]
    .concat(AT ? Object.values(AT.PRESETS).map((c) => ({ id: c.id, short: c.short, name: c.name })) : []);
  const loadScript = (src) => new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src));
    document.head.appendChild(s);
  });
  async function ensureCity(id) {
    if (!id || V.getCity(id)) return;
    if (!(window.VOLTARK_CITIES || {})[id]) await loadScript(`cities/${id}.js?v=10`);
    V.registerCity(AT.unpack(window.VOLTARK_CITIES[id]));
    if (!(window.VOLTARK_ANALYSES || {})[id]) await loadScript(`cities/${id}-analysis.js?v=10`).catch(() => {});
  }
  function renderCityBar() {
    const all = CITIES.concat(Object.keys(window.VOLTARK_CITIES || {}).filter((id) => !CITIES.some((c) => c.id === id)).map((id) => ({ id, short: window.VOLTARK_CITIES[id].short, name: window.VOLTARK_CITIES[id].name })));
    $('#cityseg').innerHTML = all.map((c) => `<button type="button" role="radio" data-c="${esc(c.id)}" aria-checked="${c.id === cityId}" title="${esc(c.name)}">${esc(c.short)}</button>`).join('');
  }
  $('#cityseg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && b.dataset.c !== cityId) setCity(b.dataset.c); });
  async function setCity(id, done) {
    $('#busy').hidden = false; $('#busy').textContent = 'Loading the city…';
    try { await ensureCity(id); } catch (err) { $('#busy').hidden = true; $('#cityinfo').textContent = `Could not load that city: ${err.message}`; return; }
    cityId = id; A = analysisFor(id);
    if (!A && id) analyseInBackground(id);
    save(); renderCityBar(); syncCityFields();
    try { const u = new URL(location.href); if (id && AT.PRESETS[id]) u.searchParams.set('city', id); else u.searchParams.delete('city'); history.replaceState(null, '', u); } catch (e) { /* ignore */ }
    compute(done);
  }
  function renderCityInfo() {
    const c = cityObj(), w = runs.voltark.W;
    if (!c) {
      $('#cityinfo').innerHTML = `<b>Synthetic case study.</b> ${fmt(w.city.nodes.reduce((a, n) => a + n.pop, 0))} residents on a ${w.city.nodes.length}-junction street grid, built to resemble a low-lying city on the Bay of Bengal. Pick a real city above to run the same plan on real streets.`;
      return;
    }
    const by = (type, src) => w.sites.filter((s) => s.type === type && (!src || s.src === src)).length;
    const mapped = (type) => { const m = by(type, 'osm'), a = by(type, 'assumed'); return m + a === 0 ? 'none mapped' : a ? `${m} mapped, ${a} assumed` : `${m} mapped`; };
    const dep = w.depots.filter((d) => d.src === 'osm').length;
    $('#cityinfo').innerHTML = `<b>${esc(c.name)}.</b> ${esc(c.blurb)} ${fmt(c.population)} residents (${esc(c.popNote)}). `
      + `${fmt(c.nodes.length)} junctions and ${fmt(c.edges.length)} street links; ${fmt(runs.voltark.kpi.needTotal)} people in the evacuation zone need a bus. `
      + `Shelters: ${mapped('shelter')}. Health: ${mapped('health')}. Water: ${mapped('water')}. Telecom: ${mapped('telecom')}. Depots: ${dep} mapped${dep < 2 ? `, ${2 - dep} assumed` : ''}. `
      + `<span class="src">Streets, coastline, rivers and facilities © OpenStreetMap contributors${c.sources && c.sources.osm ? ` (data of ${esc(c.sources.osm.slice(0, 10))})` : ''}; ground height: ${esc((c.sources && c.sources.dem) || 'terrain tiles')}.</span>`;
  }

  let computeJob = 0;
  function compute(done) {
    $('#busy').hidden = false;
    $('#busy').textContent = `Simulating the storm in ${cityObj() ? cityObj().short : 'the case-study city'} for three strategies…`;
    $('#runmsg').textContent = 'Running…';
    const job = ++computeJob;
    setTimeout(() => {
      const t0 = performance.now();
      const pf = fullParams();
      runs = V.compare(pf);
      front = null;
      $('#busy').hidden = true;
      t = Math.min(t, H());
      $('#scrub').max = H();
      selBus = Math.min(selBus, runs.voltark.buses.length - 1);
      layout();
      renderAll();
      if (done) done();
      // the reserve sweep is eight more full storms: show everything else first, then fill in its two charts
      setTimeout(() => {
        if (job !== computeJob) return;
        front = V.frontier(pf, [...new Set([0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, P.reserve])].sort((x, y) => x - y));
        renderFrontier();
        $('#runmsg').textContent = `${3 + front.length} full storms simulated in ${((performance.now() - t0) / 1000).toFixed(1)} s.`;
      }, 60);
    }, 40);
  }

  // ---------- headline ----------
  const plural = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`;
  // VoltArk against business as usual, said honestly whichever way it goes
  function versus(v, u) {
    const d = v.evacuated - u.evacuated;
    const risk = u.busesStranded ? `Business as usual traps ${plural(u.busesStranded, 'bus', 'buses')} with ${plural(u.trapped, 'person', 'people')} aboard` : u.stormBusH > 0.05 ? `Business as usual drives ${u.stormBusH.toFixed(1)} bus-hours in the gale` : '';
    if (Math.abs(d) <= Math.max(2, 0.005 * v.needTotal)) return { big: 'Same', line: `evacuation as business as usual (${d >= 0 ? '+' : '−'}${plural(Math.abs(d), 'person', 'people')}), with no bus in floodwater or gale`, sub: risk || `${fmt(v.leftBehind)} left behind; at least ${fmt(v.limit)} could not be reached by any safe plan`, d };
    if (d > 0) return { big: `+${fmt(d)}`, line: 'more people reach shelters than with business as usual', sub: `${fmt(v.leftBehind)} left behind; at least ${fmt(v.limit)} could not be reached by any safe plan`, d };
    return { big: `−${fmt(-d)}`, line: 'fewer people reach shelters than business as usual, which sends buses down streets about to flood', sub: risk || 'VoltArk keeps every bus out of water and wind', d };
  }
  function renderFigs() {
    const u = runs.usual.kpi, v = runs.voltark.kpi;
    const vs = versus(v, u);
    const figs = [
      [pct(v.evacuated / v.needTotal, 1), 'of people who need a bus are evacuated', `Business as usual: ${pct(u.evacuated / u.needTotal, 1)}`],
      [vs.big, vs.line, vs.sub],
      [pct(v.essCoverage), `of essential load powered through the ${runs.voltark.P.outageHours} h blackout`, 'without trading a single evacuee for power'],
    ];
    if (A && isCase()) figs.push([`${A.summary.voltark.stormsWithTrapped} of 60`, 'simulated storms in which a VoltArk bus is trapped by water', `Business as usual: ${plural(A.summary.usual.stormsWithTrapped, 'storm', 'storms')}, ${plural(A.summary.usual.busesTrapped, 'bus', 'buses')} trapped`]);
    else figs.push([String(v.busesStranded), 'buses trapped by water', `Business as usual: ${u.busesStranded}${u.busesStranded ? `, with ${plural(u.trapped, 'person', 'people')} aboard` : ''}`]);
    figs.push([fmt(v.dieselL), 'litres of diesel not trucked in', `${(v.co2Kg / 1000).toFixed(1)} t of CO₂ avoided`]);
    $('#figs').innerHTML = figs.map(([b, s, m]) => `<div class="fig"><b>${b}</b><span>${s}</span><small>${m}</small></div>`).join('');
  }

  // ---------- map ----------
  function layout() {
    const cv = $('#map'); const r = cv.getBoundingClientRect();
    if (!runs || r.width < 10) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
    view = M.makeView(runs.voltark.W, r.width, r.height, dpr);
    staticCv = M.drawStatic(view, runs.voltark.W);
    dirty = true;
  }
  function drawMap() {
    if (!view || !runs) return;
    const g = $('#map').getContext('2d');
    const f = M.drawFrame(g, view, run(), t, staticCv, { highlight: selBus });
    drawOverlay(run(), f);
  }
  const CATS = [['e', '#9fd0ff', 'Empty, heading to a stop'], ['l', '#ffffff', 'Carrying evacuees'], ['p', '#ffe14d', 'Powering a site'], ['c', '#7fd3ff', 'Charging (grid, solar or bank)'], ['k', '#4c6b6d', 'Parked or waiting'], ['x', '#ff6a55', 'Trapped by water or flat']];
  function cat(s, l) {
    if (s === ST.STRANDED) return 'x';
    if (s === ST.POWER) return 'p';
    if (s === ST.CHARGE || s === ST.HUB) return 'c';
    if (s === ST.PARK || s === ST.WAIT) return 'k';
    if (l > 0 || s === ST.BOARD || s === ST.UNLOAD) return 'l';
    return 'e';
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
    let waiting = 0; for (const k of f.waiting) waiting += k;
    let energy = 0; const nb = f.buses.length / 5; for (let j = 0; j < nb; j++) energy += f.buses[j * 5 + 4];
    const needSites = r.sites.filter((s) => M.siteNeeds(p, s, t)).length;
    const litN = f.lit.reduce((a, b) => a + (b ? 1 : 0), 0);
    $('#live').innerHTML = [
      [fmt(ser.evacuated), 'people in shelters'],
      [fmt(waiting), t < p.windStop ? 'still waiting at stops' : 'left behind in the flood zone'],
      [(energy * p.batteryKWh / 1000).toFixed(1) + ' MWh', 'left in the buses'],
      [needSites ? `${litN} of ${needSites}` : '—', 'sites without grid, powered'],
    ].map(([b, s]) => `<div><b>${b}</b><span>${s}</span></div>`).join('');
    const counts = {};
    for (let j = 0; j < nb; j++) { const k = cat(f.buses[j * 5 + 2], f.buses[j * 5 + 3]); counts[k] = (counts[k] || 0) + 1; }
    $('#fleet').innerHTML = CATS.map(([k, c, l]) => `<div><i style="background:${c}"></i>${l}<em>${counts[k] || 0}</em></div>`).join('');
    $('#scrub').value = t;
    if (Math.floor(t) !== srHour) { srHour = Math.floor(t); $('#srsum').textContent = `Day ${day}, ${String(hh).padStart(2, '0')}:00. ${fmt(ser.evacuated)} people in shelters, ${fmt(waiting)} waiting, ${needSites ? litN + ' of ' + needSites + ' sites powered' : 'grid on'}.`; }
  }
  function renderMarks() {
    const p = runs.voltark.P, h = H();
    const m = [['Order', 0], ['Grid off', p.gridFail], ['Landfall', p.landfall], ['Grid back', Math.min(h, p.gridFail + p.outageHours)]];
    $('#marks').innerHTML = m.map(([l, x]) => `<span style="left:${(100 * x / h).toFixed(2)}%">${l}</span>`).join('');
  }

  // tooltip
  const clockStr = (tt) => { const { day, hour } = V.clockOf(run().P, tt); const hh = Math.floor(hour); return `day ${day}, ${String(hh).padStart(2, '0')}:${String(Math.floor((hour - hh) * 60)).padStart(2, '0')}`; };
  const hm = (tt) => { const { day, hour } = V.clockOf(run().P, tt); const hh = Math.floor(hour); return `D${day} ${String(hh).padStart(2, '0')}:${String(Math.floor((hour - hh) * 60)).padStart(2, '0')}`; };
  $('#map').addEventListener('mousemove', (e) => {
    if (!runs || !view) return;
    const rc = e.currentTarget.getBoundingClientRect(); const mx = e.clientX - rc.left, my = e.clientY - rc.top;
    const r = run(), w = r.W, c = w.city, f = M.frameAt(r, t);
    let best = null, bd = 16;
    const near = (node) => Math.hypot(M.X(view, c.nodes[node].x) - mx, M.Y(view, c.nodes[node].y) - my);
    r.sites.forEach((s, j) => { const d = near(s.node); if (d < bd) { bd = d; best = { kind: 'site', s, j }; } });
    r.stops.forEach((s, j) => { const d = near(s.node); if (d < bd) { bd = d; best = { kind: 'stop', s, j }; } });
    w.depots.forEach((d0) => { const d = near(d0.node); if (d < bd) { bd = d; best = { kind: 'depot', s: d0 }; } });
    const tip = $('#tip');
    if (!best) { tip.hidden = true; return; }
    let html = '';
    if (best.kind === 'site') {
      const s = best.s; const T = V.SITE_TYPES[s.type];
      html = `<b>${esc(s.name)}</b><br>${esc(T.label)}`;
      if (s.src) html += s.src === 'osm' ? ' · mapped in OpenStreetMap' : ' · assumed (none mapped here)';
      if (s.type === 'shelter') html += `<br>${fmt(f.occ[best.j])} of ${fmt(s.cap)} places taken`;
      if (s.essDem > 0) html += `<br>Essential energy supplied over the outage: ${pct(s.essSrv / s.essDem)}`;
      if (s.backupH) html += `<br>Own backup: ${s.backupH} h`;
      if (s.type === 'shelter' && r.P.shelterPackKWh > 0 && strat === 'voltark') html += `<br>Own second-life pack: ${fmt(r.P.shelterPackKWh)} kWh`;
    } else if (best.kind === 'stop') {
      const s = best.s; const cut = w.cutA[s.node];
      html = `<b>${esc(stopName(s))}</b><br>${esc(AREA[s.area])}<br>${fmt(f.waiting[best.j])} of ${fmt(s.need)} people still to collect<br>${fmt(s.needV)} need help boarding`;
      html += `<br>Street floods: ${isFinite(cut) ? clockStr(cut) : 'stays passable'}`;
    } else html = `<b>${esc(best.s.name)}</b><br>Grid chargers until the shutdown, then rooftop solar and a second-life battery bank${best.s.src === 'assumed' ? '<br>Assumed: no second bus station is mapped far enough away' : ''}`;
    tip.innerHTML = html; tip.hidden = false;
    tip.style.left = Math.min(mx + 14, rc.width - 250) + 'px'; tip.style.top = Math.min(my + 14, rc.height - 110) + 'px';
  });
  $('#map').addEventListener('mouseleave', () => { $('#tip').hidden = true; });

  // ---------- comparison ----------
  function bars(rows, max) {
    return rows.map(([label, v, s, c]) => `<div class="row"><span>${label}</span><span class="bar"><i style="width:${Math.max(0, Math.min(100, 100 * v / (max || 1e-9))).toFixed(1)}%;background:${c}"></i></span><b>${s}</b></div>`).join('');
  }
  function renderCompare() {
    const M6 = [
      { h: 'Evacuated', f: (k) => k.evacuated / k.needTotal, s: (v) => pct(v, 1), max: 1 },
      { h: 'Older and disabled residents evacuated', f: (k) => k.evacuatedV / k.needV, s: (v) => pct(v, 1), max: 1 },
      { h: 'People left behind', f: (k) => k.leftBehind, s: fmt },
      { h: 'Buses trapped by water', f: (k) => k.busesStranded, s: (v) => String(v) },
      { h: 'Bus-hours driven in gale-force wind', f: (k) => k.stormBusH, s: (v) => v.toFixed(1) },
      { h: 'Essential load powered in the blackout', f: (k) => k.essCoverage, s: (v) => pct(v), max: 1 },
    ];
    $('#cmp').innerHTML = M6.map((m) => {
      const vals = KS.map((k) => m.f(runs[k].kpi));
      const max = m.max || Math.max(1e-9, ...vals);
      return `<div class="metric"><h3>${m.h}</h3>${bars(KS.map((k, i) => [LABEL[k], vals[i], m.s(vals[i]), COL[k]]), max)}</div>`;
    }).join('');
    const v = runs.voltark.kpi;
    $('#limitnote').textContent = `Physical limit: ${fmt(v.limit)} people only became ready to leave after their street had flooded, or too late to reach a shelter before the gale, so no plan that keeps buses out of water and wind could have saved them. VoltArk leaves ${fmt(v.leftBehind)} behind, within ${fmt(v.leftBehind - v.limit)} of that limit.`;
  }

  // ---------- 60 storms ----------
  function renderRobust() {
    const job = analysing.get(cityId);
    if (!A && job) {
      // a city built live: its 60 storms are running in a worker
      $('#robust').hidden = false;
      $('#robustnote').textContent = `Running 60 storms for ${cityObj() ? cityObj().name : 'this city'} in the background, so the page stays usable: ${Math.round(100 * job.done / Math.max(1, job.total))}% done (${job.step}). About 240 full storms; this panel and the design levers fill in when they finish.`;
      $('#robustfigs').innerHTML = `<div class="fig progress"><span class="bar"><i style="width:${(100 * job.done / Math.max(1, job.total)).toFixed(1)}%"></i></span></div>`;
      $('#ens1').innerHTML = ''; $('#ens2').innerHTML = '';
      return;
    }
    if (!A) { $('#robust').hidden = true; return; }
    $('#robust').hidden = false;
    const S = A.summary;
    $('#robustnote').textContent = `${cityObj() ? cityObj().name : 'The case-study city'}, 60 storms sampled by Latin hypercube: landfall 16–28 h after the order, surge 2.5–5.2 m, river rise 1.5–3.5 m, rain ponding 0.4–1.0 m, flood 10% better to 35% worse than forecast, half of people ready after 4–8 h, blackout 48–120 h, 8–12% of residents needing a bus. Same 24 buses, default settings. (This panel does not change with the settings below.)`;
    const VU = S.voltarkVsUsual;
    const worse = VU.stormsWorse != null ? VU.stormsWorse : 60 - VU.stormsBetter - (VU.stormsEqual || 0);
    const med = Math.round(VU.morePeopleMedian);
    const items = [
      [String(S.voltark.stormsWithTrapped), 'storms in which a VoltArk bus is trapped by water', `Business as usual: ${plural(S.usual.stormsWithTrapped, 'storm', 'storms')}, ${plural(S.usual.busesTrapped, 'bus', 'buses')}, ${plural(S.usual.peopleTrapped, 'person', 'people')} aboard`],
      [String(S.voltark.stormsWithGaleDriving), 'storms with VoltArk buses driving in gale-force wind', `Business as usual: ${S.usual.stormsWithGaleDriving}; flood clock only: ${S.clock.stormsWithGaleDriving}, as its buses head back to depots`],
      [med === 0 ? 'Same' : `${med > 0 ? '+' : '−'}${fmt(Math.abs(med))}`, med === 0 ? 'number of people evacuated as business as usual in the median storm' : `${med > 0 ? 'more' : 'fewer'} people evacuated than business as usual in the median storm`, `More in ${VU.stormsBetter} of 60 storms${worse ? `, fewer in ${worse} (at most ${fmt(Math.abs(Math.min(0, VU.morePeopleMin)))} fewer)` : ''}${VU.stormsEqual ? `, the same in ${VU.stormsEqual}` : ''}`],
      [pct(S.voltark.covMedian), 'median share of essential load powered', `9 storms in 10 above ${pct(S.voltark.covP10)}; gale night ${pct(S.voltark.galeMedian)}`],
    ];
    $('#robustfigs').innerHTML = items.map(([b, s, m]) => `<div class="fig"><b>${b}</b><span>${s}</span><small>${m}</small></div>`).join('');
    strip($('#ens1'), A.ensemble.map((e) => KS.map((k) => e[k].evac)), [0.5, 1], [0.5, 0.6, 0.7, 0.8, 0.9, 1], (v) => pct(v));
    strip($('#ens2'), A.ensemble.map((e) => KS.map((k) => e[k].cov)), [0, 1], [0, 0.25, 0.5, 0.75, 1], (v) => pct(v));
  }
  function strip(svg, rows, yr, yt, yf) {
    const w = svg.clientWidth || 600, h = svg.clientHeight || 240, L = 52, R = 10, T = 10, B = 28;
    const sy = (y) => h - B - (Math.max(yr[0], y) - yr[0]) / (yr[1] - yr[0]) * (h - T - B);
    const cw = (w - L - R) / KS.length;
    let o = '';
    for (const y of yt) { o += `<line x1="${L}" x2="${w - R}" y1="${sy(y)}" y2="${sy(y)}" stroke="#24494e"/><text x="${L - 6}" y="${sy(y) + 4}" text-anchor="end">${yf(y)}</text>`; }
    KS.forEach((k, j) => {
      const cx = L + cw * (j + 0.5);
      const vals = rows.map((r) => r[j]);
      vals.forEach((v, i) => { const jit = ((i * 37) % 60 / 60 - 0.5) * cw * 0.55; o += `<circle cx="${(cx + jit).toFixed(1)}" cy="${sy(v).toFixed(1)}" r="3.2" fill="${COL[k]}" fill-opacity=".75"/>`; });
      const med = [...vals].sort((a, b) => a - b)[Math.floor(vals.length / 2)];
      o += `<line x1="${cx - cw * 0.36}" x2="${cx + cw * 0.36}" y1="${sy(med)}" y2="${sy(med)}" stroke="#eaf3f1" stroke-width="2.5"/>`;
      o += `<text x="${cx}" y="${h - 9}" text-anchor="middle" class="lab">${LABEL[k]}</text>`;
    });
    svg.innerHTML = o;
  }

  // ---------- equity ----------
  function renderEquity() {
    const areas = Object.keys(AREA).filter((a) => runs.voltark.kpi.areas[a] && runs.voltark.kpi.areas[a].need > 0);
    $('#eq1').innerHTML = areas.map((a) => {
      const need = runs.voltark.kpi.areas[a].need;
      const vals = KS.map((k) => runs[k].kpi.areas[a].left / runs[k].kpi.areas[a].need);
      return `<div class="eqgroup"><b>${AREA[a]} <small>(${fmt(need)} people need a bus)</small></b>${bars(KS.map((k, i) => [LABEL[k], vals[i], `${pct(vals[i], 1)} · ${fmt(runs[k].kpi.areas[a].left)}`, COL[k]]), Math.max(0.05, ...vals))}</div>`;
    }).join('');
    const vals = KS.map((k) => runs[k].kpi.leftV / runs[k].kpi.needV);
    $('#eq2').innerHTML = `<div class="eqgroup"><b>Need help boarding <small>(${fmt(runs.voltark.kpi.needV)} people)</small></b>${bars(KS.map((k, i) => [LABEL[k], vals[i], `${pct(vals[i], 1)} · ${fmt(runs[k].kpi.leftV)}`, COL[k]]), Math.max(0.05, ...vals))}</div>
      <p class="note">VoltArk boards people who need help first and empties the stops that flood first. Low-floor buses with ramps make that possible without a separate fleet.</p>`;
  }

  // ---------- fleet schedule ----------
  function renderGantt() {
    const svg = $('#gantt'); const r = run(); const p = r.P; const h = H();
    const nb = r.buses.length, rowH = 15, L = 62, R = 10, T = 22;
    const w = svg.clientWidth || 900, ht = T + nb * rowH + 26;
    svg.setAttribute('height', ht); svg.style.height = ht + 'px';
    const sx = (x) => L + x / h * (w - L - R);
    const col = Object.fromEntries(CATS.map(([k, c]) => [k, c]));
    let o = `<rect x="${sx(p.windStop)}" y="${T - 4}" width="${sx(p.windResume) - sx(p.windStop)}" height="${nb * rowH + 6}" fill="rgba(255,106,85,.16)"/><text x="${sx(p.windStop) + 3}" y="${T - 8}">Gale</text>`;
    o += `<rect x="${sx(p.gridFail)}" y="${T + nb * rowH + 4}" width="${sx(Math.min(h, p.gridFail + p.outageHours)) - sx(p.gridFail)}" height="5" fill="#ff6a55"/>`;
    for (let x = 12; x <= h; x += 12) o += `<text x="${sx(x)}" y="${ht - 4}" text-anchor="middle">${x} h</text>`;
    const fr = r.frames;
    for (let j = 0; j < nb; j++) {
      const y = T + j * rowH;
      let start = 0, cur = null;
      for (let i = 0; i <= fr.length; i++) {
        const c = i < fr.length ? cat(fr[i].buses[j * 5 + 2], fr[i].buses[j * 5 + 3]) : null;
        if (c !== cur) {
          if (cur !== null) o += `<rect x="${sx(fr[start].t).toFixed(1)}" y="${y + 2}" width="${Math.max(0.8, sx(fr[i - 1].t + 1 / 12) - sx(fr[start].t)).toFixed(1)}" height="${rowH - 4}" fill="${col[cur]}"/>`;
          cur = c; start = i;
        }
      }
      o += `<rect class="hit" data-b="${j}" x="0" y="${y}" width="${w}" height="${rowH}" fill="${j === selBus ? 'rgba(255,45,122,.22)' : 'transparent'}"/>`;
      o += `<text x="${L - 6}" y="${y + rowH - 4}" text-anchor="end" class="${j === selBus ? 'lab' : ''}">Bus ${j + 1}</text>`;
    }
    o += `<line id="gcur" x1="${sx(t)}" x2="${sx(t)}" y1="${T - 4}" y2="${T + nb * rowH + 2}" stroke="#eaf3f1" stroke-dasharray="3 3"/>`;
    svg.innerHTML = o;
    $('#ganttkey').innerHTML = CATS.map(([, c, l]) => `<span><i style="background:${c}"></i>${l}</span>`).join('') + '<span><i style="background:#ff6a55;height:4px"></i>Grid off (bottom line)</span><span><i style="background:rgba(255,106,85,.35)"></i>Gale: no driving</span>';
  }
  $('#gantt').addEventListener('click', (e) => { const r = e.target.closest('[data-b]'); if (r) { selBus = Number(r.dataset.b); renderGantt(); renderTrip(); dirty = true; } });

  // ---------- the plan as files a depot can work from ----------
  const csvCell = (v) => { const s = String(v == null ? '' : v); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  function download(name, rows) {
    const text = '\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n'; // BOM so spreadsheets read street names right
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  const fileBase = () => `voltark-${cityId || 'case-study'}-${storm}-${strat}`;
  $('#dlBuses').addEventListener('click', () => {
    const r = run(); const W = r.W; const rows = [];
    r.buses.forEach((b, j) => {
      for (const [tt, action, people] of tripEvents(r, b)) rows.push([`Bus ${j + 1}`, tt, hm(tt), action, people]);
      if (!b.trips.length && !b.log.length) rows.push([`Bus ${j + 1}`, 0, hm(0), `Stand by at ${W.depots[b.home].name}`, '']);
    });
    rows.sort((x, y) => (parseInt(x[0].slice(4), 10) - parseInt(y[0].slice(4), 10)) || x[1] - y[1]);
    download(`${fileBase()}-bus-schedule.csv`, [['Bus', 'Time', 'Action', 'People']].concat(rows.map((x) => [x[0], x[2], x[3], x[4]])));
  });
  $('#dlStops').addEventListener('click', () => {
    const r = run(); const W = r.W;
    const first = new Map(), last = new Map(), took = new Map();
    for (const b of r.buses) for (const tr of b.trips) {
      if (!first.has(tr.stop) || tr.tPick < first.get(tr.stop)) first.set(tr.stop, tr.tPick);
      if (!last.has(tr.stop) || tr.tPick > last.get(tr.stop)) last.set(tr.stop, tr.tPick);
      took.set(tr.stop, (took.get(tr.stop) || 0) + tr.n);
    }
    const rows = r.stops.map((s) => [`Stop ${s.id + 1}`, s.street || '', AREA[s.area], s.need, s.needV,
      first.has(s.id) ? hm(first.get(s.id)) : 'no bus', last.has(s.id) ? hm(last.get(s.id)) : '', took.get(s.id) || 0,
      isFinite(W.cutF[s.node]) ? hm(W.cutF[s.node]) : 'stays passable']);
    download(`${fileBase()}-stops.csv`, [['Stop', 'Near street', 'Area', 'People who need a bus', 'Of whom need help boarding', 'First bus', 'Last bus', 'People collected', 'Street floods (forecast)']].concat(rows));
  });
  function tripEvents(r, b) {
    const W = r.W; const ev = [];
    for (const tr of b.trips) {
      ev.push([tr.tPick, `Collect at ${stopName(r.stops[tr.stop])} (${AREA[r.stops[tr.stop].area].toLowerCase()})`, `${tr.n} aboard, ${tr.nv} need help`]);
      if (tr.trapped) ev.push([tr.tLeave || tr.tPick + 0.01, 'Cut off by water: no route to any shelter', `${tr.n} trapped`]);
      else if (tr.tDrop != null && tr.shelter >= 0) ev.push([tr.tDrop, `Drop at ${r.sites[tr.shelter].name}`, `${tr.n} sheltered`]);
    }
    for (const l of b.log) {
      if (l.kind === 'power') ev.push([l.t, `Park and power ${r.sites[l.site].name}`, '']);
      else if (l.kind === 'hub') ev.push([l.t, `Recharge at ${W.depots[l.depot].name} (solar and bank)`, '']);
      else if (l.kind === 'charge') ev.push([l.t, `Top up at ${W.depots[l.depot].name}`, '']);
      else if (l.kind === 'depot') ev.push([l.t, `Return to ${W.depots[l.depot].name}`, '']);
    }
    return ev.sort((x, y) => x[0] - y[0]);
  }
  function renderTrip() {
    const r = run(); const b = r.buses[selBus]; if (!b) return;
    const ev = tripEvents(r, b);
    const first = b.trips[0];
    const sms = first ? `VoltArk alert for ${stopName(r.stops[first.stop])}: an evacuation bus reaches you at about ${hm(first.tPick).slice(3)} on day ${V.clockOf(r.P, first.tPick).day}. Bring medicines, ID, water and phone charger. Wheelchair users and older people board first. Destination: ${first.shelter >= 0 ? r.sites[first.shelter].name : 'the nearest open shelter'}.` : '';
    $('#trip').innerHTML = `<div class="tripside"><label for="busSel">Trip sheet for</label>
      <select id="busSel">${r.buses.map((x, i) => `<option value="${i}" ${i === selBus ? 'selected' : ''}>Bus ${i + 1}</option>`).join('')}</select>
      <p class="note">${LABEL[strat]} · ${b.trips.length} evacuation trips · ${fmt(b.km)} km driven</p>
      ${sms ? `<div class="sms"><b>Text message to the first stop</b><p id="smsText">${esc(sms)}</p><button type="button" id="copySms">Copy</button></div>` : ''}</div>
      <div class="scroll tripscroll"><table class="cost"><thead><tr><th>Time</th><th>Action</th><th>People</th></tr></thead><tbody>${ev.map(([tt, a, n]) => `<tr><td>${hm(tt)}</td><td>${esc(a)}</td><td>${esc(n)}</td></tr>`).join('') || '<tr><td colspan="3">No trips in this run.</td></tr>'}</tbody></table></div>`;
    $('#busSel').addEventListener('change', (e) => { selBus = Number(e.target.value); renderGantt(); renderTrip(); dirty = true; });
    const cp = $('#copySms');
    if (cp) cp.addEventListener('click', () => {
      const ok = () => { cp.textContent = 'Copied'; }, bad = () => { cp.textContent = 'Select the text to copy'; };
      try { navigator.clipboard.writeText(sms).then(ok, bad); } catch (e) { bad(); }
    });
  }

  // ---------- energy ----------
  function renderSankey() {
    const svg = $('#sankey'); const k = run().kpi; const L = k.ledger;
    const src = [['Charged before the order', L.start, '#9aa9a7'], ['Grid charging (before and after the outage)', L.grid, '#7fb3ff'], ['Depot solar', L.solar, '#ffe14d'], ['Second-life banks', L.bank, '#ff9f43']].filter((x) => x[1] > 1);
    const use = [['Evacuation driving', L.driveEvac, '#eaf3f1'], ['Relay driving', L.driveRelay, '#a7c0bd'], ['Essential loads', L.busEss, '#ffe14d'], ['Fans (surplus only)', Math.max(0, L.delivered - L.busEss - L.toPacks), '#ffd0a0'], ['Into shelter packs', L.toPacks, '#e0b84a'], ['Inverter losses', L.losses, '#ff6a55'], ['Left in batteries', L.end, '#4c6b6d']].filter((x) => x[1] > 1);
    const w = svg.clientWidth || 600, h = svg.clientHeight || 320;
    const narrow = w < 560;
    const LW = narrow ? 96 : 168, RW = narrow ? 96 : 150, bw = 12, gap = 9, T = 8;
    const tot = src.reduce((a, x) => a + x[1], 0);
    const scale = (h - T * 2 - gap * (Math.max(src.length, use.length) - 1)) / tot;
    const xl = LW, xr = w - RW - bw, xm = (xl + xr) / 2 - bw / 2;
    const mh = tot * scale, my = (h - mh) / 2;
    const band = (x0, y0, x1, y1, f, c) => { const mx = (x0 + x1) / 2; return `<path d="M${x0},${(y0 + f / 2).toFixed(1)} C${mx},${(y0 + f / 2).toFixed(1)} ${mx},${(y1 + f / 2).toFixed(1)} ${x1},${(y1 + f / 2).toFixed(1)}" stroke="${c}" stroke-opacity=".4" stroke-width="${f.toFixed(1)}" fill="none"/>`; };
    let o = `<rect x="${xm}" y="${my}" width="${bw}" height="${mh}" fill="#eaf3f1"/><text x="${xm + bw / 2}" y="${my - 4 < 12 ? my + mh + 14 : my - 4}" text-anchor="middle" class="lab">Bus batteries</text>`;
    let y = T, off = 0;
    for (const s of src) { const hh = s[1] * scale; o += band(xl + bw, y, xm, my + off, hh, s[2]); o += `<rect x="${xl}" y="${y}" width="${bw}" height="${hh}" fill="${s[2]}"/><text x="${xl - 6}" y="${y + hh / 2 + 4}" text-anchor="end">${s[0]}</text><text x="${xl - 6}" y="${y + hh / 2 + 18}" text-anchor="end" class="lab">${fmt(s[1])}</text>`; y += hh + gap; off += hh; }
    y = T; off = 0;
    for (const u of use) { const hh = u[1] * scale; o += band(xm + bw, my + off, xr, y, hh, u[2]); o += `<rect x="${xr}" y="${y}" width="${bw}" height="${hh}" fill="${u[2]}"/><text x="${xr + bw + 6}" y="${y + hh / 2 + 4}">${u[0]} <tspan class="lab">${fmt(u[1])}</tspan></text>`; y += hh + gap; off += hh; }
    svg.innerHTML = o;
    const bal = Math.abs(L.start + L.grid + L.solar + L.bank - (L.driveEvac + L.driveRelay + L.delivered + L.losses + L.end));
    $('#ledgernote').textContent = `${LABEL[strat]}. In: ${fmt(tot)} kWh. Out: ${fmt(L.driveEvac + L.driveRelay + L.delivered + L.losses + L.end)} kWh. Imbalance: ${bal < 0.5 ? 'none' : fmt(bal) + ' kWh'}.${L.bankIn > 1 ? ` Spare solar also put ${fmt(L.bankIn)} kWh back into the depot banks.` : ''}${L.packs.served > 1 ? ` The shelter packs, charged from the grid before the storm, supplied another ${fmt(L.packs.served)} kWh directly.` : ''}`;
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
      if (s.label) { const p = s.pts[s.labelAt != null ? Math.min(s.labelAt, s.pts.length - 1) : s.pts.length - 1]; out += `<text class="lab" x="${sx(p[0]) + (s.dx || -6)}" y="${sy(p[1]) + (s.dy || -8)}" text-anchor="${s.anchor || 'end'}" style="fill:${s.c}">${s.label}</text>`; }
    }
    for (const m of o.rings || []) out += `<circle cx="${sx(m[0])}" cy="${sy(m[1])}" r="8" fill="none" stroke="#eaf3f1" stroke-width="2"/>`;
    if (o.cursor != null) out += `<line x1="${sx(o.cursor)}" x2="${sx(o.cursor)}" y1="${T}" y2="${h - B}" stroke="#eaf3f1" stroke-dasharray="3 3"/>`;
    svg.innerHTML = out;
  }
  function ticks(lo, hi, n) { const step = niceStep((hi - lo) / n); const out = []; for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(v); return out; }
  function niceStep(x) { const p = Math.pow(10, Math.floor(Math.log10(x))); const m = x / p; return (m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10) * p; }

  function renderFrontier() {
    if (!front) { for (const id of ['#fr1', '#fr2']) $(id).innerHTML = '<text x="20" y="40" class="lab">Running the reserve sweep…</text>'; return; }
    const ev = front.map((f) => f.evacuated);
    const lo = Math.floor(Math.min(...ev) / 500) * 500, hi = Math.ceil(front[0].needTotal / 500) * 500;
    const near = front.reduce((a, f) => (Math.abs(f.reserve - P.reserve) < Math.abs(a.reserve - P.reserve) ? f : a), front[0]);
    const xt = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7];
    chart($('#fr1'), {
      x: [0, 0.7], y: [lo, hi], xt, xf: (x) => pct(x), yt: ticks(lo, hi, 4), yf: fmt,
      series: [{ pts: front.map((f) => [f.reserve, f.evacuated]), c: COL.voltark, dots: true },
        { pts: [[0, front[0].needTotal], [0.7, front[0].needTotal]], c: '#a7c0bd', w: 1, label: 'Everyone who needs a bus', dy: 16 }],
      rings: [[near.reserve, near.evacuated]],
    });
    chart($('#fr2'), {
      x: [0, 0.7], y: [0, 1], xt, xf: (x) => pct(x), yt: [0, 0.25, 0.5, 0.75, 1], yf: (v) => pct(v),
      series: [{ pts: front.map((f) => [f.reserve, f.essCoverage]), c: COL.voltark, dots: true }],
      rings: [[near.reserve, near.essCoverage]],
    });
  }

  function renderTimeline() {
    const p = runs.voltark.P;
    const need = runs.voltark.kpi.needTotal;
    const top = Math.ceil(need / 5000) * 5000;
    const xEnd = Math.ceil((p.windStop + 2) / 6) * 6;
    chart($('#tl1'), {
      x: [0, xEnd], y: [0, top], xt: ticks(0, xEnd, 4), xf: (x) => `${x} h`, yt: ticks(0, top, 4), yf: fmt,
      bands: [{ x0: p.windStop, x1: xEnd, c: 'rgba(255,106,85,.12)', l: 'Gale' }],
      series: KS.map((k) => ({ pts: runs[k].series.filter((s) => s.t <= xEnd).map((s) => [s.t, s.evacuated]), c: COL[k], label: k === 'usual' ? 'Business as usual' : k === 'voltark' ? 'VoltArk (and flood clock only)' : '', labelAt: k === 'usual' ? Math.round(xEnd * 2.6) : Math.round(xEnd * 1.9), dy: k === 'usual' ? 26 : -12 })),
      cursor: t <= xEnd ? t : null,
    });
    const ser = runs.voltark.series;
    const ymax = Math.ceil(Math.max(...ser.map((s) => Math.max(s.essDemKW, s.essSrvKW || 0))) / 50) * 50 || 50;
    chart($('#tl2'), {
      x: [0, H()], y: [0, ymax], xt: ticks(0, H(), 4), xf: (x) => `${x} h`, yt: ticks(0, ymax, 4), yf: (v) => fmt(v),
      bands: [{ x0: p.windStop, x1: p.windResume, c: 'rgba(255,106,85,.14)', l: 'Gale' }],
      series: [
        { pts: ser.map((s) => [s.t, s.essSrvKW || 0]), c: COL.voltark, fill: 'rgba(255,225,77,.28)', w: 1.5 },
        { pts: ser.map((s) => [s.t, s.essDemKW]), c: '#eaf3f1', w: 1.5, label: 'Needed', labelAt: Math.round((p.gridFail + 6) * 4), dy: -8, dx: 4, anchor: 'start' },
      ],
      cursor: t,
    });
  }

  // ---------- design levers ----------
  function renderLevers() {
    if (!A) { $('#levers').hidden = true; return; }
    $('#levers').hidden = false;
    chart($('#fleetcurve'), {
      x: [8, 40], y: [0.4, 1], xt: [8, 16, 24, 32, 40], xf: (x) => `${x} buses`, yt: [0.4, 0.6, 0.8, 1], yf: (v) => pct(v),
      series: [
        { pts: A.fleet.map((f) => [f.buses, f.usual.evac]), c: COL.usual, dots: true, label: 'Business as usual', labelAt: 3, dy: 22, dx: 6, anchor: 'start' },
        { pts: A.fleet.map((f) => [f.buses, f.voltark.evac]), c: COL.voltark, dots: true, label: 'VoltArk', labelAt: 2, dy: -10, dx: -8 },
      ],
      rings: [[24, A.fleet.find((f) => f.buses === 24).voltark.evac]],
    });
    $('#leverbars').innerHTML = bars(A.levers.map((l) => [l.label, l.cov, `${pct(l.cov)} · ${pct(l.gale)}`, l.base || l.label === 'Case study' ? COL.voltark : '#c9b54a']), 1)
      + `<p class="note">Essential load powered over the whole blackout · on the gale night, case-study storm. Every option evacuates ${pct(Math.min(...A.levers.map((l) => l.evac)), 1)} or more.</p>`;
    const rows = [...A.sens].sort((a, b) => (Math.abs(b.covHi - b.covLo) + 3 * Math.abs(b.evacHi - b.evacLo)) - (Math.abs(a.covHi - a.covLo) + 3 * Math.abs(a.evacHi - a.evacLo)));
    const rng = (lo, hi, base, a, b, f) => {
      const p = (v) => Math.max(0, Math.min(100, 100 * (v - a) / (b - a)));
      const l = Math.min(lo, hi), r = Math.max(lo, hi);
      return `<span class="trk"><i style="left:${p(l).toFixed(1)}%;width:${Math.max(0.8, p(r) - p(l)).toFixed(1)}%"></i><em style="left:${p(base).toFixed(1)}%"></em></span><small>${f(lo)} → ${f(hi)}</small>`;
    };
    $('#tornado').innerHTML = `<div class="trow thead"><span>Input (low → high)</span><span>Evacuated (scale 80–100%)</span><span>Essential load powered (0–100%)</span></div>`
      + rows.map((s) => `<div class="trow"><span>${esc(s.label)}<small>${esc(s.lo)} → ${esc(s.hi)}</small></span><span>${rng(s.evacLo, s.evacHi, A.base.evac, 0.8, 1, (v) => pct(v, 1))}</span><span>${rng(s.covLo, s.covHi, A.base.cov, 0, 1, (v) => pct(v))}</span></div>`).join('');
  }

  // ---------- electrical ----------
  function renderLoads() {
    const rows = [
      ['LED lighting: 2.5 W per person at night, 0.6 W by day', '7.5', '1.8', '3 × 10 A'],
      ['Phone charging: 1.5 W per person', '4.5', '4.5', '2 × 16 A'],
      ['Medical: vaccine fridge and 2 oxygen concentrators', '1.0', '1.0', '1 × 16 A'],
      ['<b>Essential load</b>', '<b>13.0</b>', '<b>7.3</b>', ''],
      ['Fans: 6 W per person (shed first)', '18.0', '18.0', 'contactor, 3 × 20 A'],
      ['<b>With fans</b>', '<b>31.0</b>', '<b>25.3</b>', ''],
    ];
    $('#loadtab').innerHTML = `<thead><tr><th>Shelter of 3,000 people</th><th class="n">Night kW</th><th class="n">Day kW</th><th>Circuit</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${r[0]}</td><td class="n">${r[1]}</td><td class="n">${r[2]}</td><td>${r[3]}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="4">One 40 kW unit carries the whole night load with fans. At 40 kW, 415 V and power factor 0.95 the current is 58.6 A, so 63 A devices. A 25 m run of 16 mm² copper drops 0.9% (limit 3%). A 250 kWh bus with a 10% floor holds about 225 kWh: about 17 hours of a full shelter's essential load at night, 31 hours by day.</td></tr></tfoot>`;
  }

  // ---------- cost ----------
  function renderCost() {
    const c = V.costModel(fullParams(), runs.voltark.W.sites.length, runs.voltark.W.sites.filter((x) => x.type === 'shelter').length);
    $('#costtab').innerHTML = `<thead><tr><th>Item</th><th class="n">Quantity</th><th class="n">Unit cost</th><th class="n">Cost</th></tr></thead><tbody>`
      + c.rows.map((r) => `<tr><td>${r.item}</td><td class="n">${fmt(r.qty)} ${r.unit}</td><td class="n">${inr(r.each)}</td><td class="n">${inr(r.qty * r.each)}</td></tr>`).join('')
      + `<tr class="tot"><td>Total for this city</td><td></td><td></td><td class="n">${inr(c.total)}</td></tr></tbody>`;
    const v = runs.voltark.kpi;
    const zonePop = runs.voltark.W.city.nodes.filter((n) => n.zone).reduce((a, n) => a + n.pop, 0);
    $('#costside').innerHTML = [
      [inr(c.stormOnly), `for everything storm-specific: about ₹${fmt(c.stormOnly / zonePop)} per resident of the evacuation zone, once`],
      [c.payback ? `${c.payback.toFixed(1)} years` : '—', 'for the depot solar to pay for itself by charging buses every day'],
      [fmt(v.dieselL) + ' L', `of diesel replaced in this storm (${fmt(v.essSrv)} kWh of essential load)`],
    ].map(([b, s]) => `<div><b>${b}</b>${s}</div>`).join('');
  }

  function renderLimits() {
    const c = cityObj();
    $('#limit-city').textContent = c
      ? `${c.name} is built from OpenStreetMap and public terrain tiles. Streets are merged into junctions about ${c.sources && c.sources.cluster ? c.sources.cluster : 150} m apart; population is spread by street length; shelters, depots and sites marked "assumed" fill gaps in the map; shelter places are set to 130% of the people who need a bus. Ground heights come from radar, which reads tree tops and roofs, so floods here are if anything too small (see the ground height correction). The storms are scenarios, not forecasts or replays.`
      : 'The case-study city, its 766,698 residents and the storms are synthetic, built to resemble a low-lying coastal city on the Bay of Bengal. Results show how the method behaves, not forecasts for a real place. Pick a real city at the top to run the same plan on real streets.';
    const map = $('#map'); map.setAttribute('aria-label', `Map of ${c ? c.name : 'the simulated city'} during the storm`);
  }

  function renderAll() {
    renderCityInfo(); renderLimits();
    renderMarks(); renderFigs(); renderCompare(); renderRobust(); renderEquity(); renderGantt(); renderTrip();
    renderSankey(); renderFrontier(); renderTimeline(); renderLevers(); renderLoads(); renderCost();
    $('#blurb').textContent = V.STRATEGIES[strat].blurb;
    drawMap();
  }

  // ---------- playback ----------
  $('#play').addEventListener('click', () => { if (tour) endTour(); setPlaying(!playing); });
  $('#scrub').addEventListener('input', (e) => { if (tour) endTour(); t = Number(e.target.value); dirty = true; });
  addEventListener('keydown', (e) => {
    if (!runs || e.target.closest('input,select,textarea,button')) return;
    if (e.key === ' ') { e.preventDefault(); setPlaying(!playing); }
    if (e.key === 'ArrowRight') { t = Math.min(H(), t + 0.25); dirty = true; }
    if (e.key === 'ArrowLeft') { t = Math.max(0, t - 0.25); dirty = true; }
  });
  function setPlaying(on) {
    playing = on; if (on && runs && t >= H() - 0.1) t = 0;
    $('#play').textContent = on ? 'Pause' : 'Play';
    $('#play').setAttribute('aria-label', on ? 'Pause' : 'Play');
  }
  let tlTick = 0;
  function loop(now) {
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0; last = now;
    if (runs) {
      if (tour) tourTick(now);
      else if (playing) { t = Math.min(H(), t + dt * Number($('#speed').value)); dirty = true; if (t >= H()) setPlaying(false); }
      if (dirty) {
        drawMap();
        if (now - tlTick > 250) {
          renderTimeline();
          const g = document.getElementById('gcur');
          if (g) { const w = $('#gantt').clientWidth || 900; const x = 62 + t / H() * (w - 72); g.setAttribute('x1', x); g.setAttribute('x2', x); }
          tlTick = now;
        }
        dirty = false;
      }
    }
    requestAnimationFrame(loop);
  }

  // ---------- guided tour ----------
  const zonePeople = () => runs.voltark.W.city.nodes.filter((n) => n.zone).reduce((a, n) => a + n.pop, 0);
  const TOUR = [
    { sel: '#top', t0: 0, t1: 0, s: 'voltark', x: () => `When a cyclone heads for a coastal city, two things go wrong at once. People without cars must be moved before the water rises. And after landfall the power goes out for days, at the very shelters where those people are waiting. VoltArk gives one electric bus fleet both jobs.` },
    { sel: '#stage', t0: 9, t1: 16.5, s: 'voltark', x: () => `${cityObj() ? `${cityObj().name}, built from OpenStreetMap, has` : 'This simulated city has'} ${fmt(runs.voltark.W.city.nodes.reduce((a, n) => a + n.pop, 0))} residents. ${fmt(runs.voltark.kpi.needTotal)} people in the evacuation zone need a bus. Every road gets a flood clock: the time the forecast says the water will pass thirty centimetres. Orange roads close within two hours; red roads are under water.` },
    { sel: '#stage', t0: 11, t1: 19, s: 'usual', x: () => { const u = runs.usual.kpi; return `Business as usual sends buses to the nearest crowd and avoids only water drivers can see. ${fmt(u.leftBehind)} people are left behind${u.busesStranded ? `, and ${plural(u.busesStranded, 'bus is', 'buses are')} cut off with ${plural(u.trapped, 'person', 'people')} aboard` : ''}${u.stormBusH > 0.05 ? `. Buses are still driving when the gale arrives` : ''}.`; } },
    { sel: '#stage', t0: 3, t1: 18, s: 'voltark', x: () => { const v = runs.voltark.kpi, vs = versus(v, runs.usual.kpi); return `VoltArk serves first the stops whose clock runs out first, checks every route against the forecast, and boards wheelchair users and older people first. ${pct(v.evacuated / v.needTotal, 1)} get out${vs.d > 0 && vs.big !== 'Same' ? `, ${fmt(vs.d)} more people` : vs.big === 'Same' ? ', as many as business as usual' : `, ${fmt(-vs.d)} fewer than business as usual`}, and no bus is caught by water${v.busesStranded ? ' except ' + plural(v.busesStranded, 'bus', 'buses') : ''}.`; } },
    { sel: '#stage', t0: 15.5, t1: 27, s: 'voltark', x: () => `Lives come first, so evacuation may use every kilowatt-hour it needs, and the buses reach the gale almost empty. So each shelter keeps one retired bus battery, charged from the grid before the storm, to carry it through the gale night, when no bus can move.` },
    { sel: '#stage', t0: 27, t1: 80, s: 'voltark', x: () => `When the wind drops, the buses become energy couriers. They recharge at the depots from rooftop solar and second-life banks, then park at whichever site is darkest. Essential loads come first. ${pct(runs.voltark.kpi.essCoverage)} of essential load stays powered through the blackout.` },
    { sel: '#robust', t0: 80, t1: 80, s: 'voltark', x: () => (A ? `We ran sixty different storms. VoltArk trapped a bus in ${A.summary.voltark.stormsWithTrapped ? plural(A.summary.voltark.stormsWithTrapped, 'storm', 'storms') : 'none of them'} and drove in the gale in ${A.summary.voltark.stormsWithGaleDriving ? plural(A.summary.voltark.stormsWithGaleDriving, 'storm', 'storms') : 'none'}. Business as usual trapped buses in ${A.summary.usual.stormsWithTrapped} of them.` : 'Every run is a full simulation, so any storm can be checked the same way.') },
    { sel: '#equity', t0: 80, t1: 80, s: 'voltark', x: () => { const u = runs.usual.kpi.areas.coast, v = runs.voltark.kpi.areas.coast; return u && v && u.need ? `Business as usual leaves ${pct(u.left / u.need)} of the coastal settlements behind. VoltArk leaves ${pct(v.left / v.need, 1)}.` : 'VoltArk empties first the stops whose streets flood first, and boards people who need help first.'; } },
    { sel: '#schedule', t0: 80, t1: 80, s: 'voltark', x: () => `Every decision becomes an instruction: a schedule for each bus, a trip sheet for each driver, and a text message telling each stop when its bus will come.` },
    { sel: '#electrical', t0: 80, t1: 80, s: 'voltark', x: () => `The hardware is simple: a forty kilowatt bidirectional unit, a weatherproof inlet and an interlocked changeover switch, so a bus can never back-feed the dead grid.` },
    { sel: '#cost', t0: 80, t1: 80, s: 'voltark', x: () => { const c = V.costModel(fullParams(), runs.voltark.W.sites.length); return `No new vehicles. The storm kit costs about ${fmt(c.stormOnly / zonePeople())} rupees per resident of the evacuation zone, once. One fleet, two jobs: evacuate first, then energize.`; } },
  ];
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
    setStrat(s.s);
    const el = document.querySelector(s.sel); if (el) el.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    const cap = $('#caption'); cap.textContent = text; cap.hidden = false;
    if ($('#voice').checked && 'speechSynthesis' in window) {
      try {
        speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text); u.lang = 'en-IN'; u.rate = 1;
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
    tour = null; $('#caption').hidden = true; $('#tourBtn').textContent = 'Play the 3-minute tour';
    try { speechSynthesis.cancel(); } catch (e) { /* ignore */ }
  }

  // #at-<minutes>-<strategy>[-<section>|-shot] opens a given moment (used for the report figures)
  function fromHash() {
    const m = /^#at-(\d+)-(usual|clock|voltark)(?:-([a-z0-9]+))?$/.exec(location.hash);
    if (!m || !runs) return;
    t = Math.min(H(), Number(m[1]) / 60); setStrat(m[2]); dirty = true;
    if (m[3] === 'shot') { document.body.classList.add('shot'); layout(); }
    else if (m[3]) { const el = document.getElementById(m[3]); if (el) el.scrollIntoView(); }
  }
  addEventListener('hashchange', fromHash);

  // ---------- 60-storm analysis for cities built live, in a worker ----------
  const analysing = new Map(); // city id -> { done, total, step }
  function analyseInBackground(id) {
    const data = (window.VOLTARK_CITIES || {})[id];
    if (!data || analysing.has(id) || analysisFor(id) || typeof Worker === 'undefined') return;
    let worker;
    try { worker = new Worker('analysis-worker.js?v=10'); } catch (e) { return; } // e.g. opened from file://
    analysing.set(id, { done: 0, total: 1, step: 'starting' });
    const finish = () => { analysing.delete(id); worker.terminate(); };
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'progress') { analysing.set(id, m); if (cityId === id) renderRobust(); return; }
      if (m.type === 'done') {
        (window.VOLTARK_ANALYSES = window.VOLTARK_ANALYSES || {})[id] = m.analysis; finish();
        if (cityId === id) { A = m.analysis; renderFigs(); renderRobust(); renderLevers(); }
        return;
      }
      finish(); if (cityId === id) renderRobust();
    };
    worker.onerror = () => { finish(); if (cityId === id) renderRobust(); };
    worker.postMessage({ id, data });
  }

  // ---------- build any coastal city, live, from open data ----------
  $('#buildBtn').addEventListener('click', () => {
    const b = $('#builder'); b.hidden = !b.hidden;
    $('#buildBtn').setAttribute('aria-expanded', String(!b.hidden));
    if (!b.hidden) $('#bq').focus();
  });
  const blog = (msg, cls) => { const li = document.createElement('li'); li.textContent = msg; if (cls) li.className = cls; $('#blog').appendChild(li); li.scrollIntoView({ block: 'nearest' }); };
  let building = false;
  $('#bform').addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = $('#bq').value.trim(); if (!q || building) return;
    $('#bresults').innerHTML = '<p class="note">Searching OpenStreetMap…</p>';
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q=${encodeURIComponent(q)}`, { headers: { 'Accept-Language': 'en' } });
      if (!r.ok) throw new Error(`the place search answered ${r.status}`);
      const list = (await r.json()).filter((x) => x.lat && x.lon);
      if (!list.length) { $('#bresults').innerHTML = '<p class="note">No place found. Try the town name with its country.</p>'; return; }
      $('#bresults').innerHTML = list.map((x, i) => `<button type="button" data-i="${i}">${esc(x.display_name.split(',').slice(0, 3).join(','))}<small>${esc(x.type || x.category || '')} · ${Number(x.lat).toFixed(3)}, ${Number(x.lon).toFixed(3)}</small></button>`).join('');
      $('#bresults').onclick = (ev) => { const b = ev.target.closest('button[data-i]'); if (b) buildPlace(list[Number(b.dataset.i)]); };
    } catch (err) { $('#bresults').innerHTML = `<p class="note">Search failed: ${esc(err.message)}</p>`; }
  });
  async function buildPlace(x) {
    if (building) return;
    building = true; $('#blog').innerHTML = ''; $('#bresults').innerHTML = '';
    const lat = Number(x.lat), lon = Number(x.lon);
    // a box around the place: its own extent, kept between 6 x 5 km and 12 x 10 km so the build stays quick
    const bb = (x.boundingbox || []).map(Number);
    const kmLat = 110.6, kmLon = 111.3 * Math.cos(lat * Math.PI / 180);
    const wKm = Math.max(6, Math.min(12, bb.length === 4 ? (bb[3] - bb[2]) * kmLon : 10)), hKm = Math.max(5, Math.min(10, bb.length === 4 ? (bb[1] - bb[0]) * kmLat : 8));
    const bbox = [lat - hKm / 2 / kmLat, lon - wKm / 2 / kmLon, lat + hKm / 2 / kmLat, lon + wKm / 2 / kmLon].map((v) => Math.round(v * 1e5) / 1e5);
    const short = x.display_name.split(',')[0].trim();
    const spec = { id: 'live-' + short.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30), name: x.display_name.split(',').slice(0, 2).join(',').trim(), short, bbox, sea: 'Sea', blurb: 'Built live from OpenStreetMap.' };
    blog(`Box: ${wKm.toFixed(1)} × ${hKm.toFixed(1)} km around ${spec.name}.`);
    try {
      const t0 = performance.now();
      const data = await AT.fetchAndBuild(spec, { progress: (m) => blog(m) });
      if (data.sources.sea === 'none in this box') blog('No coastline in this box: the storm surge is off here; river flooding and rain still apply.', 'err');
      (window.VOLTARK_CITIES = window.VOLTARK_CITIES || {})[spec.id] = data;
      V.registerCity(AT.unpack(data));
      blog(`Done in ${((performance.now() - t0) / 1000).toFixed(0)} s. Running the storm…`, 'ok');
      await setCity(spec.id);
      $('#stage').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' });
    } catch (err) {
      blog(`Could not build this city: ${err.message}`, 'err');
    } finally { building = false; }
  }

  let rsz = 0;
  const ro = new ResizeObserver(() => {
    clearTimeout(rsz);
    rsz = setTimeout(() => { layout(); if (runs) { renderFrontier(); renderTimeline(); renderGantt(); renderSankey(); renderRobust(); renderLevers(); } }, 80);
  });
  ro.observe(document.body);
  $('#blurb').textContent = V.STRATEGIES[strat].blurb;
  renderCityBar();
  setCity(cityId, fromHash);
  requestAnimationFrame(loop);
}
