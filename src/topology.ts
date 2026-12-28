import { DEG, R, ascending, constellation, type Shell, type Vec } from './orbit.ts';
import { links, pairs, type Link, type Pair, type Settings } from './network.ts';

export type Terminal = 'Next plane' | 'Previous plane' | 'Fifth laser';
export type Change = { id: number; terminal: Terminal; before?: number; after?: number; time: number };
export type Topology = { network: Link[]; changes: Change[]; pending: Pair[]; epoch: number; ready: number };

const key = (a: number, b: number) => Math.min(a, b) * 65536 + Math.max(a, b);
function squared(a: Vec, b: Vec) {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
}
function constraints(s: Shell, cfg: Settings) {
  const r = R + s.altitude;
  return {
    max2: Math.min(cfg.range ** 2, 4 * (r * r - R * R) - 1e-6),
    limit: r * Math.sin(cfg.cutoff * DEG),
  };
}

// Each boundary has a separate terminal on each side. Consider each satellite's
// two nearest eligible peers and resolve contention by shortest separation.
function adaptive(s: Shell, points: Vec[], cfg: Settings) {
  const { limit, max2 } = constraints(s, cfg);
  const result: Pair[] = [];
  const n = s.slots;
  const boundaries = s.family === 'Delta' && s.planes > 2 ? s.planes : s.planes - 1;
  for (let p = 0; p < boundaries; p++) {
    const q = (p + 1) % s.planes;
    const proposals: { a: number; b: number; d: number }[] = [];
    for (let a = p * n; a < (p + 1) * n; a++) {
      if (Math.abs(points[a][1]) > limit) continue;
      let first = -1,
        second = -1,
        d1 = Infinity,
        d2 = Infinity;
      for (let b = q * n; b < (q + 1) * n; b++) {
        if (Math.abs(points[b][1]) > limit) continue;
        const d = squared(points[a], points[b]);
        if (d > max2 || d < 1e-10) continue;
        if (d < d1) {
          d2 = d1;
          second = first;
          d1 = d;
          first = b;
        } else if (d < d2) {
          d2 = d;
          second = b;
        }
      }
      if (first >= 0) proposals.push({ a, b: first, d: d1 });
      if (second >= 0) proposals.push({ a, b: second, d: d2 });
    }
    const used = new Set<number>();
    proposals.sort((a, b) => a.d - b.d || a.a - b.a || a.b - b.b);
    for (const { a, b } of proposals) {
      if (used.has(a) || used.has(b)) continue;
      result.push({ a, b, cross: true });
      used.add(a);
      used.add(b);
    }
  }
  return result;
}

// Handley-inspired extra terminal. Search by X and prune once a candidate
// cannot improve the current distance. Only reciprocal choices are connected.
function crossings(s: Shell, points: Vec[], cfg: Settings, time: number, base: Pair[]) {
  if (s.planes < 2 || s.inclination === 0 || s.inclination === 180) return [];
  const { limit, max2 } = constraints(s, cfg);
  const occupied = new Set(base.map((e) => key(e.a, e.b)));
  const up = points.map((_, id) => ascending(s, id, time));
  const order = points
    .map((_, id) => id)
    .filter((i) => Math.abs(points[i][1]) <= limit)
    .sort((a, b) => points[a][0] - points[b][0] || a - b);
  const nearest = new Int32Array(points.length).fill(-1);
  for (let i = 0; i < order.length; i++) {
    const a = order[i],
      p = points[a];
    let best = max2;
    for (const sign of [-1, 1]) {
      for (let j = i + sign; j >= 0 && j < order.length; j += sign) {
        const b = order[j];
        if ((p[0] - points[b][0]) ** 2 > best) break;
        if (up[a] === up[b] || Math.floor(a / s.slots) === Math.floor(b / s.slots)) continue;
        const d = squared(p, points[b]);
        if (d < 1e-10 || d > best || occupied.has(key(a, b))) continue;
        if (d === best && nearest[a] !== -1 && nearest[a] < b) continue;
        nearest[a] = b;
        best = d;
      }
    }
  }
  const result: Pair[] = [];
  nearest.forEach((b, a) => {
    if (a < b && nearest[b] === a) result.push({ a, b, cross: true, crossing: true });
  });
  return result;
}

function allowed(s: Shell, edge: Pair, cfg: Settings, time: number) {
  if (!edge.cross) return true;
  if (edge.crossing) return ascending(s, edge.a, time) !== ascending(s, edge.b, time);
  return (
    cfg.mesh !== 'Thesis mesh' ||
    s.family !== 'Star' ||
    ascending(s, edge.a, time) === ascending(s, edge.b, time)
  );
}

type Plan = { edges: Pair[]; ports: Map<number, number> };
const names: Terminal[] = ['Next plane', 'Previous plane', 'Fifth laser'];
function assignments(s: Shell, cfg: Settings, time: number, base: Pair[]): Plan {
  const points = constellation(s, time);
  const candidates =
    cfg.mesh === 'Adaptive peers' && cfg.cross
      ? [...base.filter((p) => !p.cross), ...adaptive(s, points, cfg)]
      : base;
  const edges: Pair[] = links(points, candidates, cfg).filter((e) => allowed(s, e, cfg, time));
  if (cfg.fifth) edges.push(...crossings(s, points, cfg, time, edges));
  const ports = new Map<number, number>();
  for (const e of edges) {
    if (!e.cross) continue;
    ports.set(3 * e.a + (e.crossing ? 2 : 0), e.b);
    ports.set(3 * e.b + (e.crossing ? 2 : 1), e.a);
  }
  return { edges, ports };
}

// Plans depend on simulation time, never on frame rate or scrub history.
// The preceding plan is enough because acquisition is shorter than one interval.
export class Scheduler {
  private config = '';
  private base: Pair[] = [];
  private plans = new Map<number, Plan>();

  at(s: Shell, settings: Settings, t: number, points = constellation(s, t)): Topology {
    const cfg =
      settings.mesh === 'Thesis mesh' && s.family === 'Star'
        ? { ...settings, cutoff: Math.min(70, settings.cutoff) }
        : settings;
    const signature = JSON.stringify([s, cfg]);
    if (this.config !== signature) {
      this.base = pairs(s, cfg.mesh);
      this.plans.clear();
      this.config = signature;
    }
    const epoch = Math.floor(t / cfg.interval) * cfg.interval;
    const get = (time: number) => {
      let plan = this.plans.get(time);
      if (!plan) {
        plan = assignments(s, cfg, time, this.base);
        if (this.plans.size >= 5) this.plans.delete(this.plans.keys().next().value!);
        this.plans.set(time, plan);
      }
      return plan;
    };
    const previous = get(Math.max(0, epoch - cfg.interval)),
      current = get(epoch);
    const changes: Change[] = [];
    for (const port of new Set([...previous.ports.keys(), ...current.ports.keys()])) {
      const before = previous.ports.get(port),
        after = current.ports.get(port);
      if (before !== after)
        changes.push({ id: Math.floor(port / 3), terminal: names[port % 3], before, after, time: epoch });
    }
    const ready = epoch + cfg.acquisition;
    const pending: Pair[] = [];
    const network = links(points, current.edges, { ...cfg, cross: cfg.cross || cfg.fifth }).filter((e) => {
      if (!allowed(s, e, cfg, t)) return false;
      if (t < ready && e.cross && previous.ports.get(e.a * 3 + (e.crossing ? 2 : 0)) !== e.b) {
        pending.push(e);
        return false;
      }
      return true;
    });
    return { network, changes, pending, epoch, ready };
  }

  next(s: Shell, cfg: Settings, time: number, selected: number) {
    const epoch = Math.floor(time / cfg.interval) * cfg.interval;
    let other: Change | undefined, single: Change | undefined;
    for (let i = 1; i <= 12; i++) {
      const changes = this.at(s, cfg, epoch + i * cfg.interval).changes;
      for (const change of changes) {
        if (change.before !== undefined && change.after !== undefined) {
          if (change.id === selected) return change;
          other ??= change;
        }
        single ??= change;
      }
      if (other && i >= 4) break;
    }
    return other ?? single;
  }
}
