import {
  DEG,
  R,
  ascending,
  coordinates,
  dot,
  length,
  scale,
  surface,
  type Shell,
  type Vec,
} from './orbit.ts';

export type Policy = { count: number; radius: number; uncertainty: number; limit: number };
export const defaultPolicy: Policy = { count: 10, radius: 150, uncertainty: 0, limit: 64 };
export type Checkpoint = { at: Vec; radius: number; destination: boolean; clipped: boolean };
const clamp = (x: number) => Math.min(1, Math.max(-1, x));
export function arc(a: Vec, b: Vec) {
  return R * Math.acos(clamp(dot(a, b) / (length(a) * length(b))));
}

export function footprint(s: Shell, elevation: number) {
  const e = elevation * DEG;
  return R * (Math.acos((R * Math.cos(e)) / (R + s.altitude)) - e);
}

// Spherical interpolation in an orthonormal basis. At antipodes any
// great circle works, so choose a deterministic perpendicular.
export function interpolate(a: Vec, b: Vec, t: number) {
  const u = scale(a, 1 / length(a)),
    v = scale(b, 1 / length(b));
  const cosine = clamp(dot(u, v)),
    angle = Math.acos(cosine);
  if (cosine > 1 - 1e-14) return scale(a, R / length(a));
  const axis: Vec = cosine < -1 + 1e-14 ? (Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]) : v;
  const projection = dot(u, axis);
  const tangent = axis.map((x, i) => x - u[i] * projection) as Vec;
  const cosineWeight = R * Math.cos(angle * t),
    sineWeight = (R * Math.sin(angle * t)) / length(tangent);
  return u.map((x, i) => x * cosineWeight + tangent[i] * sineWeight) as Vec;
}

export function targets(s: Shell, from: Vec, to: Vec, elevation: number, policy: Policy, trace: boolean) {
  const coverage = footprint(s, elevation);
  const bound = Math.min(s.inclination, 180 - s.inclination);
  const checkpoints: Checkpoint[] = [];
  if (trace) {
    for (let i = 1; i <= policy.count; i++) {
      const p = interpolate(from, to, i / (policy.count + 1));
      const { latitude, longitude } = coordinates(p);
      const clipped = Math.abs(latitude) > bound;
      const at = clipped ? surface(Math.sign(latitude) * bound, longitude) : p;
      checkpoints.push({ at, clipped, radius: (coverage * policy.radius) / 100, destination: false });
    }
  }
  checkpoints.push({
    at: to,
    clipped: false,
    radius: (coverage * policy.uncertainty) / 100,
    destination: true,
  });
  return checkpoints;
}

export function reached(point: Vec, checkpoint: Checkpoint, coverage: number) {
  const distance = arc(point, checkpoint.at);
  return checkpoint.destination
    ? distance + checkpoint.radius <= coverage + 1e-7
    : distance <= checkpoint.radius + 1e-7;
}

export type Decision = { reason: string; target?: number; candidates?: { id: number; distance: number }[] };
export type Forwarding = { ids: number[]; decisions: Decision[]; drop: string; checkpoints: Checkpoint[] };

// Thesis Algorithms 2–6, single shell and equal status weights. Only the
// forwarding satellite's live neighbours enter a local forwarding decision.
export function geographic(
  s: Shell,
  nodes: Vec[],
  graph: number[][],
  time: number,
  elevation: number,
  policy: Policy,
  trace: boolean,
): Forwarding {
  const src = nodes.length - 2,
    dst = src + 1;
  const checkpoints = targets(s, nodes[src], nodes[dst], elevation, policy, trace);
  const coverage = footprint(s, elevation);
  const origin = coordinates(nodes[src]),
    end = coordinates(nodes[dst]);
  const dx = ((end.longitude - origin.longitude + 540) % 360) - 180;
  const angle = Math.atan2(end.latitude - origin.latitude, dx);
  const preferUp = (angle >= 0 && angle < Math.PI / 2) || angle < -Math.PI / 2;
  const direction = preferUp ? 'ascending' : 'descending';
  const preferred = graph[src].filter((i) => ascending(s, i, time) === preferUp);
  const candidates = (preferred.length ? preferred : graph[src])
    .map((id) => ({ id, distance: arc(nodes[id], checkpoints[0].at) }))
    .sort((a, b) => a.distance - b.distance || a.id - b.id);
  const ids = [src, candidates[0].id];
  const decisions: Decision[] = [
    {
      target: 0,
      candidates,
      reason: preferred.length
        ? 'Nearest ' + direction + ' access to the first target.'
        : 'No ' + direction + ' access. Using the nearest other track.',
    },
  ];
  const path: Forwarding = { ids, decisions, drop: '', checkpoints };
  const seen = new Set<string>();
  let active = 0;
  while (true) {
    const id = ids.at(-1)!,
      previous = ids.at(-2)!;
    const start = active;
    while (active < checkpoints.length - 1 && reached(nodes[id], checkpoints[active], coverage)) active++;
    const target = checkpoints[active];
    const prefix =
      active > start
        ? 'Cleared ' + (active - start) + ' checkpoint' + (active - start === 1 ? '' : 's') + '. '
        : '';
    if (target.destination && reached(nodes[id], target, coverage) && graph[id].includes(dst)) {
      decisions.push({ target: active, reason: prefix + 'Egress area covered and downlink available.' });
      ids.push(dst);
      return path;
    }
    const state = [previous, id, active].join('/');
    const ranked = graph[id]
      .filter((i) => i < src && i !== previous)
      .map((i) => ({ id: i, distance: arc(nodes[i], target.at) }))
      .sort((a, b) => a.distance - b.distance || a.id - b.id);
    // Repeating this directed edge and checkpoint in a snapshot is an exact loop.
    if (seen.has(state))
      path.drop =
        'Forwarding loop at ' + (target.destination ? 'the destination' : 'checkpoint ' + (active + 1)) + '.';
    else if (ids.length - 2 >= policy.limit) path.drop = 'Inter-satellite hop limit reached.';
    else if (!ranked.length) path.drop = 'No usable neighbour beyond the sender.';
    if (path.drop) {
      decisions.push({ target: active, reason: path.drop, candidates: ranked });
      return path;
    }
    seen.add(state);
    decisions.push({
      target: active,
      candidates: ranked,
      reason: prefix + 'Closest eligible neighbour, ' + Math.round(ranked[0].distance) + ' km from target.',
    });
    ids.push(ranked[0].id);
  }
}
