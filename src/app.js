{
'use strict';
const F = window.Finder, $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('loopfinder.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { v == null ? localStorage.removeItem('loopfinder.' + k) : localStorage.setItem('loopfinder.' + k, JSON.stringify(v)); return true; } catch { return false; } }
};

/* ---------- options ---------- */
const RADII = [0, 1, 2, 5, 10, 15, 20, 30, 50];
const wave = d => `<svg viewBox="0 0 44 16" aria-hidden="true"><path d="${d}"/></svg>`;
const SEG = {
  terrain: [['any', 'Any', wave('M2 12H12L18 6L26 11L32 4L42 10')], ['flat', 'Flat', wave('M2 11H42')], ['rolling', 'Rolling', wave('M2 11Q7 3 12 9T22 9T32 9T42 7')], ['hilly', 'Hilly', wave('M2 14L14 3L22 11L32 2L42 14')]],
  surface: [['any', 'Any', ''], ['road', 'Road', ''], ['trail', 'Gravel & trail', '']],
  depth: [['20', 'Quick', '<small>20 tries</small>'], ['38', 'Normal', '<small>38 tries</small>'], ['76', 'Thorough', '<small>76 tries, 1 min+</small>']]
};
const LABEL = { any: 'any terrain', flat: 'flat', rolling: 'rolling', hilly: 'hilly' }, SURF = { any: 'any surface', road: 'road', trail: 'gravel & trail' };
for (const [name, opts] of Object.entries(SEG)) $(name).innerHTML = opts.map(([v, t, extra]) => `<label><input type="radio" name="${name}" id="${name}-${v}" value="${v}">${name === 'terrain' ? extra : ''}<span>${t}</span>${name === 'depth' ? extra : ''}</label>`).join('');
const pick = name => document.querySelector(`input[name=${name}]:checked`)?.value;
const setPick = (name, v) => { const e = $(`${name}-${v}`) || $(`${name}-${SEG[name][0][0]}`); e.checked = true; };
$('presets').innerHTML = Array.from({ length: 40 }, (_, i) => i + 3).map(k => `<button type="button" data-km="${k}" aria-label="${k} km">${k}</button>`).join('');

let home = null, homeName = '', routes = [], shown = null, busy = null, example = false;

const readForm = () => ({ km: +$('km').value, terrain: pick('terrain'), surface: pick('surface'), radiusKm: RADII[$('radius').value], budget: +pick('depth'), avoidSteps: $('steps').checked });
function fillForm(w) {
  $('km').value = w.km; setPick('terrain', w.terrain); setPick('surface', w.surface); setPick('depth', w.budget);
  $('radius').value = Math.max(0, RADII.indexOf(w.radiusKm)); $('steps').checked = w.avoidSteps; outputs();
}
const radiusText = r => r ? `${r} km of home` : 'my door';
function outputs(smooth) {
  $('kmOut').textContent = `${$('km').value} km`;
  const row = $('presets');
  for (const b of row.children) {
    const on = b.dataset.km === $('km').value; b.setAttribute('aria-pressed', on);
    if (on) row.scrollTo({ left: b.offsetLeft - (row.clientWidth - b.offsetWidth) / 2, behavior: smooth === true && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant' });
  }
  const r = RADII[$('radius').value]; $('radiusOut').textContent = r ? `${r} km` : 'My door'; $('radius').setAttribute('aria-valuetext', radiusText(r)); drawHome();
}

/* ---------- map ---------- */
const map = L.map('map', { zoomControl: false }).setView([45.5, 10], 6);
L.control.zoom({ position: 'topright' }).addTo(map); L.control.scale({ imperial: false, position: 'topleft' }).addTo(map); map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
const osm = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors', ors = ' | Routes: openrouteservice.org by HeiGIT';
const layers = {
  'Streets': L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: osm + ors }),
  'Trails & contours': L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { maxZoom: 17, attribution: osm + ', style &copy; OpenTopoMap (CC-BY-SA)' + ors })
};
// File previews inside apps block maps, routes and location. Say so, rather than showing an empty map.
const PREVIEW = 'This preview blocks maps and route searches. Open Loop Finder in a normal browser such as Safari or Chrome.';
let blocked = false, tilesOk = 0, tilesBad = 0;
const warn = t => { $('blocked').textContent = t; $('blocked').hidden = !t; };
document.addEventListener('securitypolicyviolation', e => { if (!tilesOk && /^(img|connect|default)-src/.test(e.effectiveDirective)) { blocked = true; warn(PREVIEW); } });
for (const l of Object.values(layers)) l.on('tileload', () => { tilesOk++; if (!blocked) warn(''); }).on('tileerror', () => { if (++tilesBad >= 4 && !tilesOk && !blocked) warn('The map could not load. Check your connection. If this is a file preview inside an app, open Loop Finder in Safari or Chrome instead.'); });
layers.Streets.addTo(map); L.control.layers(layers).addTo(map);
const lines = L.layerGroup().addTo(map), over = L.layerGroup().addTo(map), dot = L.circleMarker([0, 0], { radius: 7, color: '#fff', weight: 3, fillColor: '#241613', fillOpacity: 1, interactive: false });
let homePin = null, ring = null;
function drawHome() {
  homePin?.remove(); ring?.remove(); homePin = ring = null; if (!home) return;
  const r = RADII[$('radius').value];
  if (r) ring = L.circle(home, { radius: r * 1000, color: '#b63d28', weight: 2, dashArray: '6 6', fill: false, interactive: false }).addTo(map);
  homePin = L.marker(home, { draggable: true, title: 'Home (drag to move)', icon: L.divIcon({ className: '', iconSize: [34, 34], iconAnchor: [17, 17], html: '<svg width="34" height="34" viewBox="0 0 34 34"><circle cx="17" cy="17" r="15" fill="#241613" stroke="#fff" stroke-width="3"/><path d="M9.5 17.5 17 10.5l7.5 7M12 16v8h10v-8" fill="none" stroke="#fff" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/></svg>' }) }).addTo(map);
  homePin.on('dragend', () => { const p = homePin.getLatLng(); setHome([p.lat, p.lng], 'Point on the map'); });
}
function setHome(at, name, look) {
  home = at; homeName = name; store.set('home', { at, name }); $('place').value = name; $('hits').hidden = true; drawHome();
  if (example) { example = false; routes = []; shown = null; draw(); $('out').hidden = true; }
  if (look) { const r = RADII[$('radius').value] || 1.5; map.fitBounds(L.latLng(at).toBounds(r * 2000), { padding: [20, 20] }); }
}
map.on('click', e => { if (!busy && !$('form').hidden) setHome([e.latlng.lat, e.latlng.lng], 'Point on the map'); });

/* ---------- services ---------- */
async function getJSON(url, opts = {}, ms = 25000) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms), end = () => c.abort(); opts.signal?.addEventListener('abort', end);
  try { const r = await fetch(url, { ...opts, signal: c.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
  finally { clearTimeout(t); opts.signal?.removeEventListener('abort', end); }
}
async function findPlace(q) {
  try {
    const j = await getJSON('https://photon.komoot.io/api/?limit=5&q=' + encodeURIComponent(q), {}, 8000);
    return j.features.map(f => { const p = f.properties; return { at: [f.geometry.coordinates[1], f.geometry.coordinates[0]], name: [...new Set([p.name || [p.street, p.housenumber].filter(Boolean).join(' '), p.city, p.state, p.country].filter(Boolean))].join(', ') }; });
  } catch {
    const j = await getJSON('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=' + encodeURIComponent(q), {}, 8000);
    return j.map(p => ({ at: [+p.lat, +p.lon], name: p.display_name }));
  }
}
const KINDS = { park: 'park', nature_reserve: 'reserve', track: 'track' };
let placeCache = {};
async function findStarts({ home: [lat, lon], radiusKm }) {
  const key = [lat.toFixed(4), lon.toFixed(4), radiusKm].join(); if (placeCache[key]) return placeCache[key];
  const a = `(around:${radiusKm * 1000},${lat.toFixed(5)},${lon.toFixed(5)})`;
  const q = `[out:json][timeout:20];(nwr[leisure~"^(park|nature_reserve|track)$"][name]${a};node[place~"^(town|village|suburb|hamlet)$"][name]${a};nwr[highway=trailhead]${a};nwr[tourism=picnic_site]${a};);out center qt 3000;`;
  for (const url of ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter']) {
    try {
      const j = await getJSON(url, { method: 'POST', body: new URLSearchParams({ data: q }) });
      return placeCache[key] = j.elements.map(e => ({ lat: e.lat ?? e.center?.lat, lon: e.lon ?? e.center?.lon, name: e.tags.name || (e.tags.highway ? 'Trailhead' : 'Picnic area'), kind: KINDS[e.tags.leisure] || (e.tags.place ? 'village' : e.tags.tourism ? 'picnic' : 'trailhead') })).filter(p => p.lat != null);
    } catch { /* next server; with none, evenly spread points are used */ }
  }
  return [];
}
// Heights for the whole search area from public terrain tiles, used to choose starts before spending any route requests.
async function heights({ home: [lat, lon], radiusKm, km }) {
  try {
    const reach = (radiusKm + km / 4) * 1000, z = reach > 30000 ? 10 : reach > 9000 ? 11 : 12, n = 2 ** z;
    const X = o => (o + 180) / 360 * n, Y = a => (1 - Math.asinh(Math.tan(a * Math.PI / 180)) / Math.PI) / 2 * n;
    const [no] = F.move(lat, lon, 0, reach), [so] = F.move(lat, lon, 180, reach), ea = F.move(lat, lon, 90, reach)[1], we = F.move(lat, lon, 270, reach)[1];
    const x0 = Math.floor(X(we)), x1 = Math.floor(X(ea)), y0 = Math.floor(Y(no)), y1 = Math.floor(Y(so)), tiles = {}, jobs = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) jobs.push((async () => {
      const c = new AbortController(), t = setTimeout(() => c.abort(), 12000);
      try {
        const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`, { signal: c.signal }); if (!r.ok) return;
        const bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
        const g = Object.assign(document.createElement('canvas'), { width: 256, height: 256 }).getContext('2d', { willReadFrequently: true });
        g.drawImage(bmp, 0, 0); tiles[x + '/' + y] = g.getImageData(0, 0, 256, 256).data;
      } finally { clearTimeout(t); }
    })().catch(() => {}));
    await Promise.all(jobs);
    if (!Object.keys(tiles).length) return null;
    return (a, o) => { const x = X(o), y = Y(a), t = tiles[Math.floor(x) + '/' + Math.floor(y)]; if (!t) return null; const i = (Math.floor(y % 1 * 256) * 256 + Math.floor(x % 1 * 256)) * 4; return t[i] * 256 + t[i + 1] + t[i + 2] / 256 - 32768; };
  } catch { return null; }
}
const SERVER = 'https://api.heigit.org/openrouteservice';  // api.openrouteservice.org was switched off in November 2026
const slot = F.limiter(38);
function routeWith(signal, onWait) {
  return async (profile, body) => {
    const own = store.get('server', '');
    for (let tries = 0; ; tries++) {
      if (!own) await slot(s => { if (signal.aborted) throw new F.Stop('stopped', ''); onWait(s); });
      if (signal.aborted) throw new F.Stop('stopped', '');
      let r, j = null;
      try {
        r = await fetch(`${own || SERVER}/v2/directions/${profile}/geojson`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', ...(store.get('key') && { Authorization: store.get('key') }) }, body: JSON.stringify(body) });
        j = await r.json().catch(() => null);
      } catch (e) {
        if (signal.aborted) throw new F.Stop('stopped', '');
        if (tries < 2) { await new Promise(k => setTimeout(k, 800)); continue; }
        throw new F.Stop('network', 'The route service could not be reached. Check your connection and try again.');
      }
      if (r.ok && j?.features?.length) return j.features[0];
      if (r.status === 429 && tries < 4) { onWait(15); await new Promise(k => setTimeout(k, 15000)); continue; }
      if (r.status === 401 || r.status === 403 || r.status === 429) {
        const spent = r.status === 429 || r.headers.get('x-ratelimit-remaining') === '0' || /quota|limit/i.test(typeof j?.error === 'string' ? j.error : '');
        throw spent ? new F.Stop('quota', 'Today\'s free allowance is used up. Try again tomorrow.')
          : new F.Stop('key', 'The route service did not accept the key. Check it in Settings. If it worked earlier today, the free allowance may be used up.');
      }
      if (j?.error?.code === 2010) throw new F.Stop('unroutable', '');
      if (j?.error?.code) throw new F.Stop('noloop', j.error.message || '');
      if (tries < 2) { await new Promise(k => setTimeout(k, 800)); continue; }
      throw new F.Stop('network', `The route service answered with an error (${r.status}). Try again in a few minutes.`);
    }
  };
}

/* ---------- results ---------- */
const place = r => { if (r.start.id === 'home') return 'From home'; const n = r.start.name.replace(/^[\d.]+ km (?=.* of home$)/, ''); return n[0].toUpperCase() + n.slice(1); };
// Every loop can begin at its closest point to home or at the start the search used. Map, chart, GPX and directions all follow this choice.
let startAt = store.get('startAt', 'near'); const begun = new WeakMap();
function from(r, which = startAt) {
  if (!begun.has(r)) {
    const far = c => F.dist(want.home[0], want.home[1], c[0][1], c[0][0]), near = F.startNear(r.coords, ...want.home);
    begun.set(r, { near: { coords: near, away: far(near) }, set: { coords: r.coords, away: far(r.coords) } });
  }
  return begun.get(r)[which];
}
const kmText = m => m < 950 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`;
const away = r => { const m = from(r).away; return m < 100 ? 'Starts at your home' : `Starts ${kmText(m)} from home`; };
const mixText = r => { const a = Math.round(r.paved * 100), b = r.paved + r.unpaved > 0.99 ? 100 - a : Math.round(r.unpaved * 100); return `${a}% paved, ${b}% gravel or trail`; };
const pct = x => Math.round(x * 100) + '%';
const SORT = { best: (a, b) => b.score.total - a.score.total, near: (a, b) => from(a).away - from(b).away || b.score.total - a.score.total, climb: (a, b) => a.gain - b.gain, km: (a, b) => Math.abs(a.km - want.km) - Math.abs(b.km - want.km) };
let want = null;

function draw(fit) {
  lines.clearLayers(); over.clearLayers(); dot.remove();
  const box = [];
  const order = routes.map((r, i) => [r, i]).sort((a, b) => (a[0].id === shown) - (b[0].id === shown));  // the chosen loop is drawn last, on top
  order.forEach(([r, i]) => {
    const pts = from(r).coords.map(c => [c[1], c[0]]), on = r.id === shown; box.push(...pts);
    const far = pts.reduce((m, p) => { const d = F.dist(...pts[0], ...p); return d > m[0] ? [d, p] : m; }, [0, pts[0]])[1], g = on ? over : lines;
    if (on) { L.polyline(pts, { color: '#fff', weight: 9, opacity: 1, interactive: false }).addTo(g); }
    L.polyline(pts, on ? { color: '#b63d28', weight: 5, opacity: 1 } : { color: '#241613', weight: 3, opacity: shown ? 0.35 : 0.6 }).on('click', () => select(r.id, true)).addTo(g);
    if (on) L.circleMarker(pts[0], { radius: 7, color: '#b63d28', weight: 4, fillColor: '#fff', fillOpacity: 1 }).bindTooltip('Start and finish').addTo(g);
    L.marker(far, { zIndexOffset: on ? 1000 : 0, title: `Loop ${i + 1}`, icon: L.divIcon({ className: 'pin' + (on ? ' on' : ''), iconSize: [26, 24], html: String(i + 1) }) }).on('click', () => select(r.id, true)).addTo(g);
  });
  const sel = routes.find(r => r.id === shown);
  if (fit && box.length) map.fitBounds(sel ? sel.coords.map(c => [c[1], c[0]]) : box, { padding: [36, 36] });
}
function chart(r) {
  const { pts, length } = F.profile(from(r).coords), zs = pts.map(p => p.z), lo = Math.min(...zs), hi = Math.max(...zs), span = Math.max(40, hi - lo);
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'); let W = 0;
  svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', `Height along the loop, from ${Math.round(lo)} to ${Math.round(hi)} metres`);
  const H = 110, x = d => 34 + d / length * (W - 38), y = z => 86 - (z - lo) / span * 74;
  const paint = () => {
    W = svg.clientWidth; if (!W) return;
    const line = pts.map(p => `${x(p.d).toFixed(1)} ${y(p.z).toFixed(1)}`).join('L'), kms = Math.max(1, Math.ceil(length / 1000 / 5));
    let t = ''; for (let k = 0; k * 1000 <= length; k += kms) t += `<text x="${x(k * 1000)}" y="106" text-anchor="${k ? 'middle' : 'start'}">${k}${k ? '' : ' km'}</text>`;
    svg.innerHTML = `<path d="M${x(0)} 88L${line}L${x(pts[pts.length - 1].d)} 88Z" fill="var(--hot)" opacity=".22"/><path d="M${line}" fill="none" stroke="var(--hot)" stroke-width="2.5" stroke-linejoin="round"/><text x="0" y="${y(lo + span) + 9}">${Math.round(lo + span)}</text><text x="0" y="88">${Math.round(lo)}</text>${t}<line y1="8" y2="88" stroke="currentColor" stroke-width="1.5" visibility="hidden"/>`;
  };
  new ResizeObserver(paint).observe(svg);
  const at = e => { const d = (e.clientX - svg.getBoundingClientRect().left - 34) / (W - 38) * length, p = pts[Math.min(pts.length - 1, Math.max(0, Math.round(d / 40)))]; dot.setLatLng([p.lat, p.lon]).addTo(map); const l = svg.querySelector('line'); l.setAttribute('x1', x(p.d)); l.setAttribute('x2', x(p.d)); l.setAttribute('visibility', 'visible'); };
  svg.addEventListener('pointermove', at); svg.addEventListener('pointerdown', at);
  svg.addEventListener('pointerleave', () => { dot.remove(); svg.querySelector('line')?.setAttribute('visibility', 'hidden'); });
  return svg;
}
function gpxFile(r) {
  const name = `${r.km.toFixed(1)} km loop, ${place(r).replace(/^From home$/, 'from home')}`;
  return new File([F.gpx({ ...r, coords: from(r).coords }, name)], name.replace(/[^\p{L}\p{N}.]+/gu, '-') + '.gpx', { type: 'application/gpx+xml' });
}
// Garmin only lets approved companies push courses to an account, so the file goes through the phone's share sheet.
const canShare = (() => { try { return !!navigator.canShare?.({ files: [new File(['<gpx/>'], 'a.gpx', { type: 'application/gpx+xml' })] }); } catch { return false; } })();
const GARMIN = canShare
  ? ['Tap Send to Garmin, then Save to Files.', 'In the Files app, press and hold the file, tap Share and choose Connect.', 'Pick Running as the course type and save.', 'In Garmin Connect, open the course, tap Send to Device and choose your watch.', 'If Connect is not offered, sign in at connect.garmin.com with Request Desktop Site on, and import the file under Training, Courses, Import.']
  : ['Save the file with Send to Garmin.', 'On connect.garmin.com, open Training & Planning, then Courses, then Import, and choose the file.', 'Save it, then use Send to Device and choose your watch.', 'On the watch, open a run and look for Courses or Navigation.'];
async function toGarmin(r, help) {
  help.open = true;
  if (!canShare) return save(r);
  try { await navigator.share({ files: [gpxFile(r)] }); } catch (e) { if (e.name !== 'AbortError') save(r); }
}
function save(r) {
  const file = gpxFile(r), url = URL.createObjectURL(file);
  const a = el('a', { href: url, download: file.name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
}
function card(r, i) {
  const open = r.id === shown, small = away(r), b = el('button', { type: 'button', className: 'card' }); b.setAttribute('aria-expanded', open); b.dataset.id = r.id;
  const name = el('span', { className: 'where' }, place(r)); if (small) name.append(el('small', {}, small));
  const nums = el('span', { className: 'nums' }, ...[[r.km.toFixed(1), ' km'], [Math.round(r.gain), ' m climb'], [Math.round(r.score.total) + '%', ' match']].map(([n, t]) => el('span', {}, el('b', {}, String(n)), t)));
  const mix = el('span', { className: 'mix' }, el('i'), el('i')); mix.children[0].style.width = pct(r.paved); mix.children[1].style.width = pct(r.unpaved);
  b.append(el('span', { className: 'bib' }, String(i + 1)), name, nums, mix, el('span', { className: 'mixT' }, mixText(r)));
  b.addEventListener('click', () => select(open ? null : r.id));
  const li = el('li', {}, b); if (!open) return li;
  const dl = el('dl', { className: 'facts' }), fact = (k, v) => dl.append(el('dt', {}, k), el('dd', {}, v));
  fact('Climb per km', `${Math.round(r.perKm)} m`); fact('Biggest single climb', `${Math.round(r.biggest)} m`);
  if (r.busy > 0.02) fact('On larger roads', pct(r.busy)); if (r.repeat > 0.03) fact('Run twice', pct(r.repeat)); if (r.steps > 5) fact('Steps', `${Math.round(r.steps)} m`);
  if (r.guessed > 0.1) fact('Surface guessed from path type', pct(r.guessed));
  const [lon, lat] = from(r).coords[0], button = (t, f) => { const x = el('button', { type: 'button' }, t); x.addEventListener('click', f); return x; };
  const pickStart = el('fieldset', { className: 'startAt' }, el('legend', {}, 'Start at'), el('div', { className: 'seg' }, ...[['near', 'Closest to home'], ['set', 'Suggested start']].map(([v, t]) => {
    const i = el('input', { type: 'radio', name: 'startAt', id: 'startAt-' + v, value: v, checked: startAt === v });
    i.addEventListener('change', () => { startAt = v; store.set('startAt', v); setRoutes(routes); draw(true); $('startAt-' + v)?.focus({ preventScroll: true }); });
    return el('label', {}, i, el('span', {}, t), el('small', {}, kmText(from(r, v).away)));
  })));
  pickStart.hidden = from(r, 'set').away - from(r, 'near').away < 150;
  const help = el('details', { className: 'help' }, el('summary', {}, 'Getting it onto your Garmin watch'), el('ol', {}, ...GARMIN.map(t => el('li', {}, t))));
  li.append(el('div', { className: 'more' }, chart(r), pickStart, dl, el('div', { className: 'acts' }, button('Send to Garmin', () => toGarmin(r, help)), button('Save GPX', () => save(r)), el('a', { href: `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`, target: '_blank', rel: 'noopener' }, 'Directions to start')), help));
  return li;
}
function list() {
  const focus = document.activeElement?.dataset?.id;
  $('list').replaceChildren(...routes.map(card));
  if (focus) document.querySelector(`.card[data-id="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
  $('sortRow').hidden = $('fine').hidden = !routes.length; $('count').textContent = `${routes.length} ${routes.length === 1 ? 'loop' : 'loops'}`;
}
function select(id, scroll) {
  shown = id; list(); draw(!!id);
  if (scroll) document.querySelector(`.card[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' });
}
const setRoutes = (rs, fit) => { routes = [...rs].sort(SORT[$('sort').value]); if (!routes.some(r => r.id === shown)) shown = null; list(); draw(fit); };
const note = t => { $('note').hidden = !t; $('note').textContent = t || ''; };
function advice() {
  if (!routes.length) return 'No loop came close. Widen the start area, allow any surface or terrain, or run a thorough search.';
  const s = [...routes].sort(SORT.best)[0].score; if (s.total >= 60) return '';
  const weak = Object.entries({ terrain: s.terrain, surface: s.surface, length: s.length }).sort((a, b) => a[1] - b[1])[0][0];
  return { terrain: `Nothing found here is truly ${LABEL[want.terrain]}. These come closest; a wider start area may do better.`, surface: want.surface === 'trail' ? 'Gravel and trail are scarce here. These have the most; a wider start area may do better.' : 'Few fully paved loops turned up. These have the most road.', length: 'No loop matched the distance closely. A thorough search tries more.' }[weak];
}
const describe = w => `${w.km} km, ${LABEL[w.terrain]}, ${SURF[w.surface]}, starting ${w.radiusKm ? 'within ' : 'at '}${radiusText(w.radiusKm)}`;
const mode = results => { $('form').hidden = results; $('out').hidden = !results; if (!results) outputs(); };

async function go() {
  if (blocked) { $('hits').hidden = false; $('hits').replaceChildren(el('p', {}, PREVIEW)); $('place').scrollIntoView({ block: 'center' }); return; }
  if (!home) { $('place').focus(); $('hits').hidden = false; $('hits').innerHTML = '<p>Set your home first: search for it, use your location or tap the map.</p>'; return; }
  if (!store.get('key') && !store.get('server')) { openSettings(true); return; }
  want = { ...readForm(), home }; store.set('form', readForm()); example = false;
  const c = busy = new AbortController(); routes = []; shown = null; draw(); list(); note(''); mode(true); $('side').scrollTop = 0;
  $('asked').textContent = describe(want); $('progress').hidden = false; $('edit').hidden = true;
  const bar = document.querySelector('.bar i'); bar.style.width = '3%'; let first = true;
  const SAY = { places: 'Choosing places to start', explore: 'Drawing loops', tune: 'Adjusting the best ones to your distance' };
  try {
    const o = await F.search(want, { places: findStarts, elev: heights, route: routeWith(c.signal, s => { $('stage').textContent = `Waiting ${s} s for the free allowance`; }) }, u => {
      $('stage').textContent = SAY[u.stage] + (u.tried ? ` (${u.done} of ${u.total})` : ''); bar.style.width = Math.max(3, u.done / u.total * 100) + '%';
      if (u.routes?.length) { setRoutes(u.routes, first); first = false; }
    });
    setRoutes(o.routes, !shown);
    note(o.failure && o.failure.kind !== 'stopped' ? 'The search stopped early. ' + o.failure.message : advice());
    keep();
  } catch (e) { note(e.kind === 'stopped' ? 'Search stopped.' : e.kind ? e.message : 'Something went wrong: ' + e.message); }
  finally { busy = null; $('progress').hidden = true; $('edit').hidden = false; }
}
const slim = r => ({ start: r.start, seed: r.seed, id: r.id, f: { geometry: { coordinates: r.coords } }, v: Object.fromEntries(['km', 'gain', 'perKm', 'biggest', 'paved', 'unpaved', 'guessed', 'busy', 'steps', 'repeat', 'score'].map(k => [k, r[k]])) });
const fat = s => ({ ...s.v, start: s.start, seed: s.seed, id: s.id, coords: s.f.geometry.coordinates, cells: [] });
const keep = () => { if (routes.length) store.set('last', { want, homeName, routes: routes.map(slim) }); };
function restore(last, isExample) {
  want = last.want; example = isExample; $('asked').textContent = describe(want); mode(true); setRoutes(last.routes.map(fat), true);
  note(isExample ? `This is an example, from ${last.homeName}. Choose Change to search from your own home.` : advice());
}

/* ---------- settings ---------- */
let after = false;
function openSettings(thenGo) { after = !!thenGo; $('key').value = store.get('key', '') || ''; $('server').value = store.get('server', '') || ''; $('dlg').showModal(); }
$('settings').addEventListener('click', () => openSettings());
$('dlg').addEventListener('close', () => {
  if ($('dlg').returnValue === 'save') { store.set('key', $('key').value.trim() || null); store.set('server', $('server').value.trim().replace(/\/+$/, '') || null); if (after && (store.get('key') || store.get('server'))) go(); }
  $('dlg').returnValue = ''; after = false;
});
$('keyForm').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); $('saveKey').click(); } });

/* ---------- wiring ---------- */
async function lookup() {
  const q = $('place').value.trim(), h = $('hits'); if (!q) return; h.hidden = false; h.innerHTML = '<p>Searching</p>';
  try {
    const hits = await findPlace(q); if (!hits.length) { h.innerHTML = '<p>Nothing found. Try a town name, or tap the map.</p>'; return; }
    h.replaceChildren(...hits.map(p => { const b = el('button', { type: 'button' }, p.name); b.addEventListener('click', () => setHome(p.at, p.name, true)); return el('li', {}, b); }));
  } catch { h.replaceChildren(el('p', {}, blocked ? PREVIEW : 'Place search is not answering. Tap the map to set your home instead.')); }
}
$('lookup').addEventListener('click', lookup);
$('place').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); lookup(); } });
$('locate').addEventListener('click', () => {
  const b = $('locate'), was = 'Use my location', fail = () => { b.textContent = was; $('hits').hidden = false; $('hits').replaceChildren(el('p', {}, blocked ? PREVIEW : 'Your location is not available here. Search for it or tap the map.')); };
  if (!navigator.geolocation) return fail(); b.textContent = 'Finding you';
  navigator.geolocation.getCurrentPosition(p => { b.textContent = was; setHome([p.coords.latitude, p.coords.longitude], 'My location', true); }, fail, { timeout: 15000, maximumAge: 300000 });
});
for (const id of ['km', 'radius']) $(id).addEventListener('input', () => outputs());
$('presets').addEventListener('click', e => { const k = e.target.dataset.km; if (k) { $('km').value = k; outputs(true); store.set('form', readForm()); } });
$('form').addEventListener('submit', e => { e.preventDefault(); go(); });
$('form').addEventListener('change', () => store.set('form', readForm()));
$('edit').addEventListener('click', () => { mode(false); if (example) { example = false; routes = []; shown = null; draw(); $('place').focus(); } });
$('stop').addEventListener('click', () => busy?.abort());
$('sort').addEventListener('change', () => setRoutes(routes));

fillForm({ km: 10, terrain: 'any', surface: 'any', radiusKm: 10, budget: 38, avoidSteps: true, ...store.get('form', {}) });
const saved = store.get('home'); if (saved) { home = saved.at; homeName = saved.name; $('place').value = homeName; drawHome(); map.setView(home, 12); }
const last = store.get('last');
if (last) restore(last, false); else if (!saved && window.EXAMPLE) restore(window.EXAMPLE, true);
}
