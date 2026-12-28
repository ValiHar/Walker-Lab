import type { Catalogue } from './catalog.ts';
export const sources = {
  GPS: 'gps-ops',
  OneWeb: 'oneweb',
  Starlink: 'starlink',
  Galileo: 'galileo',
  GLONASS: 'glo-ops',
  BeiDou: 'beidou',
  'Iridium NEXT': 'iridium-NEXT',
  'Space stations': 'stations',
} as const;
export type Group = keyof typeof sources;

export const cacheAge = 2 * 60 * 60 * 1000;
const cacheName = 'walker-lab-gp-v1';

type Entry = { raw: string; fetched: number; saved: boolean };
type Parser = typeof import('./catalog.ts').catalog;
type Result = Omit<Entry, 'raw'> & {
  catalogue: Catalogue;
  source: 'Network' | 'Browser cache' | 'Memory cache';
};

// Keep raw elements rather than propagated positions. SGP4 runs at the
// current UTC time on every load. Local imports never enter these maps.
const memory = new Map<string, Entry>();
const attempts = new Map<Group, number>();
const pending = new Map<Group, Promise<Result>>();

export function feedFormat(group: Group) {
  return group === 'Iridium NEXT' || group === 'Space stations' ? 'tle' : 'json';
}
function feedUrl(group: Group) {
  return (
    'https://celestrak.org/NORAD/elements/gp.php?GROUP=' + sources[group] + '&FORMAT=' + feedFormat(group)
  );
}
const fresh = (timestamp: number) =>
  timestamp > 0 && timestamp <= Date.now() && Date.now() - timestamp < cacheAge;

async function read(url: string, parse: Parser, allowStale: boolean): Promise<Result | undefined> {
  let entry = memory.get(url);
  let source: Result['source'] = 'Memory cache';
  if (!entry || !fresh(entry.fetched)) {
    // Another tab may already have refreshed our expired copy. Storage
    // permissions for the response cache and localStorage are independent.
    try {
      const storage = await caches.open(cacheName);
      const hit = await storage.match(url);
      const fetched = Number(hit?.headers.get('x-fetched'));
      if (hit && fetched > (entry?.fetched ?? 0) && fetched <= Date.now()) {
        entry = { raw: await hit.text(), fetched, saved: true };
        source = 'Browser cache';
      }
    } catch {
      /* Memory still works if browser storage is blocked. */
    }
  }
  if (!entry || (!allowStale && !fresh(entry.fetched))) return;
  try {
    const catalogue = parse(entry.raw, Date.now());
    memory.set(url, entry);
    return { catalogue, fetched: entry.fetched, saved: entry.saved, source };
  } catch {
    // Ignore damaged entries, including malformed responses saved by older builds.
    memory.delete(url);
    return;
  }
}

async function refresh(group: Group, url: string, parse: Parser): Promise<Result> {
  // Always recheck *inside* the lock before consulting the request guard.
  const newer = await read(url, parse, false);
  if (newer) return newer;
  const guard = 'walker-lab.last.' + group;
  let last = attempts.get(group) ?? 0;
  try {
    const stored = Number(localStorage.getItem(guard));
    if (fresh(stored)) last = Math.max(last, stored);
  } catch {
    /* Keep the per-tab guard. */
  }
  if (fresh(last)) {
    const next = new Date(last + cacheAge).toISOString().slice(11, 16);
    throw Error('This catalogue was requested recently. Next request available at ' + next + ' UTC.');
  }
  const now = Date.now();
  attempts.set(group, now);
  try {
    localStorage.setItem(guard, String(now));
  } catch {
    /* Storage is optional. */
  }

  const response = await fetch(url, {
    signal: AbortSignal.timeout(30000),
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    cache: 'no-store',
  });
  if (response.status !== 200)
    throw Error('CelesTrak returned HTTP ' + response.status + '. Automatic retries stopped.');
  const raw = await response.text();
  const fetched = Date.now();
  // Require usable positions before replacing the last known good catalogue.
  const catalogue = parse(raw, fetched);
  let saved = false;
  try {
    const storage = await caches.open(cacheName);
    await storage.put(url, new Response(raw, { headers: { 'x-fetched': String(fetched) } }));
    saved = true;
  } catch {
    /* Quota limits and private browsing may restrict storage. */
  }
  memory.set(url, { raw, fetched, saved });
  return { catalogue, source: 'Network', fetched, saved };
}

// Show an expired catalogue immediately on entry. The Live view then requests
// one background refresh, keeping the previous elements on screen if it fails.
export async function loadFeed(group: Group, parse: Parser, allowStale = true): Promise<Result> {
  const url = feedUrl(group);
  if (allowStale) {
    const hit = await read(url, parse, true);
    if (hit) return hit;
  }
  const active = pending.get(group);
  if (active) return active;
  const update = () => refresh(group, url, parse);
  async function coordinated() {
    if (!navigator.locks) return update();
    return navigator.locks.request('walker-lab.gp.' + group, update);
  }
  const task = coordinated().finally(() => pending.delete(group));
  pending.set(group, task);
  return task;
}
