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
  surface,
  type Shell,
  type Vec,
} from './orbit.ts';

export const stations: Record<string, Vec> = {
  TUM: surface(48.26, 11.66),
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

export const meshes = ['Fixed offsets', 'Thesis mesh', 'Adaptive peers'] as const;
export type Mesh = (typeof meshes)[number];
export type Settings = {
  along: boolean;
  cross: boolean;
  range: number;
  cutoff: number;
  mesh: Mesh;
  fifth: boolean;
  interval: number;
  acquisition: number;
};
export const defaults: Settings = {
  along: true,
  cross: true,
  range: 5500,
  cutoff: 90,
  mesh: 'Fixed offsets',
  fifth: false,
  interval: 10,
  acquisition: 2,
};
export type Pair = { a: number; b: number; cross: boolean; crossing?: boolean };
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

export function pairs(s: Shell, mesh: Mesh = 'Fixed offsets'): Pair[] {
  const result: Pair[] = [];
  for (let p = 0; p < s.planes; p++) {
    const q = (p + 1) % s.planes;
    // Leave the counter-rotating Star seam open. Two planes share just one boundary.
    const adjacent = q > 0 || (s.family === 'Delta' && s.planes > 2);
    const shift = !adjacent ? 0 : mesh === 'Thesis mesh' ? (q === 0 ? s.phase : 0) : offset(s, p, q);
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
