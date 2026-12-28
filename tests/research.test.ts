import test from 'node:test';
import assert from 'node:assert/strict';
import { Lab } from '../src/state.ts';
import { arc, footprint, geographic, targets } from '../src/geographic.ts';
import { thesisPolicy, validatePolicy, type Policy } from '../src/policy.ts';
import { constellation, coordinates, DEG, R, presets, surface, total, type Vec } from '../src/orbit.ts';
import { pairs, stations, defaults, links } from '../src/network.ts';
import { disco } from '../src/discoroute.ts';
import { route, C } from '../src/routing.ts';

const shell = presets['Thesis Delta'];
const near = (x: number, y: number, eps = 1e-6) => assert.ok(Math.abs(x - y) < eps, x + ' differs from ' + y);
const distance = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

test('Dijkstra and BFS agree with independent edge relaxation including access and egress', () => {
  for (const name of ['Classroom Delta', 'Near-polar Star', 'Thesis Delta']) {
    const s = presets[name];
    for (const seconds of [0, 451.75]) {
      const points = constellation(s, seconds);
      const network = links(points, pairs(s), defaults);
      for (const to of ['Sydney', 'Santiago', 'Cupertino']) {
        const nodes = [...points, stations.TUM, stations[to]];
        const src = points.length,
          dst = src + 1;
        const edges = network.map(({ a, b }) => [a, b]);
        const mask = 10;
        // Test the elevation mask with the law of cosines on the slant triangle.
        for (const g of [src, dst])
          for (const [i, p] of points.entries()) {
            const d = distance(nodes[g], p);
            const sin = ((R + s.altitude) ** 2 - R ** 2 - d ** 2) / (2 * R * d);
            if (Math.asin(sin) / DEG >= mask) edges.push([g, i]);
          }
        for (const method of ['Hops', 'Distance'] as const) {
          const cost = nodes.map(() => Infinity);
          cost[src] = 0;
          for (let step = 1; step < nodes.length; step++) {
            let changed = false;
            for (const [a, b] of edges) {
              const value = method === 'Hops' ? 1 : distance(nodes[a], nodes[b]);
              if (cost[a] + value < cost[b]) {
                cost[b] = cost[a] + value;
                changed = true;
              }
              if (cost[b] + value < cost[a]) {
                cost[a] = cost[b] + value;
                changed = true;
              }
            }
            if (!changed) break;
          }
          const result = route(s, points, network, 'TUM', to, method, mask, seconds);
          if (!Number.isFinite(cost[dst])) {
            assert.ok(result.error);
            continue;
          }
          assert.equal(result.error, '');
          near(method === 'Hops' ? result.stops.length - 1 : result.km, cost[dst]);
          near(result.ms, (result.km * 1000) / C);
        }
      }
    }
  }
});

test('DisCoRoute reproduces Stock et al. Figure 3 and minimum hops on complete fixed grids', () => {
  // These are abstract grid edges. A physical range cutoff can remove one.
  const s = { ...shell, inclination: 60, planes: 5, slots: 10, phase: 2 };
  for (const mesh of ['Thesis mesh', 'Fixed offsets'] as const) {
    const src = total(s),
      dst = src + 1;
    const nodes = [...constellation(s, 0), stations.TUM, stations.Sydney];
    const g = nodes.map((): number[] => []);
    for (const { a, b } of pairs(s, mesh)) {
      g[a].push(b);
      g[b].push(a);
    }
    for (let start = 0; start < src; start++) {
      const hops = nodes.map(() => Infinity),
        queue = [start];
      hops[start] = 0;
      for (const i of queue)
        for (const j of g[i])
          if (hops[j] === Infinity) {
            hops[j] = hops[i] + 1;
            queue.push(j);
          }
      g[src] = [start];
      for (let end = 0; end < src; end++) {
        g[dst] = [end];
        g[end].push(dst);
        const plan = disco(s, nodes, g, 0, mesh);
        g[end].pop();
        if (typeof plan === 'string') assert.fail(plan);
        assert.equal(plan.drop, '');
        assert.equal(plan.ids.length - 3, hops[end]);
        if (mesh === 'Thesis mesh' && start === 8 && end === 26)
          assert.deepEqual(plan.ids.slice(1, -1), [8, 46, 36, 26]);
      }
    }
  }
});

test('GCR target generation separates latitude placement, uncertainty, custom radii and June carry-over', () => {
  const reach = footprint(shell, 25);
  const generate = (p: Partial<Policy>) =>
    targets(shell, stations.TUM, stations.Cupertino, 25, { ...thesisPolicy, ...p }, true);
  const plain = generate({ placement: 'arc' });
  const adjusted = generate({ margin: 3, uncertainty: 40 });
  const june = generate({ placement: 'june' });
  assert.equal(plain.length, 11);
  for (const [i, c] of plain.entries())
    near(arc(stations.TUM, c.at), (arc(stations.TUM, stations.Cupertino) * (i + 1)) / 11);
  assert.ok(plain.some((c) => coordinates(c.at).latitude > 53.2));
  assert.ok(adjusted.slice(0, -1).every((c) => Math.abs(coordinates(c.at).latitude) <= 50.2000001));
  assert.ok(adjusted.slice(0, -1).every((c) => c.radius === reach * 0.8));
  near(adjusted.at(-1)!.radius, reach * 0.4);
  assert.ok(june[0].clipped && !june[9].clipped);
  near(june[9].radius, reach);
  const south = targets(
    shell,
    surface(-48, 11),
    surface(-37, -122),
    25,
    { ...thesisPolicy, placement: 'june' },
    true,
  );
  near(coordinates(south[0].at).latitude, -53.2);
  const via = [
    { latitude: 70, longitude: 45, km: 55 },
    { latitude: -2, longitude: -179, km: 45 },
  ];
  const manual = generate({ placement: 'manual', via });
  assert.equal(manual.length, 3);
  assert.deepEqual(manual[0].at, surface(70, 45));
  assert.equal(manual[1].radius, 45);
  assert.deepEqual(manual[2].at, stations.Cupertino);
  assert.ok(
    validatePolicy(shell, { ...thesisPolicy, placement: 'manual', via: [{ ...via[0], km: NaN }] }, true),
  );
  assert.ok(validatePolicy(shell, { ...thesisPolicy, margin: 55 }, true));
  assert.ok(validatePolicy(shell, { ...thesisPolicy, uncertainty: 51 }, false));
  assert.ok(validatePolicy(shell, { ...thesisPolicy, plane: 1, weight: 0 }, false));
});

// Small local graphs isolate relay decisions from orbital and link scheduling.
function relay(
  longitudes: number[],
  edges: number[][],
  access: number[],
  egress: number[],
  overrides: Partial<Policy> = {},
  trace = false,
) {
  const src = longitudes.length,
    dst = src + 1;
  const nodes = [...longitudes.map((lon) => surface(0, lon, R + 540)), surface(0, -45), surface(0, 0)];
  const graph = nodes.map((): number[] => []);
  for (const [a, b] of [...edges, ...access.map((i) => [i, src]), ...egress.map((i) => [i, dst])]) {
    graph[a].push(b);
    graph[b].push(a);
  }
  return geographic(
    { ...shell, slots: 1, planes: src, phase: 0 },
    nodes,
    graph,
    0,
    25,
    { ...thesisPolicy, ...overrides },
    trace,
  );
}

test('Algorithm 6 ranks by distance divided by status, while ingress and earlier targets stay independent', () => {
  const run = (weight: number) =>
    relay(
      [-44, -10, -15, -1],
      [
        [0, 1],
        [0, 2],
        [1, 3],
        [2, 3],
      ],
      [0],
      [3],
      {
        plane: 2,
        weight,
        placement: 'manual',
        via: [
          { latitude: 0, longitude: -44, km: 5 },
          { latitude: 0, longitude: -43, km: 200 },
        ],
      },
      true,
    );
  const normal = run(100),
    rerouted = run(50);
  assert.deepEqual(normal.ids, [4, 0, 1, 3, 5]);
  assert.deepEqual(rerouted.ids, [4, 0, 2, 3, 5]);
  assert.equal(rerouted.decisions[1].cleared, 2);
  assert.equal(rerouted.decisions[1].target, 2);
  near(rerouted.decisions[1].candidates![1].score, 20 * DEG * R);
  assert.ok(!rerouted.decisions[2].candidates!.some((c) => c.id === 0));
  const order = relay(
    [-44, -20, -1],
    [
      [0, 1],
      [1, 2],
    ],
    [0],
    [2],
    {
      placement: 'manual',
      via: [
        { latitude: 0, longitude: -20, km: 2 },
        { latitude: 0, longitude: -44, km: 2 },
      ],
    },
    true,
  );
  assert.equal(order.decisions[1].target, 0);
  assert.equal(order.decisions[2].target, 1);
  assert.match(order.drop, /neighbour/);
});

test('Delivery recovery starts only after coverage, respects the remaining budget and records a real branch', () => {
  const run = (p: Partial<Policy>) =>
    relay(
      [-42, -4, -1],
      [
        [0, 1],
        [1, 2],
      ],
      [0],
      [2],
      p,
    );
  assert.match(run({}).drop, /downlink/);
  const recovered = run({ recovery: 'flood', limit: 2 });
  assert.equal(recovered.drop, '');
  assert.deepEqual(recovered.ids, [3, 0, 1, 2, 4]);
  assert.equal(recovered.decisions.filter((d) => d.flood).length, 2);
  assert.equal(recovered.decisions.length, recovered.ids.length - 1);
  assert.match(run({ recovery: 'flood', limit: 1 }).drop, /limit/);
  const outward = relay(
    [-2, -12, -15, -1],
    [
      [0, 1],
      [1, 2],
      [2, 3],
    ],
    [0],
    [3],
    { recovery: 'flood' },
  );
  assert.match(outward.drop, /no downlink/);
  assert.equal(outward.decisions.length, outward.ids.length);
  const loop = relay(
    [-30, -20, -17],
    [
      [0, 1],
      [1, 2],
      [2, 0],
    ],
    [0],
    [],
  );
  assert.match(loop.drop, /loop/);
});

test('Ground failures are shared across routers but GCR cannot preflight a remote downlink', () => {
  const l = new Lab();
  l.load('Thesis Delta');
  l.setMode('Packet route');
  l.downlinks = 'none';
  const f = l.frame();
  for (const id of ['Distance', 'Hops', 'DisCoRoute'] as const) assert.match(l.plan(f, id).error, /offline/);
  for (const id of ['Greedy', 'Trace'] as const) {
    const p = l.plan(f, id);
    assert.ok(p.stops.length > 2 && p.drop && !p.error);
    assert.equal(p.decisions.length, p.stops.length);
  }
});

test('Views share a custom simulation. Live keeps its layers and leaves a paused packet intact', () => {
  const lab = new Lab();
  lab.load('Thesis Delta');
  lab.updateShell({ altitude: 546.5 });
  lab.time = 101;
  lab.setMode('Laser links');
  lab.settings.range = 5100;
  lab.layers.rings = true;
  const links = lab.frame().network;
  lab.setMode('Flight paths');
  lab.setMode('Packet route');
  assert.deepEqual(lab.frame().network, links);
  lab.packetProgress = 0.47;
  const path = lab.frame().route;
  lab.setMode('Live');
  lab.layers.earth = false;
  lab.setMode(lab.view);
  assert.ok(lab.layers.earth && lab.follow);
  assert.equal(lab.frame().route, path);
  assert.equal(lab.packetProgress, 0.47);
  lab.setMode('Laser links');
  assert.ok(lab.layers.rings);
  assert.equal(lab.time, 101);
  assert.equal(lab.shell.altitude, 546.5);
  assert.equal(lab.settings.range, 5100);
  lab.setMode('Live');
  assert.equal(lab.layers.earth, false);
});

test('Access direction follows the destination quadrant, while distance is to the first transit point', () => {
  const s = { ...shell, planes: 1, slots: 4, phase: 0 };
  // At t = 0 slot 0 is ascending and slot 2 is descending. The first
  // instruction is west of the station. The egress is to its north-east.
  const nodes = [-8, 20, -7, 30, 0].map((lon, i) => surface(0, lon, i < 4 ? R + 540 : R));
  nodes.push(surface(20, 40));
  const graph: number[][] = [[4], [], [4], [], [0, 2], []];
  const run = (access: Policy['access']) =>
    geographic(
      s,
      nodes,
      graph,
      0,
      25,
      {
        ...thesisPolicy,
        access,
        placement: 'manual',
        via: [{ latitude: 0, longitude: -7, km: 50 }],
      },
      true,
    );
  assert.equal(run('quadrant').ids[1], 0);
  assert.equal(run('either').ids[1], 2);
  assert.equal(run('descending').ids[1], 2);
  nodes[4] = surface(0, 175);
  nodes[5] = surface(10, -175);
  assert.equal(run('quadrant').ids[1], 0);
  graph[4] = [2];
  assert.match(run('quadrant').decisions[0].reason, /No ascending/);
});

test('DisCoRoute cannot replace an unavailable grid edge with a fifth-terminal link', () => {
  const lab = new Lab();
  lab.load('Thesis Delta');
  lab.setMode('Packet route');
  const f = lab.frame();
  const path = lab.plan(f, 'DisCoRoute');
  const [a, b] = path.stops.slice(1, 3).map((s) => s.id);
  const network = f.network.map((e) =>
    (e.a === a && e.b === b) || (e.a === b && e.b === a) ? { ...e, crossing: true } : e,
  );
  assert.match(lab.plan({ ...f, network }, 'DisCoRoute').drop, /unavailable/);
  assert.equal(lab.plan({ ...f, network }, 'Distance').km, lab.plan(f, 'Distance').km);
});
