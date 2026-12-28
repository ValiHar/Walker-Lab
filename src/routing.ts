import { difference, length, mix, satelliteName, type Shell, type Vec } from './orbit.ts';
import { canSee, stations, type Link, type Mesh } from './network.ts';
import {
  geographic,
  defaultPolicy,
  type Checkpoint,
  type Decision,
  type Forwarding,
  type Policy,
} from './geographic.ts';
import { validatePolicy, type Downlinks } from './policy.ts';
import { disco } from './discoroute.ts';

export const C = 299792.458;
export const algorithms = {
  Distance: 'Dijkstra · shortest distance',
  Hops: 'BFS · fewest hops',
  Greedy: 'GCR · Greedy',
  Trace: 'GCR · Trace',
  DisCoRoute: 'DisCoRoute',
};
export type Algorithm = keyof typeof algorithms;
export type Stop = { id: number; name: string; at: Vec; km: number };
export type Route = {
  stops: Stop[];
  km: number;
  ms: number;
  error: string;
  drop: string;
  decisions: Decision[];
  checkpoints: Checkpoint[];
};

function topological(nodes: Vec[], graph: number[][], bfs: boolean): Forwarding | string {
  const src = nodes.length - 2,
    dst = src + 1;
  const prev = nodes.map(() => -1),
    cost = nodes.map(() => Infinity);
  cost[src] = 0;
  if (bfs) {
    const queue = [src];
    for (let i = 0; i < queue.length && prev[dst] === -1; i++) {
      const v = queue[i];
      for (const u of graph[v]) {
        if (cost[u] !== Infinity) continue;
        prev[u] = v;
        cost[u] = cost[v] + 1;
        queue.push(u);
      }
    }
  } else {
    const frontier = new Set([src]);
    while (frontier.size) {
      let v = -1;
      for (const i of frontier) if (v < 0 || cost[i] < cost[v]) v = i;
      frontier.delete(v);
      if (v === dst) break;
      for (const i of graph[v]) {
        const next = cost[v] + length(difference(nodes[i], nodes[v]));
        if (next < cost[i]) {
          cost[i] = next;
          prev[i] = v;
          frontier.add(i);
        }
      }
    }
  }
  if (prev[dst] < 0)
    return 'The network has no path between these stations. Try more laser links or increase their range.';
  const ids: number[] = [];
  for (let i = dst; i >= 0; i = prev[i]) ids.push(i);
  ids.reverse();
  const decisions = ids.slice(0, -1).map((id) => ({
    reason: bfs
      ? 'Breadth-first search. ' + (cost[dst] - cost[id]) + ' links remaining on a minimum-hop path.'
      : 'Dijkstra. ' +
        Math.round(cost[dst] - cost[id]).toLocaleString('en-US') +
        ' km remaining on the shortest path.',
  }));
  return { ids, decisions, checkpoints: [], drop: '' };
}

// All policies receive the same live links and access mask at departure.
export function route(
  s: Shell,
  points: Vec[],
  network: Link[],
  from: string,
  to: string,
  algorithm: Algorithm,
  elevation: number,
  time = 0,
  policy: Policy = defaultPolicy,
  mesh: Mesh = 'Fixed offsets',
  downlinks: Downlinks = 'all',
): Route {
  const src = points.length,
    dst = src + 1;
  const nodes = [...points, stations[from], stations[to]];
  const graph = nodes.map((): number[] => []);
  for (const { a, b, crossing } of network) {
    // A fifth terminal can temporarily connect a grid pair whose reserved
    // link is down. It is not a valid DisCoRoute grid edge.
    if (crossing && algorithm === 'DisCoRoute') continue;
    graph[a].push(b);
    graph[b].push(a);
  }
  const fail = (error: string): Route => ({
    stops: [],
    km: 0,
    ms: 0,
    error,
    decisions: [],
    checkpoints: [],
    drop: '',
  });
  const local = algorithm === 'Greedy' || algorithm === 'Trace';
  if (local) {
    const invalid = validatePolicy(s, policy, algorithm === 'Trace');
    if (invalid) return fail(invalid);
  }
  for (const city of [src, dst]) {
    const visible: number[] = [];
    for (let i = 0; i < src; i++) {
      if (canSee(nodes[city], nodes[i], elevation)) visible.push(i);
    }
    if (city === dst && downlinks === 'none') visible.length = 0;
    if (city === dst && downlinks === 'nearest' && visible.length > 1) {
      const km = (i: number) => length(difference(nodes[dst], nodes[i]));
      visible.splice(
        0,
        visible.length,
        visible.reduce((a, b) => (km(a) <= km(b) ? a : b)),
      );
    }
    // A GCR ingress only knows its own access links. Any delivery failure
    // must emerge at a relay, even if the egress has no active downlink.
    if (!visible.length && !(local && city === dst))
      return fail(
        city === dst && downlinks === 'none'
          ? 'All downlinks are offline at ' + to + '.'
          : 'No satellite above ' +
              elevation +
              '° at ' +
              (city === src ? from : to) +
              '. Advance the orbit or lower the elevation mask.',
      );
    for (const i of visible) {
      graph[city].push(i);
      graph[i].push(city);
    }
  }
  const result = local
    ? geographic(s, nodes, graph, time, elevation, policy, algorithm === 'Trace')
    : algorithm === 'DisCoRoute'
      ? disco(s, nodes, graph, time, mesh)
      : topological(nodes, graph, algorithm === 'Hops');
  if (typeof result === 'string') return fail(result);
  let km = 0;
  const stops = result.ids.map((id, i) => {
    if (i > 0) km += length(difference(nodes[id], nodes[result.ids[i - 1]]));
    const name = id === src ? from : id === dst ? to : satelliteName(s, id);
    return { id, name, at: nodes[id], km };
  });
  return {
    stops,
    km,
    ms: (1000 * km) / C,
    error: '',
    drop: result.drop,
    decisions: result.decisions,
    checkpoints: result.checkpoints,
  };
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
