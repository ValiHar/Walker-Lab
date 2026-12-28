import assert from 'node:assert/strict';
import test from 'node:test';
import {
  R,
  SPIN,
  DEG,
  MU,
  TAU,
  anomaly,
  constellation,
  coordinates,
  difference,
  groundTrack,
  length,
  mix,
  period,
  position,
  presets,
  spacing,
  stagger,
  surface,
  total,
} from '../src/orbit.ts';
import { C, packetAt, route } from '../src/routing.ts';
import { canSee, defaults, links, pairs, stations } from '../src/network.ts';
import { Lab } from '../src/state.ts';

const shell = presets['Classroom Delta'];
const sample = constellation(shell, 0);
const graph = links(sample, pairs(shell), defaults);
const near = (actual: number, expected: number, tolerance = 1e-7) =>
  assert.ok(Math.abs(actual - expected) < tolerance, actual + ' differs from ' + expected);

test('Delta spans 360° and Star spans 180°, with F slots per full wrap', () => {
  near(spacing(shell), 30);
  near(spacing({ ...shell, family: 'Star' }), 15);
  near(stagger(shell), 5.625);
  near((anomaly(shell, 1, 0, 0) - anomaly(shell, 0, 0, 0)) / DEG, 5.625);
  near(anomaly(shell, shell.planes, 0, 0), (shell.phase * TAU) / shell.slots);
  near(anomaly(shell, 0, 1, 0) / DEG, 360 / shell.slots);
});

test('orbital period, inclination and speed agree with a circular orbit', () => {
  const seconds = period(shell);
  near(seconds / 60, 107.1, 0.1);
  near((TAU * (R + shell.altitude)) / seconds, Math.sqrt(MU / (R + shell.altitude)));
  const north = position(shell, 0, seconds / 4);
  near(coordinates(north).latitude, shell.inclination);
  near(coordinates(position(shell, 0, (seconds * 3) / 4)).latitude, -shell.inclination);
  near(coordinates(position(shell, 0, seconds)).longitude, (-seconds * SPIN) / DEG);
});

test('batch and individual positions match, including dense shells', () => {
  for (const s of Object.values(presets)) {
    const batch = constellation(s, 2345.67);
    assert.equal(batch.length, total(s));
    for (const [id, p] of batch.entries()) {
      near(length(p), R + s.altitude);
      near(length(difference(p, position(s, id, 2345.67))), 0);
    }
  }
});

test('ground tracks stay on the surface and successive passes shift west', () => {
  const track = groundTrack(shell, 0, 0, 2);
  for (const point of track) near(length(point), R);
  near(coordinates(track.at(-1)!).longitude, (-2 * period(shell) * SPIN) / DEG);
  near(coordinates(surface(-42, 171)).latitude, -42);
});

test('Star keeps its seam open and Delta closes it', () => {
  const star = { ...shell, family: 'Star' as const };
  const across = pairs(star).filter((p) => p.cross);
  assert.equal(across.length, (star.planes - 1) * star.slots);
  assert.equal(pairs(shell).length, 2 * total(shell));
  const degree = sample.map(() => 0);
  for (const e of graph) {
    degree[e.a]++;
    degree[e.b]++;
  }
  assert.ok(degree.every((x) => x === 4));
  for (const planes of [1, 2, 3]) {
    for (const slots of [2, 3, 10]) {
      const candidates = pairs({ ...shell, planes, slots });
      const ids = candidates.map(({ a, b }) => [Math.min(a, b), Math.max(a, b)].join(':'));
      assert.equal(new Set(ids).size, candidates.length);
      assert.ok(candidates.every((p) => p.a !== p.b));
    }
  }
});

test('Earth obstruction, laser range, direction switches and polar cutoff remove links', () => {
  const two = [surface(0, 0, R + 1000), surface(0, 180, R + 1000)];
  assert.equal(links(two, [{ a: 0, b: 1, cross: false }], { ...defaults, range: 30000 }).length, 0);
  const candidates = pairs(shell);
  assert.equal(links(sample, candidates, { ...defaults, range: 50 }).length, 0);
  assert.equal(links(sample, candidates, { ...defaults, cross: false }).length, total(shell));
  assert.equal(links(sample, candidates, { ...defaults, along: false }).length, total(shell));
  assert.ok(links(sample, candidates, { ...defaults, cutoff: 10 }).length < graph.length);
  assert.ok(graph.every((edge) => length(mix(sample[edge.a], sample[edge.b], 0.5)) > R));
  assert.ok(canSee(surface(0, 0), surface(0, 0, R + 1000), 89.9));
  assert.equal(canSee(surface(0, 0), surface(0, 60, R + 1000), 0), false);
});

test('Munich to Sydney visits real links and measures propagation on each segment', () => {
  const path = route(shell, sample, graph, 'Munich', 'Sydney', 'Distance', 10);
  assert.equal(path.error, '');
  assert.equal(path.stops.length, 8);
  assert.deepEqual(packetAt(path, 0).at, stations.Munich);
  near(length(difference(packetAt(path, 1).at, stations.Sydney)), 0);
  near(path.ms, 66.69, 0.01);
  near(path.ms, (path.km / C) * 1000);
  assert.ok(canSee(stations.Munich, path.stops[1].at, 10));
  assert.ok(canSee(stations.Sydney, path.stops.at(-2)!.at, 10));
  for (let i = 1; i < path.stops.length - 2; i++) {
    const a = path.stops[i],
      b = path.stops[i + 1];
    const edge = graph.find((p) => (p.a === a.id && p.b === b.id) || (p.a === b.id && p.b === a.id));
    assert.ok(edge);
    near(b.km - a.km, edge.km);
    near(length(difference(packetAt(path, a.km / path.km).at, a.at)), 0);
  }
});

test('hop and distance criteria minimize different costs across accessible stations', () => {
  let different = false;
  for (const city of Object.keys(stations)) {
    if (city === 'Munich') continue;
    const distance = route(shell, sample, graph, 'Munich', city, 'Distance', 10);
    const hops = route(shell, sample, graph, 'Munich', city, 'Hops', 10);
    assert.equal(distance.error, hops.error);
    assert.ok(distance.km <= hops.km + 1e-6);
    assert.ok(hops.stops.length <= distance.stops.length);
    if (distance.stops.length > hops.stops.length) different = true;
  }
  assert.ok(different);
});

test('a disconnected route or a station without coverage has no packet', () => {
  const path = route(shell, sample, [], 'Munich', 'Sydney', 'Hops', 10);
  assert.match(path.error, /no path/);
  assert.equal(path.stops.length, 0);
  assert.match(route(shell, sample, graph, 'Munich', 'Sydney', 'Distance', 90).error, /No satellite/);
});

test('selection, phase and plane filters remain valid when editing the shell', () => {
  const lab = new Lab();
  lab.selected = 191;
  lab.updateShell({ planes: 1, slots: 3 });
  assert.equal(lab.selected, 2);
  assert.equal(lab.shell.phase, 0);
  lab.load('Near-polar Star');
  lab.scope = '3 planes';
  assert.equal(lab.frame().visible.filter(Boolean).length, 3 * lab.shell.slots);
  assert.equal(lab.showsPlane(5), false);
  lab.scope = '1 plane';
  assert.equal(lab.frame().visible.filter(Boolean).length, lab.shell.slots);
});

test('orbital time freezes during packet playback, then resumes from the snapshot', () => {
  const lab = new Lab();
  lab.setMode('Packet route');
  const snapshot = lab.frame();
  lab.playing = true;
  lab.tick(6);
  assert.equal(lab.time, 0);
  assert.equal(lab.packetProgress, 0.5);
  assert.equal(lab.frame().route, snapshot.route);
  lab.tick(6);
  assert.equal(lab.packetProgress, 1);
  assert.equal(lab.playing, false);
  lab.setMode('Flight paths');
  lab.playing = true;
  lab.tick(1);
  assert.equal(lab.time, lab.rate);
});

test('inspection preserves a pause until departure, geometry or link settings change', () => {
  const lab = new Lab();
  lab.setMode('Packet route');
  lab.follow = false;
  const snapshot = lab.frame();
  lab.packetProgress = 0.4;
  lab.setMode('Flight paths');
  lab.selected = 45;
  lab.scope = '1 plane';
  lab.setMode('Laser links');
  lab.setMode('Packet route');
  assert.equal(lab.frame(), snapshot);
  assert.equal(lab.packetProgress, 0.4);
  assert.equal(lab.follow, false);
  lab.setPathOnly(true);
  assert.equal(lab.packetProgress, 0.4);
  assert.ok(lab.frame().visible.filter(Boolean).length < lab.shell.slots);
  lab.setMode('Laser links');
  lab.settings.cross = false;
  lab.setMode('Packet route');
  assert.equal(lab.packetProgress, 0);
  assert.equal(
    lab.frame().network.some((edge) => edge.cross),
    false,
  );
  lab.packetProgress = 0.2;
  lab.setMode('Constellation');
  lab.time += 60;
  lab.setMode('Packet route');
  assert.equal(lab.packetProgress, 0);
  lab.packetProgress = 0.3;
  lab.setMode('Flight paths');
  lab.updateShell({ altitude: 750 });
  lab.setMode('Packet route');
  assert.equal(lab.packetProgress, 0);
});
