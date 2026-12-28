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
type Data = { raw: string; fetched: number };
const memory = new Map<string, Data>();
const requests = new Map<string, Promise<Data & { warning?: string }>>();

export function feedUrl(code: string, format: 'json' | 'tle') {
  return 'https://celestrak.org/NORAD/elements/gp.php?GROUP=' + code + '&FORMAT=' + format;
}

// The feed changes far more slowly than satellite positions. Keep the
// unmodified public response in this browser, never in the published site.
async function retrieve(group: Group, url: string) {
  let cached = memory.get(url);
  let storage: Cache | undefined;
  const guard = 'walker-lab.last.' + group;
  let last = 0;
  try {
    last = Number(localStorage.getItem(guard));
    storage = await caches.open('walker-lab-gp-v1');
    const hit = await storage.match(url);
    if (hit && !cached) cached = { raw: await hit.text(), fetched: Number(hit.headers.get('x-fetched')) };
  } catch {
    /* Private browsing can disable persistent storage. */
  }
  if (cached && Date.now() - cached.fetched < cacheAge) return cached;
  const now = Date.now();
  try {
    if (now - last < cacheAge)
      throw Error(
        'This group was requested recently. CelesTrak asks for two hours between downloads. Try another group or import a file.',
      );
    try {
      localStorage.setItem(guard, String(now));
    } catch {
      /* Memory cache still works. */
    }
    const response = await fetch(url, {
      signal: AbortSignal.timeout(30000),
      referrerPolicy: 'no-referrer',
      redirect: 'error',
    });
    if (response.status !== 200)
      throw Error('CelesTrak returned HTTP ' + response.status + '. Automatic retries stopped.');
    const raw = await response.text();
    if (!/^(\s*\[\s*\{|[\s\S]*?^1 \S.{60})/m.test(raw))
      throw Error('CelesTrak returned no elements. Automatic retries stopped.');
    const data = { raw, fetched: now };
    memory.set(url, data);
    try {
      await storage?.put(url, new Response(raw, { headers: { 'x-fetched': String(now) } }));
    } catch {
      /* Storage quota. */
    }
    return data;
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Feed unavailable.';
    if (cached) return { ...cached, warning: reason + ' Showing the previous download.' };
    throw Error(reason);
  }
}
export function download(group: Group, url: string) {
  const inflight = requests.get(url);
  if (inflight) return inflight;
  const task = retrieve(group, url).finally(() => requests.delete(url));
  requests.set(url, task);
  return task;
}
