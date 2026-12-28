import test from 'node:test';
import assert from 'node:assert/strict';
import { arc, defaultPolicy, footprint, interpolate, reached, targets } from '../src/geographic.ts';
import { Lab } from '../src/state.ts';
import {
  DEG,
  R,
  ascending,
  coordinates,
  length,
  presets,
  surface,
  total,
  validateShell,
} from '../src/orbit.ts';
import { canSee, defaults, pairs, stations } from '../src/network.ts';
import { algorithms, type Algorithm } from '../src/routing.ts';
import { Scheduler } from '../src/topology.ts';
const shell = presets['Thesis Delta'];

test('numerical inputs validate the whole shell atomically', () => {
  assert.equal(validateShell({ ...shell, altitude: 531.123, inclination: 97.74 }), '');
  assert.match(validateShell({ ...shell, phase: 72 }), /Phasing/);
  assert.match(validateShell({ ...shell, slots: 12.5 }), /whole/);
  assert.match(validateShell({ ...shell, planes: 360, slots: 50 }), /8,192/);
  assert.ok(validateShell({ ...shell, altitude: NaN }));
});

test('spherical interpolation and reach thresholds work at the boundary and antipodes', () => {
  const from = surface(0, 0),
    to = surface(0, 90);
  assert.ok(Math.abs(arc(interpolate(from, to, 0.5), from) - R * DEG * 45) < 1e-6);
  assert.ok(Math.abs(length(interpolate(from, surface(0, 180), 0.5)) - R) < 1e-6);
  assert.deepEqual(interpolate(from, from, 0.3), from);
  const reach = footprint(shell, 25);
  assert.ok(reach > 920 && reach < 935);
  const radius = reach / 3;
  const checkpoint = { at: from, radius, destination: false, clipped: false };
  const sat = (km: number) => surface(0, km / R / DEG, R + shell.altitude);
  assert.equal(reached(sat(radius), checkpoint, reach), true);
  assert.equal(reached(sat(radius + 1), checkpoint, reach), false);
  checkpoint.destination = true;
  assert.equal(reached(sat(reach - radius), checkpoint, reach), true);
  assert.equal(reached(sat(reach - radius + 1), checkpoint, reach), false);
  const south = targets(shell, surface(-60, 10), surface(-60, 130), 25, defaultPolicy, true);
  assert.ok(south[0].clipped && coordinates(south[0].at).latitude < 0);
});

test('all routing methods follow real links and covered access satellites across times and endpoints', () => {
  const lab = new Lab();
  lab.load('Thesis Delta');
  lab.setMode('Packet route');
  for (const time of [0, 183.3, 2100]) {
    for (const to of ['Sydney', 'Cupertino', 'Santiago']) {
      lab.time = time;
      lab.to = to;
      lab.invalidate();
      const f = lab.frame();
      const distance = lab.plan(f, 'Distance'),
        hops = lab.plan(f, 'Hops');
      for (const id of Object.keys(algorithms) as Algorithm[]) {
        const path = lab.plan(f, id);
        assert.equal(path.error, '');
        const relays = path.stops.filter((s) => s.id < total(lab.shell));
        assert.ok(canSee(stations[lab.from], relays[0].at, lab.elevation));
        for (let i = 1; i < relays.length; i++) {
          const a = relays[i - 1].id,
            b = relays[i].id;
          assert.ok(
            f.network.some((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a)),
            id,
          );
        }
        if (path.drop) {
          assert.notEqual(path.stops.at(-1)!.name, to);
        } else {
          assert.ok(canSee(stations[to], relays.at(-1)!.at, lab.elevation));
          assert.ok(distance.km <= path.km + 1e-5);
          assert.ok(hops.stops.length <= path.stops.length);
        }
      }
    }
  }
});

test('GCR Trace consumes ordered targets, skips the sender, and reports a partial path on drop', () => {
  const l = new Lab();
  l.load('Thesis Delta');
  l.setMode('Packet route');
  const f = l.frame(),
    trace = f.route!,
    greedy = l.plan(f, 'Greedy');
  assert.equal(trace.checkpoints.length, 11);
  assert.equal(greedy.checkpoints.length, 1);
  assert.notDeepEqual(
    trace.stops.map((x) => x.id),
    greedy.stops.map((x) => x.id),
  );
  assert.equal(trace.decisions.at(-1)?.target, 10);
  for (const [i, d] of trace.decisions.entries()) {
    if (i > 0) {
      assert.ok(d.target! >= trace.decisions[i - 1].target!);
      assert.ok(!d.candidates?.some((c) => c.id === trace.stops[i - 1].id));
    }
    if (d.candidates?.length) assert.equal(d.candidates[0].id, trace.stops[i + 1].id);
  }
  l.policy.limit = 1;
  l.invalidate();
  assert.match(l.frame().route!.drop, /limit/);
  assert.equal(l.frame().route!.stops.length, 3);
  l.policy = { ...defaultPolicy, radius: 500 };
  l.invalidate();
  const ids = l.frame().route!.decisions.map((x) => x.target!);
  assert.ok(ids.some((id, i) => i > 0 && id > ids[i - 1] + 1));
});

test('DisCoRoute rejects unsupported geometries and does not invent a missing edge', () => {
  const l = new Lab();
  l.setMode('Packet route');
  l.settings.mesh = 'Adaptive peers';
  assert.match(l.plan(l.frame(), 'DisCoRoute').error, /fixed Delta/);
  l.settings.mesh = 'Fixed offsets';
  const f = l.frame();
  const missing = l.plan({ ...f, network: [] }, 'DisCoRoute');
  assert.match(missing.drop, /unavailable/);
  assert.equal(missing.stops.length, 2);
});

test('thesis mesh corrects phase on the Delta wrap and enforces the Star seam', () => {
  const s = { ...shell, planes: 7, slots: 12, phase: 3 };
  assert.ok(pairs(s, 'Thesis mesh').some((p) => p.a === 72 && p.b === 3 && p.cross));
  const l = new Lab();
  l.load('Near-polar Star');
  l.settings.mesh = 'Thesis mesh';
  l.setMode('Laser links');
  for (const t of [0, 100, 200, 600]) {
    l.time = t;
    const f = l.frame();
    for (const e of f.network.filter((e) => e.cross)) {
      assert.equal(ascending(l.shell, e.a, t), ascending(l.shell, e.b, t));
      for (const i of [e.a, e.b]) assert.ok(Math.abs(coordinates(f.points[i]).latitude) <= 70);
      assert.equal(Math.floor(e.b / l.shell.slots) - Math.floor(e.a / l.shell.slots), 1);
    }
  }
});

test('switches release old links and withhold the replacement until acquisition completes', () => {
  for (const preset of ['Classroom Delta', 'Adaptive Delta']) {
    const l = new Lab();
    l.load(preset);
    l.settings.fifth = preset === 'Classroom Delta';
    const cfg = l.settings,
      s = l.shell;
    const event = l.scheduler.next(s, cfg, 0, l.selected)!;
    assert.ok(event.before !== undefined && event.after !== undefined);
    assert.notEqual(event.before, event.after);
    function active(t: number, id: number) {
      return l.scheduler
        .at(s, cfg, t)
        .network.some((e) => (e.a === event.id && e.b === id) || (e.a === id && e.b === event.id));
    }
    assert.ok(active(event.time - 1, event.before));
    assert.ok(!active(event.time, event.before));
    assert.ok(!active(event.time, event.after));
    assert.ok(!active(event.time + cfg.acquisition - 0.01, event.after));
    assert.ok(active(event.time + cfg.acquisition, event.after));
    const at = l.scheduler.at(s, cfg, event.time);
    assert.deepEqual(at, new Scheduler().at(s, cfg, event.time));
    l.time = event.time;
    l.setMode('Packet route');
    assert.deepEqual(l.frame().network, at.network);
  }
});

test('adaptive and fifth-laser assignments are reciprocal, bounded and deterministic after seeking', () => {
  const scheduler = new Scheduler();
  const cfg = { ...defaults, mesh: 'Adaptive peers' as const, fifth: true };
  for (const time of [0, 12, 100, 2147, 12]) {
    const f = scheduler.at(shell, cfg, time);
    const ports = new Set<string>(),
      edges = new Set<string>();
    for (const e of f.network) {
      const key = [Math.min(e.a, e.b), Math.max(e.a, e.b)].join(',');
      assert.ok(!edges.has(key));
      edges.add(key);
      if (e.crossing) assert.notEqual(ascending(shell, e.a, time), ascending(shell, e.b, time));
      if (!e.cross) continue;
      for (const id of [e.a, e.b]) {
        const port = id + (e.crossing ? 'X' : id === e.a ? 'E' : 'W');
        assert.ok(!ports.has(port));
        ports.add(port);
      }
    }
  }
});

test('live routes advance orbital time, packet replay freezes the chosen graph', () => {
  const l = new Lab();
  l.setMode('Packet route');
  l.rerouting = true;
  l.playing = true;
  const a = l.frame();
  l.tick(1);
  const b = l.frame();
  assert.notEqual(a.route!.km, b.route!.km);
  l.rerouting = false;
  l.invalidate();
  const c = l.frame();
  assert.equal(c.route!.km, b.route!.km);
  l.playing = true;
  l.tick(1);
  assert.equal(l.time, 60);
  assert.equal(l.frame().route, c.route);
});
