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

import { latitudeLimit, type Policy } from './policy.ts';
export { defaultPolicy, type Policy } from './policy.ts';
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
  const bound = latitudeLimit(s) - (policy.placement === 'band' ? policy.margin : 0);
  const checkpoints: Checkpoint[] = [];
  if (trace && policy.placement === 'manual') {
    for (const { latitude, longitude, km } of policy.via)
      checkpoints.push({ at: surface(latitude, longitude), radius: km, destination: false, clipped: false });
  } else if (trace) {
    // The later simulator kept the smaller radius for all subsequent
    // targets. Preserve that experiment, keeping southern targets south.
    const june = policy.placement === 'june';
    let radius = coverage * (june ? 1.5 : policy.radius / 100);
    for (let i = 1; i <= policy.count; i++) {
      const p = interpolate(from, to, i / (policy.count + 1));
      const { latitude, longitude } = coordinates(p);
      const clipped = policy.placement !== 'arc' && Math.abs(latitude) > bound + 1e-10;
      const at = clipped ? surface(Math.sign(latitude) * bound, longitude) : p;
      if (june && clipped) radius = coverage;
      checkpoints.push({ at, clipped, radius, destination: false });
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

export type Candidate = { id: number; distance: number; weight: number; score: number };
export type Decision = {
  reason: string;
  target?: number;
  distance?: number;
  cleared?: number;
  candidates?: Candidate[];
  flood?: boolean;
};
export type Forwarding = { ids: number[]; decisions: Decision[]; drop: string; checkpoints: Checkpoint[] };

// Thesis section 4.3.5. Process copies in hop order. A relay accepts the first
// non-looping copy only, so a failed ground link cannot cause an exponential
// search. Return the first successful branch for playback.
function recover(nodes: Vec[], graph: number[][], path: Forwarding, budget: number, coverage: number) {
  const dst = nodes.length - 1,
    start = path.ids.at(-1)!;
  const target = path.checkpoints.length - 1,
    goal = path.checkpoints[target];
  const distance = (id: number) => arc(nodes[id], goal.at);
  const accepted = new Set<number>();
  const queue = [[start]];
  let limited = false;
  for (const branch of queue) {
    const id = branch.at(-1)!;
    if (accepted.has(id)) continue;
    // A cross-link to an earlier sender (other than the immediate
    // predecessor) means this copy would revisit a flooded neighbourhood.
    const visited = new Set(branch.slice(0, -2));
    if (graph[id].some((peer) => visited.has(peer))) continue;
    accepted.add(id);
    if (graph[id].includes(dst)) {
      for (const [i, relay] of branch.entries()) {
        path.decisions.push({
          target,
          distance: distance(relay),
          flood: true,
          reason:
            i === branch.length - 1
              ? 'Flood copy found an operational downlink.'
              : i === 0
                ? 'Downlink unavailable. Restricted flood reached ' +
                  accepted.size +
                  ' satellites. Following the first successful branch.'
                : 'Restricted flood. Forward a copy towards the egress area.',
        });
      }
      path.ids.push(...branch.slice(1), dst);
      return;
    }
    if (branch.length - 1 >= budget) {
      limited = true;
      continue;
    }
    const inside = reached(nodes[id], goal, coverage);
    const here = distance(id);
    for (const peer of graph[id]) {
      if (peer >= dst - 1 || accepted.has(peer)) continue;
      if (inside || distance(peer) < here) queue.push([...branch, peer]);
    }
  }
  path.drop =
    'Restricted flood ' +
    (limited ? 'reached the hop limit' : 'found no downlink') +
    ' after checking ' +
    accepted.size +
    ' satellites.';
  path.decisions.push({ target, flood: true, distance: distance(start), reason: path.drop });
}

function candidate(id: number, distance: number, weight = 1): Candidate {
  return { id, distance, weight, score: distance / weight };
}
const rank = (a: Candidate, b: Candidate) => a.score - b.score || a.id - b.id;

// Thesis Algorithms 2–7, single shell. Only the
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
  const quadrant = (angle >= 0 && angle < Math.PI / 2) || angle < -Math.PI / 2;
  const preferUp = policy.access === 'quadrant' ? quadrant : policy.access === 'ascending';
  const any = policy.access === 'either' || latitudeLimit(s) === 0;
  const direction = preferUp ? 'ascending' : 'descending';
  const preferred = any ? [] : graph[src].filter((i) => ascending(s, i, time) === preferUp);
  const candidates = (preferred.length ? preferred : graph[src])
    .map((id) => candidate(id, arc(nodes[id], checkpoints[0].at)))
    .sort(rank);
  const ids = [src, candidates[0].id];
  const decisions: Decision[] = [
    {
      target: 0,
      candidates,
      reason: any
        ? 'Closest visible satellite to the first target.'
        : preferred.length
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
    const distance = arc(nodes[id], target.at);
    const visit = { target: active, distance, cleared: active - start };
    const remaining = policy.limit - (ids.length - 2);
    if (target.destination && reached(nodes[id], target, coverage)) {
      if (graph[id].includes(dst)) {
        decisions.push({ ...visit, reason: prefix + 'Egress area covered and downlink available.' });
        ids.push(dst);
      } else if (policy.recovery === 'flood') {
        const first = decisions.length;
        recover(nodes, graph, path, remaining, coverage);
        decisions[first].cleared = visit.cleared;
        decisions[first].reason = prefix + decisions[first].reason;
      } else {
        path.drop = 'Egress area covered but the downlink is unavailable.';
        decisions.push({ ...visit, reason: prefix + path.drop });
      }
      return path;
    }
    const state = [previous, id, active].join('/');
    const ranked = graph[id]
      .filter((i) => i < src && i !== previous)
      .map((i) =>
        candidate(
          i,
          arc(nodes[i], target.at),
          Math.floor(i / s.slots) + 1 === policy.plane ? policy.weight / 100 : 1,
        ),
      )
      .sort(rank);
    // Repeating this directed edge and checkpoint in a snapshot is an exact loop.
    if (seen.has(state))
      path.drop =
        'Forwarding loop at ' + (target.destination ? 'the destination' : 'checkpoint ' + (active + 1)) + '.';
    else if (remaining <= 0) path.drop = 'Inter-satellite hop limit reached.';
    else if (!ranked.length) path.drop = 'No usable neighbour beyond the sender.';
    if (path.drop) {
      decisions.push({ ...visit, reason: prefix + path.drop, candidates: ranked });
      return path;
    }
    seen.add(state);
    decisions.push({
      ...visit,
      candidates: ranked,
      reason:
        prefix +
        (ranked.some((c) => c.weight < 1) ? 'Lowest weighted score, ' : 'Closest eligible neighbour, ') +
        Math.round(ranked[0].distance) +
        ' km from target.' +
        (ranked[0].distance > distance + 1e-7 ? ' This hop moves away.' : ''),
    });
    ids.push(ranked[0].id);
  }
}
