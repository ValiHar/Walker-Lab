import { eciToEcf, gstime, json2satrec, propagate, twoline2satrec, type SatRec } from 'satellite.js';
import { DEG, R, TAU, length, scale, type Vec } from './orbit.ts';

// GP JSON preserves six-digit catalog IDs. Classic TLE input also accepts
// optional name lines. No catalogue or user file is bundled into the site.
export type Element = { name: string; id: string; epoch: number; rec: SatRec };
export type Body = Element & {
  point: Vec;
  alt: number;
  inc: number;
  node: number;
  period: number;
  plane: number;
  shell: number;
};
export type Plane = { members: Body[]; node: number };
export type Band = {
  members: Body[];
  planes: Plane[];
  alt: number;
  inc: number;
  spread: number;
  typical: number;
  core: number;
  pattern: string;
};
export type Catalogue = {
  bodies: Body[];
  bands: Band[];
  rejected: number;
  medianEpoch: number;
  inferredAt: number;
};
const mod = (a: number, b: number) => ((a % b) + b) % b;
const earth72 = 6378.135;
const median = (values: number[]) => {
  const list = values.sort((a, b) => a - b);
  return (list[Math.floor(list.length / 2)] + list[Math.floor((list.length - 1) / 2)]) / 2;
};

export function parseElements(raw: string) {
  const records = new Map<string, Element>();
  let count = 0;
  function add(name: string, rec: SatRec) {
    const epoch = (rec.jdsatepoch - 2440587.5) * 86400000;
    if (
      !Number.isFinite(epoch) ||
      !(rec.no > 0) ||
      !(rec.ecco >= 0 && rec.ecco < 1) ||
      !Number.isFinite(rec.inclo) ||
      !Number.isFinite(rec.nodeo)
    )
      return;
    const id = String(rec.satnum).trim();
    if (!/^[A-Z]?\d{1,9}$/.test(id)) return;
    if ((records.get(id)?.epoch ?? -Infinity) < epoch)
      records.set(id, {
        rec,
        id,
        epoch,
        name: String(name || 'NORAD ' + id)
          .trim()
          .slice(0, 100),
      });
  }
  if (raw.trimStart().startsWith('[')) {
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) throw Error('Expected a GP JSON array.');
    for (const entry of list) {
      count++;
      try {
        add(entry.OBJECT_NAME, json2satrec(entry));
      } catch {
        continue;
      }
    }
  } else {
    const lines = raw.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('#'));
    let name = '';
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line.startsWith('1 ')) {
        name = line.replace(/^0 /, '').trim();
        continue;
      }
      count++;
      const second = lines[i + 1];
      if (
        !second?.startsWith('2 ') ||
        line.length < 68 ||
        second.length < 68 ||
        line.slice(2, 7) !== second.slice(2, 7)
      )
        continue;
      try {
        add(name, twoline2satrec(line, second));
      } catch {
        continue;
      }
      i++;
      name = '';
    }
  }
  if (!records.size)
    throw Error('No usable orbital elements. Expected a TLE catalogue or CelesTrak GP JSON.');
  return { elements: [...records.values()], count };
}

function sample(rec: SatRec, date: Date, rotation: number) {
  const state = propagate(rec, date);
  if (!state) return;
  const { x, y, z } = eciToEcf(state.position, rotation);
  const point: Vec = [x, z, -y];
  if (!Number.isFinite(length(point)) || length(point) < R) return;
  return { point, mean: state.meanElements };
}

function splitPlanes(members: Body[], width: number) {
  const ordered = [...members].sort((a, b) => a.node - b.node);
  let split = 0,
    gap = -1;
  for (let i = 0; i < ordered.length; i++) {
    const step = (i + 1 === ordered.length ? ordered[0].node + 360 : ordered[i + 1].node) - ordered[i].node;
    if (step > gap) {
      split = (i + 1) % ordered.length;
      gap = step;
    }
  }
  // Start after the widest empty arc, keeping 359° and 1° together.
  const planes: Plane[] = [];
  let start = -Infinity;
  for (let n = 0; n < ordered.length; n++) {
    const item = ordered[(split + n) % ordered.length];
    const x = item.node + (n + split >= ordered.length ? 360 : 0);
    if (x - start > width) {
      planes.push({ members: [], node: x });
      start = x;
    }
    const p = planes.at(-1)!;
    p.members.push(item);
    p.node += (x - p.node) / p.members.length;
    item.plane = planes.length - 1;
  }
  for (const p of planes) p.node = mod(p.node, 360);
  return { planes, spread: 360 - gap };
}

export function infer(bodies: Body[], sensitivity = 1) {
  // Seed with the densest bins, so isolated transfer orbits have little
  // leverage on an operational band. Cutoffs describe similarity, not intent.
  const buckets = new Map<string, Body[]>();
  for (const b of bodies) {
    const high = b.alt > 4000;
    const k = Math.round(b.inc / (high ? 4 : 0.3)) + '/' + Math.round(b.alt / (high ? 200 : 25));
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k)!.push(b);
  }
  const groups: { members: Body[]; inc: number; alt: number }[] = [];
  for (const entries of [...buckets.values()].sort((a, b) => b.length - a.length)) {
    for (const b of entries) {
      const high = b.alt > 4000;
      const di = (high ? 5 : 0.42) * sensitivity,
        dh = (high ? 300 : 40) * sensitivity;
      let group = groups.find((g) => Math.abs(b.alt - g.alt) <= dh && Math.abs(b.inc - g.inc) <= di);
      if (!group) {
        group = { members: [], inc: b.inc, alt: b.alt };
        groups.push(group);
      }
      group.members.push(b);
      group.inc += (b.inc - group.inc) / group.members.length;
      group.alt += (b.alt - group.alt) / group.members.length;
    }
  }
  return groups
    .sort((a, b) => b.members.length - a.members.length)
    .map((g, index): Band => {
      g.members.forEach((b) => (b.shell = index));
      const { planes, spread } = splitPlanes(g.members, (g.alt > 4000 ? 17 : 2.4) * sensitivity);
      const middle = median(planes.map((p) => p.members.length));
      const supported = planes.filter((p) => p.members.length >= Math.max(2, middle / 3));
      const core = supported.length;
      const typical = median((core ? supported : planes).map((p) => p.members.length));
      const pattern =
        core < 3 || typical < 2
          ? 'Sparse sample'
          : spread >= 240
            ? 'Delta-like'
            : Math.abs(g.inc - 90) < 12 && spread <= 205
              ? 'Star-like'
              : 'Partial arc';
      return { ...g, planes, spread, typical, core, pattern };
    });
}

export function catalog(raw: string, utc: number): Catalogue {
  const { elements, count } = parseElements(raw);
  const date = new Date(utc),
    rotation = gstime(date);
  const bodies: Body[] = [];
  for (const item of elements) {
    const state = sample(item.rec, date, rotation);
    if (!state) continue;
    const { am, im, Om, nm } = state.mean;
    if (![am, im, Om, nm].every(Number.isFinite)) continue;
    bodies.push({
      ...item,
      point: state.point,
      alt: am * earth72 - R,
      inc: im / DEG,
      node: mod(Om / DEG, 360),
      period: TAU / nm,
      plane: 0,
      shell: 0,
    });
  }
  if (!bodies.length)
    throw Error('No satellites propagate at the selected UTC time. Try more recent elements.');
  return {
    bodies,
    bands: infer(bodies),
    rejected: count - bodies.length,
    medianEpoch: median(bodies.map((b) => b.epoch)),
    inferredAt: utc,
  };
}

export function updatePositions(items: Body[], utc: number) {
  const date = new Date(utc),
    rotation = gstime(date);
  const valid: Body[] = [];
  for (const b of items) {
    const state = sample(b.rec, date, rotation);
    if (!state) continue;
    b.point = state.point;
    valid.push(b);
  }
  return valid;
}

// Approximate track in the current Earth-fixed orientation. For a ground
// track, rotate with Earth at each future sample instead.
export function liveOrbit(body: Body, utc: number, ground = false): Vec[] {
  const rotation = gstime(new Date(utc)),
    path: Vec[] = [];
  for (let i = 0; i <= 128; i++) {
    const date = new Date(utc + (body.period * 60000 * i) / 128);
    const state = sample(body.rec, date, ground ? gstime(date) : rotation);
    if (!state) return [];
    path.push(ground ? scale(state.point, (R + 10) / length(state.point)) : state.point);
  }
  return path;
}
