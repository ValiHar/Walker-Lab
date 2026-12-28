import {
  DEG,
  R,
  TAU,
  anomaly,
  difference,
  dot,
  length,
  mix,
  planeAt,
  satelliteName,
  surface,
  type Shell,
  type Vec,
} from './orbit.ts';

export const stations: Record<string, Vec> = {
  Munich: surface(48.137, 11.576),
  Sydney: surface(-33.87, 151.21),
  Santiago: surface(-33.45, -70.67),
  Cupertino: surface(37.32, -122.03),
  Reykjavík: surface(64.15, -21.94),
  Tokyo: surface(35.68, 139.69),
  Nairobi: surface(-1.29, 36.82),
  Singapore: surface(1.35, 103.82),
  'New York': surface(40.71, -74.01),
  'Cape Town': surface(-33.92, 18.42),
  London: surface(51.5, -0.13),
  Honolulu: surface(21.31, -157.86),
};

export type Settings = { along: boolean; cross: boolean; range: number; cutoff: number };
export const defaults: Settings = { along: true, cross: true, range: 5500, cutoff: 90 };
export type Pair = { a: number; b: number; cross: boolean };
export type Link = Pair & { km: number };

// Choose a fixed bijection between adjacent planes. Maximizing the mean dot product
// minimizes mean squared separation. Two quadrature samples integrate it exactly.
function offset(s: Shell, p: number, q: number) {
  const x = planeAt(s, p, 0),
    y = planeAt(s, q, 0);
  const a = anomaly(s, p, 0, 0);
  let best = -Infinity,
    slot = 0;
  for (let k = 0; k < s.slots; k++) {
    const b = anomaly(s, q, k, 0);
    const score = dot(x(a), y(b)) + dot(x(a + TAU / 4), y(b + TAU / 4));
    if (score > best) {
      best = score;
      slot = k;
    }
  }
  return slot;
}

export function pairs(s: Shell): Pair[] {
  const result: Pair[] = [];
  for (let p = 0; p < s.planes; p++) {
    const q = (p + 1) % s.planes;
    // Leave the counter-rotating Star seam open. Two planes share just one boundary.
    const adjacent = q > 0 || (s.family === 'Delta' && s.planes > 2);
    const shift = adjacent ? offset(s, p, q) : 0;
    for (let k = 0; k < s.slots; k++) {
      const a = p * s.slots + k;
      if (s.slots > 2 || (s.slots === 2 && k === 0))
        result.push({ a, b: p * s.slots + ((k + 1) % s.slots), cross: false });
      if (adjacent) result.push({ a, b: q * s.slots + ((k + shift) % s.slots), cross: true });
    }
  }
  return result;
}

export function links(points: Vec[], candidates: Pair[], settings: Settings): Link[] {
  const limit = Math.sin(settings.cutoff * DEG) * length(points[0]);
  const result: Link[] = [];
  for (const pair of candidates) {
    const a = points[pair.a],
      b = points[pair.b];
    if (pair.cross ? !settings.cross || Math.max(Math.abs(a[1]), Math.abs(b[1])) > limit : !settings.along)
      continue;
    // The closest point on an equal-radius chord is its midpoint.
    const km = length(difference(a, b));
    if (km > settings.range || km < 1e-6 || length(mix(a, b, 0.5)) <= R) continue;
    result.push({ ...pair, km });
  }
  return result;
}

export function canSee(ground: Vec, point: Vec, elevation: number) {
  const ray = difference(point, ground);
  return dot(ground, ray) >= R * length(ray) * Math.sin(elevation * DEG);
}

export const C = 299792.458; // km/s in vacuum
export type Stop = { id: number; name: string; at: Vec; km: number };
export type Route = { stops: Stop[]; km: number; ms: number; error: string };
export type Metric = 'Distance' | 'Hops';

// Include the ground stations as source and sink so the choice of access satellite
// participates in the optimization. The graph stays fixed while one packet travels.
export function route(
  s: Shell,
  points: Vec[],
  network: Link[],
  from: string,
  to: string,
  metric: Metric,
  elevation: number,
): Route {
  const src = points.length,
    dst = src + 1;
  const nodes = [...points, stations[from], stations[to]];
  const graph = nodes.map((): number[] => []);
  for (const { a, b } of network) {
    graph[a].push(b);
    graph[b].push(a);
  }
  for (let i = 0; i < points.length; i++) {
    if (canSee(nodes[src], points[i], elevation)) graph[src].push(i);
    if (canSee(nodes[dst], points[i], elevation)) graph[dst].push(i);
  }
  const fail = (error: string): Route => ({ stops: [], km: 0, ms: 0, error });
  for (const city of [src, dst]) {
    if (!graph[city].length)
      return fail(
        'No satellite above ' +
          elevation +
          '° at ' +
          (city === src ? from : to) +
          '. Advance the orbit or lower the elevation mask.',
      );
    for (const i of graph[city]) graph[i].push(city);
  }

  const costs = nodes.map(() => Infinity),
    prev = nodes.map(() => -1);
  costs[src] = 0;
  const pending = new Set([src]);
  while (pending.size) {
    let v = -1;
    for (const i of pending) if (v < 0 || costs[i] < costs[v]) v = i;
    pending.delete(v);
    if (v === dst) break;
    for (const i of graph[v]) {
      const distance = metric === 'Hops' ? 1 : length(difference(nodes[v], nodes[i]));
      if (costs[v] + distance < costs[i]) {
        costs[i] = costs[v] + distance;
        prev[i] = v;
        pending.add(i);
      }
    }
  }
  if (prev[dst] < 0)
    return fail(
      'The network has no path between these stations. Try more laser links or increase their range.',
    );
  const ids: number[] = [];
  for (let i = dst; i >= 0; i = prev[i]) ids.unshift(i);
  let km = 0;
  const stops = ids.map((id, i) => {
    if (i > 0) km += length(difference(nodes[id], nodes[ids[i - 1]]));
    const name = id === src ? from : id === dst ? to : satelliteName(s, id);
    return { id, name, at: nodes[id], km };
  });
  return { stops, km, ms: (1000 * km) / C, error: '' };
}

export function packetAt(path: Route, progress: number) {
  const km = Math.min(1, Math.max(0, progress)) * path.km;
  const stops = path.stops;
  let hop = 1;
  while (hop < stops.length - 1 && stops[hop].km <= km + 1e-8) hop++;
  const a = stops[hop - 1],
    b = stops[hop];
  return { hop, a, b, at: mix(a.at, b.at, Math.max(0, (km - a.km) / (b.km - a.km))) };
}
