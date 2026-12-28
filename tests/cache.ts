import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright';

const url = process.argv[2] ?? 'http://127.0.0.1:5173/';
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL ?? 'chrome',
  args: ['--enable-unsafe-swiftshader'],
});
const context = await browser.newContext();
const counts = new Map<string, number>();
const read = (page: Page) => page.locator('#feed-source').innerText({ timeout: 10000 });
const shared = 'walker-lab-gp-v1';

async function expire(page: Page) {
  await page.evaluate(async (name) => {
    const storage = await caches.open(name);
    const key = (await storage.keys()).find((r) => r.url.includes('GROUP=gps-ops'))!;
    const record = await storage.match(key);
    const fetched = String(Date.now() - 7201000);
    await storage.put(key, new Response(await record!.text(), { headers: { 'x-fetched': fetched } }));
    localStorage.setItem('walker-lab.last.GPS', fetched);
  }, shared);
}

// Hold downloads until the two pages have reached the same point,
// independent of browser and asset loading speed.
let finishFirst!: () => void;
let finishRefresh!: () => void;
const first = new Promise<void>((resolve) => (finishFirst = resolve));
const refresh = new Promise<void>((resolve) => (finishRefresh = resolve));

try {
  // Exercise the real browser storage and locks without hitting a public feed.
  await context.route('https://celestrak.org/**', async (request) => {
    const group = new URL(request.request().url()).searchParams.get('GROUP')!;
    const hit = (counts.get(group) ?? 0) + 1;
    counts.set(group, hit);
    const headers = { 'Access-Control-Allow-Origin': '*' };
    if (group === 'stations') {
      const body = `DEMO A
1 90001U 26001A   26001.00000000  .00000000  00000-0  00000-0 0  9995
2 90001  53.0000  20.0000 0001000  90.0000 270.0000 15.00000000    12`;
      return request.fulfill({ body, headers });
    }
    const json = [
      {
        OBJECT_NAME: 'Test ' + hit,
        NORAD_CAT_ID: 100078,
        EPOCH: new Date().toISOString(),
        MEAN_MOTION: 15,
        ECCENTRICITY: 0.0001,
        INCLINATION: 53,
        RA_OF_ASC_NODE: 20,
        ARG_OF_PERICENTER: 90,
        MEAN_ANOMALY: 270,
        BSTAR: 0,
        MEAN_MOTION_DOT: 0,
        MEAN_MOTION_DDOT: 0,
      },
    ];
    if (group === 'gps-ops' && hit === 1) await first;
    if (group === 'gps-ops' && hit === 2) await refresh;
    if (group === 'gps-ops' && hit === 3) return request.fulfill({ json: [{}], headers });
    if (group === 'gps-ops' && hit === 4) return request.fulfill({ status: 503, headers });
    return request.fulfill({ json, headers });
  });
  const a = await context.newPage(),
    b = await context.newPage();
  const gps = url + '#live/gps';
  await Promise.all([a.goto(gps), b.goto(gps)]);
  await a.waitForFunction(async () =>
    (await navigator.locks.query()).pending?.some((lock) => lock.name === 'walker-lab.gp.GPS'),
  );
  finishFirst();
  assert.deepEqual((await Promise.all([read(a), read(b)])).sort(), ['Browser cache', 'Network']);
  assert.equal(counts.get('gps-ops'), 1);
  await a.selectOption('#catalogue', { label: 'OneWeb' });
  assert.equal(await read(a), 'Network');
  await a.selectOption('#catalogue', { label: 'GPS' });
  assert.equal(await read(a), 'Memory cache');
  await a.reload();
  assert.equal(await read(a), 'Browser cache');
  assert.equal(counts.get('gps-ops'), 1);
  assert.equal(counts.get('oneweb'), 1);

  await expire(a);
  await Promise.all([a.reload(), b.reload()]);
  assert.deepEqual(await Promise.all([read(a), read(b)]), ['Stale cache', 'Stale cache']);
  finishRefresh();
  await Promise.all([a, b].map((page) => page.locator('#live-find', { hasText: 'Test 2' }).waitFor()));
  assert.equal(counts.get('gps-ops'), 2);
  assert.deepEqual((await Promise.all([read(a), read(b)])).sort(), ['Browser cache', 'Network']);

  for (const n of [3, 4]) {
    await expire(a);
    await a.reload();
    await a.locator('#feed-refresh', { hasText: 'Refresh failed' }).waitFor();
    assert.equal(await a.locator('#live-find').innerText(), 'Test 2');
    assert.equal(await read(a), 'Stale cache');
    await a.reload();
    await a.locator('#feed-refresh', { hasText: 'Refresh failed' }).waitFor();
    assert.equal(await a.locator('#live-find').innerText(), 'Test 2');
    assert.equal(counts.get('gps-ops'), n);
  }
  // Denying localStorage must not disable the independent response cache.
  await a.addInitScript(() =>
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw Error('Storage disabled');
      },
    }),
  );
  await a.goto(url + '#live/oneweb');
  await a.reload();
  assert.equal(await read(a), 'Browser cache');
  assert.equal(counts.get('oneweb'), 1);
  await a.selectOption('#catalogue', { label: 'Space stations' });
  assert.equal(await read(a), 'Network');
  await a.reload();
  assert.equal(await read(a), 'Browser cache');
  assert.equal(await a.locator('#live-find').innerText(), 'DEMO A');
  assert.equal(counts.get('stations'), 1);
  console.log('Passed cache, two-tab deduplication, expiry, failure and restricted storage checks at ' + url);
} finally {
  finishFirst();
  finishRefresh();
  await browser.close();
}
