import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const url = process.argv[2] ?? 'http://127.0.0.1:5173/';
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL ?? 'chrome',
  args: ['--enable-unsafe-swiftshader'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1370, height: 860 } });
  page.setDefaultTimeout(10000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(response.url());
  });
  const read = (id: string) => page.locator('#' + id).innerText();
  const click = (id: string) => page.locator('#' + id).click();
  const choose = (text: string) => page.getByRole('button', { name: text, exact: true }).click();
  const slide = async (id: string, value: number) => {
    await page.locator('#' + id).evaluate((element, n) => {
      const range = element as HTMLInputElement;
      range.value = String(n);
      range.dispatchEvent(new Event('input', { bubbles: true }));
    }, value);
  };
  await page.goto(url, { waitUntil: 'networkidle', timeout: 45000 });
  assert.deepEqual(errors, []);
  assert.equal(await read('sat-count'), '192');
  assert.match(await read('notation'), /192\/12\/3/);
  assert.ok(
    await page.locator('canvas').evaluate((canvas) => !!(canvas as HTMLCanvasElement).getContext('webgl2')),
  );
  assert.ok(
    await page.evaluate(() =>
      ['earth.jpg', 'night.jpg'].every((file) =>
        performance.getEntriesByType('resource').some((r) => r.name.endsWith(file)),
      ),
    ),
  );
  await page.screenshot({ path: 'test-results/constellation.png' });
  await choose('Walker Star');
  assert.match(await read('tip'), /180/);
  await slide('planes', 2);
  assert.equal(await read('sat-count'), '32');
  assert.match(await read('notation'), /32\/2\/1/);
  await page.selectOption('#preset', 'Broadband Delta');
  assert.equal(await read('sat-count'), '1,584');
  await choose('3 planes');
  assert.equal(await read('sat-count'), '66 / 1,584');
  await choose('1 plane');
  assert.equal(await read('sat-count'), '22 / 1,584');
  await page.selectOption('#preset', 'Classroom Delta');
  await click('find');
  await page.fill('#query', 'P03 S06');
  await page.press('#query', 'Enter');
  assert.equal(await page.inputValue('#plane'), '03');
  assert.equal(await page.inputValue('#slot'), '06');
  await click('fit');
  await click('camera');
  await choose('North Pole');
  await click('fit');
  await choose('Laser links');
  assert.equal(await read('active'), '384');
  await page.locator('label.toggle').filter({ hasText: 'Cross-plane' }).click();
  assert.equal(await read('active'), '192');
  await slide('range', 500);
  assert.equal(await read('active'), '0');
  await choose('Packet route');
  assert.match(await read('trip'), /No route/);
  assert.ok(await page.isDisabled('#play'));
  await click('example');
  await choose('Route only');
  assert.equal(await read('sat-count'), '6 / 192');
  assert.match(await read('trip'), /66.71 ms/);
  await click('forward');
  assert.match(await read('trip'), /Hop 2/);
  await click('back');
  assert.equal(await read('time'), '0.00 ms');
  await click('itinerary');
  await page.locator('[data-hop]').nth(2).click();
  assert.match(await read('trip'), /Hop 3/);
  await page.screenshot({ path: 'test-results/route.png' });
  await page.selectOption('#speed', '4');
  await click('play');
  await page.waitForFunction(() =>
    document.querySelector('#trip')?.textContent?.includes('Delivered to Sydney'),
  );
  await click('swap');
  assert.equal(await page.inputValue('#from'), 'Sydney');
  await choose('Hops');
  await choose('Flight paths');
  await page.locator('.toggle').filter({ hasText: 'Follow satellite' }).click();
  await slide('revolutions', 3);
  const before = await read('longitude');
  await slide('seek', 0.23);
  assert.notEqual(await read('longitude'), before);
  await click('layers');
  await page.locator('#popup .toggle').filter({ hasText: 'Latitude' }).click();
  await page.keyboard.press('Escape');
  await click('closer');
  await click('farther');
  await page.screenshot({ path: 'test-results/flight.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await choose('Constellation');
  await click('expand');
  await page.selectOption('#preset', 'Near-polar Star');
  await click('collapse');
  assert.equal(await read('sat-count'), '66');
  await page.screenshot({ path: 'test-results/phone.png' });
  await choose('Packet route');
  await click('expand');
  assert.ok(await page.locator('#trip').isVisible());
  await click('collapse');
  for (const size of [
    { width: 360, height: 720 },
    { width: 820, height: 390 },
    { width: 1024, height: 690 },
  ]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(100);
    for (const id of ['play', 'camera', 'layers', 'find']) {
      const box = await page.locator('#' + id).boundingBox();
      assert.ok(
        box && box.x >= 0 && box.x + box.width <= size.width && box.y + box.height <= size.height,
        id + ' off screen',
      );
    }
  }
  assert.deepEqual(errors, []);
  console.log('Passed desktop, tablet and phone checks at ' + url);
} finally {
  await browser.close();
}
