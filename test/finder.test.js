// Run with: node --test
const test = require('node:test'), assert = require('node:assert/strict'), F = require('../src/finder.js');

// A square loop of `km`, climbing along a triangle wave of `hills` hills, each `h` metres high.
function square(lat, lon, km, h = 0, hills = 1, surface = 3, way = 3) {
  const side = km * 250, at = [[lat, lon]];
  for (const b of [0, 90, 180, 270]) for (let i = 1; i <= 25; i++) at.push(F.move(...at[at.length - 1], b, side / 25));
  const n = at.length - 1, tri = t => 1 - Math.abs(((t * hills) % 1) * 2 - 1);
  return { geometry: { coordinates: at.map(([a, o], i) => [o, a, 100 + h * tri(i / n)]) },
    properties: { summary: { distance: km * 1000 }, extras: { surface: { values: [[0, n, surface]] }, waytype: { values: [[0, n, way]] } } } };
}
const want = (o = {}) => ({ home: [45, 9], km: 10, terrain: 'any', surface: 'any', radiusKm: 5, avoidSteps: true, budget: 20, ...o });

test('climb counts real hills, not noise', () => {
  const r = F.analyse(square(45, 9, 10, 50, 3));
  assert.ok(Math.abs(r.gain - 150) < 15, 'gain ' + r.gain); assert.ok(Math.abs(r.biggest - 50) < 6);
  const f = square(45, 9, 10); f.geometry.coordinates.forEach((c, i) => { c[2] += i % 2 ? 1.5 : -1.5; });
  assert.ok(F.analyse(f).gain < 5);
});
test('surface uses the tag, and the path type when the tag is missing', () => {
  assert.equal(F.analyse(square(45, 9, 5, 0, 1, 10, 3)).unpaved, 1);
  const guess = F.analyse(square(45, 9, 5, 0, 1, 0, 5));
  assert.equal(guess.unpaved, 1); assert.equal(guess.guessed, 1);
  assert.equal(F.analyse(square(45, 9, 5, 0, 1, 0, 3)).paved, 1);
});
test('an out-and-back is spotted, a clean loop is not', () => {
  const f = square(45, 9, 10), c = f.geometry.coordinates.slice(0, 51);
  const back = { ...f, geometry: { coordinates: [...c, ...c.slice(0, -1).reverse()] } };
  assert.ok(F.analyse(back).repeat > 0.35); assert.ok(F.analyse(f).repeat < 0.02);
});
test('each wish ranks the matching loop first', () => {
  const flat = F.analyse(square(45, 9, 10, 30, 1)), roll = F.analyse(square(45, 9, 10, 30, 5)), hill = F.analyse(square(45, 9, 10, 75, 4));
  for (const [terrain, best] of [['flat', flat], ['rolling', roll], ['hilly', hill]]) {
    const top = [flat, roll, hill].sort((a, b) => F.score(b, want({ terrain })).total - F.score(a, want({ terrain })).total)[0];
    assert.equal(top, best, terrain);
  }
  const road = F.analyse(square(45, 9, 10, 0, 1, 3)), dirt = F.analyse(square(45, 9, 10, 0, 1, 11));
  assert.ok(F.score(road, want({ surface: 'road' })).total > F.score(dirt, want({ surface: 'road' })).total);
  assert.ok(F.score(dirt, want({ surface: 'trail' })).total > F.score(road, want({ surface: 'trail' })).total);
});
test('starts stay inside the radius, include home and are spread out', () => {
  const s = F.pickStarts([{ lat: 45.5, lon: 9, name: 'too far', kind: 'park' }, { lat: 45.02, lon: 9, name: 'near', kind: 'park' }], want(), null, 7);
  assert.equal(s.length, 7); assert.equal(s[0].id, 'home'); assert.ok(s.every(p => p.away <= 5000));
  for (const a of s) for (const b of s) if (a !== b) assert.ok(F.dist(a.lat, a.lon, b.lat, b.lon) > 120);
  assert.equal(F.pickStarts([], want({ radiusKm: 0 }), null, 5).length, 1);
});
test('unnamed starts borrow the nearest village name', () => {
  const s = F.pickStarts([{ lat: 45.01, lon: 9.01, name: 'Borgo', kind: 'village' }], want({ radiusKm: 2 }), null, 5);
  assert.ok(s.some(p => p.kind === 'spot' && p.name === 'Near Borgo'));
});
test('a loop can begin at its closest point to home', () => {
  const r = F.analyse(square(45, 9, 10, 40, 3)), home = F.move(...F.move(45, 9, 0, 2500), 90, 1234), out = F.move(...home, 0, 700);
  const near = F.startNear(r.coords, ...out), len = c => c.slice(1).reduce((s, p, i) => s + F.dist(c[i][1], c[i][0], p[1], p[0]), 0);
  assert.ok(F.dist(near[0][1], near[0][0], ...home) < 5, 'begins at the closest point, even between two map points');
  assert.deepEqual(near[0], near[near.length - 1]); assert.ok(Math.abs(len(near) - len(r.coords)) < 2, 'same length');
  assert.ok(Math.abs(F.climbs(F.profile(near).pts, 3).gain - r.gain) < 12, 'same climb');
  for (const c of r.coords.slice(1)) assert.ok(near.some(p => F.dist(p[1], p[0], c[1], c[0]) < 1), 'no point lost');
  assert.deepEqual(F.startNear(near, near[0][1], near[0][0]).length, near.length);
  const open = r.coords.slice(0, 40); assert.equal(F.startNear(open, 45, 9), open);
});
test('names give distance, climb and road share first', () => {
  const r = { km: 6.52, gain: 84.6, paved: 0.374, unpaved: 0.626 }, n = F.names(r, 'Riserva naturale Macchia Foresta del Fiume Irminio');
  assert.equal(n.title, '6.5km +85m 37% road 63% off-road, Riserva naturale Macchia Foresta');
  assert.equal(n.file, '6.5km-85m-climb-37-road-63-offroad-Riserva-naturale-Macchia-Foresta.gpx');
  assert.equal(F.names(r, 'Città & "Parco"').file, '6.5km-85m-climb-37-road-63-offroad-Città-Parco.gpx');
  for (let p = 0; p <= 1; p += 0.005) { const m = F.mix({ paved: p, unpaved: 1 - p }); assert.equal(m.road + m.off, 100); }
});
const deps = route => ({ places: async () => [], elev: async () => null, route });
test('search corrects loops that come back too long, and stays in budget', async () => {
  let calls = 0;
  const o = await F.search(want(), deps(async (p, b) => { calls++; const [lon, lat] = b.coordinates[0]; return square(lat, lon, b.options.round_trip.length / 1000 * 1.45); }));
  assert.ok(calls <= 20); assert.equal(o.used, calls); assert.ok(Math.abs(o.routes[0].km - 10) < 0.4);
});
test('unreachable starts are skipped; a bad key stops the search', async () => {
  const o = await F.search(want(), deps(async (p, b) => { const [lon, lat] = b.coordinates[0]; if (lat !== 45) throw new F.Stop('unroutable', 'x'); return square(lat, lon, 10); }));
  assert.ok(o.routes.every(r => r.start.id === 'home') && o.routes.length);
  let n = 0; await assert.rejects(F.search(want(), deps(async () => { n++; throw new F.Stop('key', 'no'); })), e => e.kind === 'key'); assert.ok(n <= 4);
});
test('a quota running out half-way keeps the loops already found', async () => {
  let n = 0; const o = await F.search(want(), deps(async (p, b) => { if (++n > 8) throw new F.Stop('quota', 'used up'); const [lon, lat] = b.coordinates[0]; return square(lat, lon, 10); }));
  assert.ok(o.routes.length); assert.equal(o.failure.kind, 'quota');
});
test('limiter never exceeds the allowance in any window', async () => {
  let t = 0; const wait = F.limiter(38, 60000, () => t, async ms => { t += ms; }), at = [];
  for (let i = 0; i < 120; i++) { await wait(); at.push(t); }
  for (let i = 38; i < at.length; i++) assert.ok(at[i] - at[i - 38] >= 60000);
});
test('GPX is well formed and escapes names', () => {
  const g = F.gpx(F.analyse(square(45, 9, 5)), 'A & B <loop>');
  assert.match(g, /<name>A &amp; B &lt;loop&gt;<\/name>/); assert.equal((g.match(/<trkpt /g) || []).length, 101); assert.match(g, /<ele>100<\/ele>/);
});
