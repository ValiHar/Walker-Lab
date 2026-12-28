import { ascending, coordinates, difference, length, type Shell, type Vec } from './orbit.ts';
import { pairs, type Mesh } from './network.ts';
import type { Forwarding } from './geographic.ts';

const mod = (n: number, m: number) => ((n % m) + m) % m;

// Stock, Fraire & Hermanns (2022), Algorithms 3 and 4. Use the actual fixed
// slot shift at each boundary, including the wrap, to build grid coordinates.
export function disco(
  s: Shell,
  nodes: Vec[],
  graph: number[][],
  time: number,
  mesh: Mesh,
): Forwarding | string {
  if (s.family !== 'Delta' || s.planes < 3 || s.slots < 2 || mesh === 'Adaptive peers')
    return 'DisCoRoute requires a fixed Delta grid with at least three planes and two slots. Choose Fixed offsets or Thesis mesh.';
  const src = nodes.length - 2,
    dst = src + 1;
  const nearest = (city: number) =>
    graph[city].reduce((best, i) =>
      length(difference(nodes[city], nodes[i])) < length(difference(nodes[city], nodes[best])) ? i : best,
    );
  const a = nearest(src),
    b = nearest(dst);
  const next: number[] = [],
    prev: number[] = [];
  for (const e of pairs(s, mesh))
    if (e.cross) {
      next[e.a] = e.b;
      prev[e.b] = e.a;
    }
  const plane = (id: number) => Math.floor(id / s.slots);
  const vertical = (id: number, sign: number) => plane(id) * s.slots + mod(id + sign, s.slots);

  // Enumerate the two horizontal directions. Any longer horizontal run
  // than the incumbent total hop count cannot improve the solution.
  let h = 0,
    v = 0,
    best = Infinity;
  for (const sign of [1, -1]) {
    let id = a;
    for (let i = 0; i < best; i++) {
      if (plane(id) === plane(b)) {
        let delta = mod(b - id, s.slots);
        if (delta > s.slots / 2) delta -= s.slots;
        if (i + Math.abs(delta) < best) {
          best = i + Math.abs(delta);
          h = i * sign;
          v = delta;
        }
      }
      id = sign > 0 ? next[id] : prev[id];
    }
  }
  const horizontal = (id: number, sign: number) => (sign > 0 ? next[id] : prev[id]);
  const same = ascending(s, a, time) === ascending(s, b, time);
  const first = same ? horizontal : vertical;
  const middle = same ? vertical : horizontal;
  const n = same ? h : v,
    m = same ? v : h;
  const lat = (id: number) => coordinates(nodes[id]).latitude;
  const left = [a],
    right = [b];
  for (let i = 0; i < Math.abs(n); i++) {
    const x = left.at(-1)!,
      y = right.at(-1)!;
    const u = first(x, Math.sign(n)),
      w = first(y, -Math.sign(n));
    const r1 = Math.abs(lat(x) + lat(u)),
      r2 = Math.abs(lat(y) + lat(w));
    if (same ? r1 >= r2 : r1 < r2) left.push(u);
    else right.push(w);
  }
  for (let i = 0; i < Math.abs(m); i++) left.push(middle(left.at(-1)!, Math.sign(m)));
  if (left.at(-1) !== right.at(-1)!) return 'The two partial grid paths could not meet.';
  right.pop();
  const ids = [src, ...left, ...right.reverse(), dst];
  const path: Forwarding = { ids: [src], decisions: [], drop: '', checkpoints: [] };
  for (let i = 0; i < ids.length - 1; i++) {
    const current = ids[i],
      hop = ids[i + 1];
    if (!graph[current].includes(hop)) {
      path.drop = 'Required grid link unavailable. DisCoRoute has no local repair.';
      path.decisions.push({ reason: path.drop });
      break;
    }
    const reason =
      current === src
        ? 'Nearest visible access satellites. ' +
          Math.abs(h) +
          ' across planes and ' +
          Math.abs(v) +
          ' along.'
        : hop === dst
          ? 'Selected egress satellite.'
          : same
            ? 'Same flight direction. Place cross-plane steps at the higher-latitude ends.'
            : 'Opposite directions. Group cross-plane steps near the turning latitude.';
    path.decisions.push({ reason });
    path.ids.push(hop);
  }
  return path;
}
