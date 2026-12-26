/* Search logic: no page code here, so it also runs in Node for the tests. */
(function (root) {
'use strict';
const R = 6371000, rad = Math.PI / 180;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/* ---------- geometry ---------- */
function dist(aLat, aLon, bLat, bLon) {
  const p = Math.sin((bLat - aLat) * rad / 2), q = Math.sin((bLon - aLon) * rad / 2);
  return 2 * R * Math.asin(Math.sqrt(p * p + Math.cos(aLat * rad) * Math.cos(bLat * rad) * q * q));
}
function move(lat, lon, bearing, m) {
  const b = bearing * rad;
  return [lat + m * Math.cos(b) / R / rad, lon + m * Math.sin(b) / (R * Math.cos(lat * rad)) / rad];
}
function compass(aLat, aLon, bLat, bLon) {
  const y = bLat - aLat, x = (bLon - aLon) * Math.cos(aLat * rad);
  return ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][
    Math.round(((Math.atan2(x, y) / rad + 360) % 360) / 45) % 8];
}

/* ---------- elevation ---------- */
// Even spacing plus light smoothing, so noise in the height data is not counted as climbing.
function profile(coords, step = 40) {
  const out = []; let d = 0, next = 0;
  for (let i = 0; i < coords.length; i++) {
    const [lon, lat, z = 0] = coords[i];
    if (i) {
      const [plon, plat, pz = 0] = coords[i - 1], seg = dist(plat, plon, lat, lon);
      while (seg > 0 && next <= d + seg) {
        const t = (next - d) / seg;
        out.push({ d: next, z: pz + (z - pz) * t, lat: plat + (lat - plat) * t, lon: plon + (lon - plon) * t });
        next += step;
      }
      d += seg;
    }
  }
  const z = out.map(p => p.z);
  out.forEach((p, i) => {
    let s = 0, n = 0;
    for (let k = Math.max(0, i - 2); k <= Math.min(z.length - 1, i + 2); k++) { s += z[k]; n++; }
    p.z = s / n;
  });
  return { pts: out, length: d };
}
// Total climb, ignoring wiggles smaller than `min` metres, and the largest single climb.
function climbs(pts, min) {
  if (!pts.length) return { gain: 0, biggest: 0 };
  let lo = pts[0].z, hi = lo, up = true, gain = 0, biggest = 0;
  for (const { z } of pts) {
    if (up) {
      if (z > hi) hi = z;
      else if (hi - z >= min) { gain += hi - lo; biggest = Math.max(biggest, hi - lo); lo = z; up = false; }
    } else if (z < lo) lo = z;
    else if (z - lo >= min) { hi = z; up = true; }
  }
  if (up) { gain += hi - lo; biggest = Math.max(biggest, hi - lo); }
  return { gain, biggest };
}

/* ---------- reading one route ---------- */
const UNPAVED = new Set([2, 8, 10, 11, 12, 15, 17, 18]), PAVED = new Set([1, 3, 4, 6, 7, 14]);
const WAY_UNPAVED = new Set([4, 5]), WAY_PAVED = new Set([1, 2, 3, 6, 7, 8]);

function analyse(feature) {
  const c = feature.geometry.coordinates, ex = (feature.properties && feature.properties.extras) || {};
  const spread = key => {
    const a = new Array(c.length - 1).fill(0);
    for (const [from, to, v] of (ex[key] && ex[key].values) || []) for (let i = from; i < to; i++) a[i] = Math.round(v);
    return a;
  };
  const surface = spread('surface'), way = spread('waytype');
  let total = 0, paved = 0, unpaved = 0, guessed = 0, busy = 0, steps = 0;
  for (let i = 0; i < c.length - 1; i++) {
    const m = dist(c[i][1], c[i][0], c[i + 1][1], c[i + 1][0]), s = surface[i], w = way[i];
    total += m;
    if (UNPAVED.has(s)) unpaved += m;
    else if (PAVED.has(s)) paved += m;
    else if (WAY_UNPAVED.has(w)) { unpaved += m; guessed += m; }
    else if (WAY_PAVED.has(w)) { paved += m; guessed += m; }
    if (w === 1) busy += m; else if (w === 2) busy += m * 0.35;
    if (w === 8) steps += m;
  }
  total = total || 1;
  const p = profile(c), seen = new Map(); let repeat = 0;
  for (const q of p.pts) {
    const k = Math.round(q.lat * 1800) + ',' + Math.round(q.lon * 1800 * Math.cos(q.lat * rad));
    if (seen.has(k) && q.d - seen.get(k) > 300 && q.d < p.length - 150) repeat++;
    if (!seen.has(k)) seen.set(k, q.d);
  }
  const dKm = ((feature.properties.summary && feature.properties.summary.distance) || total) / 1000;
  const fine = climbs(p.pts, 3), big = climbs(p.pts, 10);
  return {
    km: dKm, gain: fine.gain, perKm: fine.gain / dKm, biggest: Math.max(big.biggest, 0),
    paved: paved / total, unpaved: unpaved / total, guessed: guessed / total,
    busy: busy / total, steps, repeat: repeat / Math.max(1, p.pts.length),
    coords: c, cells: [...seen.keys()]
  };
}

/* ---------- scoring ---------- */
const CLIMB = { flat: [0, 8, 1, 12], rolling: [8, 20, 6, 15], hilly: [20, 45, 12, 40] };  // metres climbed per km: from, to, fade below, fade above
function score(r, want) {
  const off = Math.abs(r.km - want.km) / want.km;
  const length = clamp(1 - (off - 0.03) / 0.22, 0, 1);
  let terrain = 1;
  if (CLIMB[want.terrain]) {
    const [a, b, below, above] = CLIMB[want.terrain], x = r.perKm;
    terrain = x < a ? clamp(1 - (a - x) / below, 0, 1) : x > b ? clamp(1 - (x - b) / above, 0, 1) : 1;
    if (want.terrain === 'flat') terrain *= 1 - 0.1 * Math.min(1, x / b);
    if (want.terrain === 'rolling' && r.biggest > 60 && r.biggest > r.gain * 0.5) terrain *= 0.8;  // one big hill is not "rolling"
  }
  const share = want.surface === 'road' ? r.paved : want.surface === 'trail' ? r.unpaved : 1;
  const surface = clamp((share - 0.15) / 0.6, 0, 1);
  const quality = clamp(1 - 1.2 * r.busy - r.repeat - (want.avoidSteps ? 3 : 1) * r.steps / (r.km * 1000), 0.1, 1);
  return { total: 100 * length * terrain * Math.pow(surface, 0.8) * quality, length, terrain, surface, quality };
}
function similar(a, b) {
  const s = new Set(a.cells); let n = 0;
  for (const k of b.cells) if (s.has(k)) n++;
  return n / (a.cells.length + b.cells.length - n || 1);
}
// Best first, dropping near-copies and capping how many share one start.
function shortlist(routes, want, max = 10) {
  const perStart = want.radiusKm <= 1 ? 10 : 3, used = {}, out = [];
  for (const r of [...routes].sort((a, b) => b.score.total - a.score.total)) {
    if (r.score.total < 5 || out.length >= max) break;
    if ((used[r.start.id] || 0) >= perStart || out.some(o => similar(o, r) > 0.5)) continue;
    used[r.start.id] = (used[r.start.id] || 0) + 1; out.push(r);
  }
  return out;
}

/* ---------- where to start ---------- */
// How well the ground around a point suits the wish, from height samples along eight rays.
function groundFit(lat, lon, km, terrain, elev) {
  if (!elev || !CLIMB[terrain]) return 0.5;
  const reach = Math.max(600, km * 1000 / 4), slopes = [];
  for (let b = 0; b < 360; b += 45) {
    let prev = elev(lat, lon);
    for (let m = 150; m <= reach; m += 150) {
      const z = elev(...move(lat, lon, b, m));
      if (z != null && prev != null) slopes.push(Math.abs(z - prev) / 150);
      prev = z;
    }
  }
  if (slopes.length < 8) return 0.5;
  slopes.sort((a, b) => a - b);
  const mid = slopes[slopes.length >> 1], easy = slopes.filter(s => s < 0.025).length / slopes.length;
  if (terrain === 'flat') return easy;
  if (terrain === 'hilly') return clamp(mid / 0.12, 0, 1);
  return clamp(1 - Math.abs(mid - 0.045) / 0.06, 0, 1);
}
const KIND = {  // how good each kind of place is as a start, by wish
  trailhead: [0.7, 0.2, 1], reserve: [0.7, 0.2, 1], picnic: [0.6, 0.3, 0.8], park: [0.8, 0.8, 0.6],
  track: [0.5, 0.7, 0.3], village: [0.6, 0.8, 0.6], spot: [0.3, 0.3, 0.3]
};
function pickStarts(places, want, elev, count) {
  const [hLat, hLon] = want.home, home = { id: 'home', name: 'Home', kind: 'home', lat: hLat, lon: hLon, away: 0 };
  if (!want.radiusKm || count <= 1) return [home];
  const col = want.surface === 'road' ? 1 : want.surface === 'trail' ? 2 : 0, limit = want.radiusKm * 1000;
  const pool = places.map((p, i) => ({ ...p, id: 'p' + i, away: dist(hLat, hLon, p.lat, p.lon) })).filter(p => p.away <= limit && p.away > 150);
  // Evenly spread unnamed spots fill in where the map has few named places.
  for (let i = 0; i < count * 2; i++) {
    const far = limit * Math.sqrt((i + 0.7) / (count * 2)), [lat, lon] = move(hLat, hLon, i * 137.508, far);
    pool.push({ id: 's' + i, kind: 'spot', lat, lon, away: far, name: `${compass(hLat, hLon, lat, lon)} of home` });
  }
  for (const s of pool) if (s.kind === 'spot') {
    const near = places.map(p => [dist(s.lat, s.lon, p.lat, p.lon), p]).filter(([d, p]) => d < (p.kind === 'village' ? 2000 : 500)).sort((a, b) => a[0] - b[0])[0];
    if (near) s.name = 'Near ' + near[1].name;
  }
  for (const p of pool) p.fit = 0.7 * groundFit(p.lat, p.lon, want.km, want.terrain, elev) + 0.3 * (KIND[p.kind] || KIND.spot)[col];
  pool.sort((a, b) => b.fit - a.fit);
  const chosen = [home];
  for (let gap = limit / Math.sqrt(count) * 1.1; chosen.length < count && gap > 120; gap *= 0.7)
    for (const p of pool) {
      if (chosen.length >= count) break;
      if (!chosen.includes(p) && chosen.every(c => dist(c.lat, c.lon, p.lat, p.lon) >= gap)) chosen.push(p);
    }
  return chosen;
}

/* ---------- the search ---------- */
class Stop extends Error { constructor(kind, msg) { super(msg); this.kind = kind; } }

// At most `max` calls in any `ms` window: the free plan counts calls per minute.
function limiter(max = 38, ms = 60000, now = Date.now, sleep = t => new Promise(r => setTimeout(r, t))) {
  const at = [];
  return async function wait(onWait) {
    for (;;) {
      const t = now();
      while (at.length && t - at[0] >= ms) at.shift();
      if (at.length < max) { at.push(t); return; }
      if (onWait) onWait(Math.ceil((ms - (t - at[0])) / 1000));
      await sleep(Math.min(1000, ms - (t - at[0]) + 20));
    }
  };
}

function request(start, want, metres, seed, points) {
  const options = { avoid_features: want.avoidSteps ? ['ferries', 'steps'] : ['ferries'], round_trip: { length: Math.round(metres), points, seed } };
  options.profile_params = { weightings: want.surface === 'trail' ? { green: 1 } : { quiet: 1 } };
  return {
    profile: want.surface === 'trail' ? 'foot-hiking' : 'foot-walking',
    body: { coordinates: [[+start.lon.toFixed(6), +start.lat.toFixed(6)]], elevation: true, instructions: false, extra_info: ['surface', 'waytype'], options }
  };
}

async function search(want, deps, onUpdate = () => {}) {
  const budget = want.budget || 36, target = want.km * 1000, routes = [], dead = new Set(), seeds = {};
  let done = 0, stretch = 1.1, failure = null;
  onUpdate({ stage: 'places', done, total: budget });
  const spots = want.radiusKm === 0 ? 1 : want.radiusKm <= 1.5 ? 4 : want.radiusKm <= 5 ? 7 : want.radiusKm <= 12 ? 10 : 13;
  const count = Math.min(spots, Math.max(1, Math.floor(budget * 0.4)));
  const [places, elev] = want.radiusKm === 0 ? [[], null] : await Promise.all([deps.places(want), deps.elev(want)]);
  const starts = pickStarts(places, want, elev, count);

  const report = stage => onUpdate({ stage, done, total: budget, starts, routes: shortlist(routes, want), tried: routes.length });
  const run = async (stage, jobs) => {
    let next = 0;
    const worker = async () => {
      while (next < jobs.length && !failure) {
        const j = jobs[next++];
        if (dead.has(j.start.id)) continue;
        const points = 3 + (j.seed % 3 === 0 ? 1 : 0), long = stretch + (points - 3) * 0.13;
        const metres = clamp(j.metres || target / long, 500, 100000);
        try {
          const q = request(j.start, want, metres, j.seed, points), f = await deps.route(q.profile, q.body);
          const r = { ...analyse(f), start: j.start, seed: j.seed, asked: metres, points };
          r.score = score(r, want); r.id = [j.start.id, j.seed, Math.round(metres)].join('-'); routes.push(r);
        } catch (e) {
          if (e.kind === 'unroutable') dead.add(j.start.id); else if (e.kind !== 'noloop') failure = failure || e;
        }
        done++; report(stage);
      }
    };
    await Promise.all(Array.from({ length: 4 }, worker));
  };
  const seed = s => (seeds[s.id] = (seeds[s.id] || 0) + 1);

  // 1. A few loops from every start.
  const first = [], per = Math.max(1, Math.round(budget * 0.45 / starts.length));
  for (let i = 0; i < per; i++) for (const s of starts) first.push({ start: s, seed: seed(s) });
  report('explore'); await run('explore', first);
  if (routes.length >= 4) {
    const q = routes.filter(r => r.points === 3).map(r => r.km * 1000 / r.asked).sort((a, b) => a - b);
    if (q.length >= 3) stretch = clamp(q[q.length >> 1], 0.85, 1.5);
  }
  // 2. More loops from the starts that did best.
  const best = {}; for (const r of routes) best[r.start.id] = Math.max(best[r.start.id] || 0, r.score.terrain * r.score.surface * r.score.quality);
  const good = starts.filter(s => !dead.has(s.id)).sort((a, b) => (best[b.id] || 0) - (best[a.id] || 0)).slice(0, Math.max(1, Math.ceil(starts.length / 2)));
  const more = Math.max(0, Math.round(budget * 0.7) - done);
  if (good.length) await run('explore', Array.from({ length: more }, (_, i) => { const s = good[i % good.length]; return { start: s, seed: seed(s) }; }));
  // 3. Redraw the most promising loops with the length corrected (twice at most); when none need it, try new ones.
  const tuned = {}, merit = r => r.score.terrain * r.score.surface * r.score.quality, off = r => Math.abs(r.km - want.km) / want.km;
  while (done < budget && !failure) {
    const room = Math.min(4, budget - done), key = r => r.start.id + '/' + r.seed, picked = new Set();
    const need = routes.filter(r => off(r) > 0.03 && off(r) < 0.6 && merit(r) > 0.15 && (tuned[key(r)] || 0) < 2)
      .sort((x, y) => merit(y) - merit(x) || off(x) - off(y))
      .filter(r => !picked.has(key(r)) && !routes.some(o => o !== r && key(o) === key(r) && off(o) <= off(r)) && picked.add(key(r))).slice(0, room);
    need.forEach(r => { tuned[key(r)] = (tuned[key(r)] || 0) + 1; });
    const jobs = need.map(r => ({ start: r.start, seed: r.seed, metres: r.asked * want.km / r.km })), before = done;
    const live = good.filter(s => !dead.has(s.id));
    for (let i = 0; jobs.length < room && live.length; i++) { const s = live[(done + i) % live.length]; jobs.push({ start: s, seed: seed(s) }); }
    await run(need.length ? 'tune' : 'explore', jobs);
    if (done === before) break;
  }
  const out = shortlist(routes, want);
  if (failure && !out.length) throw failure;
  return { routes: out, starts, tried: routes.length, used: done, failure };
}

/* ---------- choosing where on the loop to begin ---------- */
// The same loop, begun and ended at its closest point to (lat, lon).
function startNear(coords, lat, lon) {
  const n = coords.length, a0 = coords[0], z0 = coords[n - 1], kx = Math.cos(lat * rad);
  if (n < 4 || dist(a0[1], a0[0], z0[1], z0[0]) > 50) return coords;  // not a closed loop
  let best = null;
  for (let i = 0; i < n - 1; i++) {
    const [aLon, aLat, aZ] = coords[i], [bLon, bLat, bZ] = coords[i + 1];
    const ax = (aLon - lon) * kx, ay = aLat - lat, dx = (bLon - aLon) * kx, dy = bLat - aLat;
    const t = clamp(-(ax * dx + ay * dy) / (dx * dx + dy * dy || 1), 0, 1), d = Math.hypot(ax + t * dx, ay + t * dy);
    if (!best || d < best.d) best = { d, i, p: [+(aLon + (bLon - aLon) * t).toFixed(6), +(aLat + (bLat - aLat) * t).toFixed(6), ...(aZ == null ? [] : [+(aZ + ((bZ ?? aZ) - aZ) * t).toFixed(1)])] };
  }
  const same = (p, q) => dist(p[1], p[0], q[1], q[0]) < 0.5, { i, p } = best;
  const ring = [p, ...coords.slice(i + 1, n - 1), ...coords.slice(0, i + 1), p];
  return ring.filter((c, k) => k === 0 || k === ring.length - 1 || (!same(c, ring[k - 1]) && !(k === ring.length - 2 && same(c, p))));
}

/* ---------- export ---------- */
// Whole percentages of road and off-road that add up to 100 when all of the loop is known.
function mix(r) {
  const road = Math.round(r.paved * 100);
  return { road, off: r.paved + r.unpaved > 0.99 ? 100 - road : Math.round(r.unpaved * 100) };
}
// Numbers first: watches cut long names short.
function names(r, where) {
  const { road, off } = mix(r), km = r.km.toFixed(1), up = Math.round(r.gain);
  const place = where.length > 36 ? where.slice(0, 37).replace(/\s+\S*$/, '').replace(/(\s+(\S{1,2}|del|della|delle|dei|degli|dell'|the|and|der|des|von))+$/i, '') : where;
  const slug = place.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
  return { title: `${km}km +${up}m ${road}% road ${off}% off-road${place ? ', ' + place : ''}`, file: `${km}km-${up}m-climb-${road}-road-${off}-offroad${slug ? '-' + slug : ''}.gpx` };
}
const xml = s => String(s).replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
function gpx(r, name) {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Loop Finder" xmlns="http://www.topografix.com/GPX/1/1">\n<metadata><name>${xml(name)}</name><copyright author="OpenStreetMap contributors"/></metadata>\n<trk><name>${xml(name)}</name><type>running</type><trkseg>\n${
    r.coords.map(([lon, lat, z]) => `<trkpt lat="${lat}" lon="${lon}">${z == null ? '' : `<ele>${z}</ele>`}</trkpt>`).join('\n')}\n</trkseg></trk>\n</gpx>\n`;
}

const api = { dist, move, compass, profile, climbs, analyse, score, similar, shortlist, groundFit, pickStarts, limiter, request, search, startNear, mix, names, gpx, Stop };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Finder = api;
})(typeof self !== 'undefined' ? self : this);
