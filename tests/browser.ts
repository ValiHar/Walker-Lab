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
  const toolbar = page.getByRole('toolbar', { name: 'Simulation views' });
  const selectedView = () => toolbar.locator('[aria-pressed=true]').innerText();
  const checkToolbar = async () => {
    assert.equal(await toolbar.getAttribute('aria-orientation'), 'horizontal');
    const tools = await toolbar.boundingBox();
    const screen = await page.locator('main').boundingBox();
    assert.ok(tools && screen);
    assert.ok(tools.x >= screen.x && tools.x - screen.x <= 44, 'Toolbar should hug the left edge');
    const bottom = screen.y + screen.height - tools.y - tools.height;
    assert.ok(bottom >= 0 && bottom <= 44, 'Toolbar should hug the bottom edge');
    const buttons = await toolbar.locator('button').all();
    let right = tools.x;
    for (const button of buttons) {
      const box = await button.boundingBox();
      assert.ok(box && box.x >= right && box.x + box.width <= tools.x + tools.width);
      assert.ok(box.y <= tools.y + 8 && box.height >= 44, 'Each view should be a full-height target');
      right = box.x + box.width;
    }
    for (const id of ['panel', 'transport', 'camera', 'about', 'popup']) {
      const control = page.locator('#' + id);
      if (!(await control.isVisible())) continue;
      const box = await control.boundingBox();
      assert.ok(
        box && (box.x >= tools.x + tools.width || box.y + box.height <= tools.y),
        id + ' overlaps the view toolbar',
      );
    }
  };
  // A paused target must stay at the same projected position, even when zoomed.
  const projectedTarget = async () => {
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    );
    return page.locator('#leader').evaluate((marker) => {
      if (marker.hasAttribute('hidden')) return null;
      const { x, y } = marker.getBoundingClientRect();
      return { x, y };
    });
  };
  const checkSidebar = async () => {
    const target = await projectedTarget();
    assert.ok(target, 'A satellite or packet must be visible');
    const viewport = await page.locator('#viewport').boundingBox();
    for (const action of ['collapse', 'expand']) {
      await click(action);
      assert.deepEqual(await projectedTarget(), target, action + ' moved the tracked point');
      assert.deepEqual(
        await page.locator('#viewport').boundingBox(),
        viewport,
        action + ' reframed the globe',
      );
    }
  };
  const view = async (value: string) => {
    await toolbar.getByRole('button', { name: value, exact: true }).click();
    assert.equal(await selectedView(), value);
  };
  const slide = async (id: string, value: number) => {
    await page.locator('#' + id).evaluate((element, n) => {
      const range = element as HTMLInputElement;
      range.value = String(n);
      range.dispatchEvent(new Event('input', { bubbles: true }));
    }, value);
  };
  // Keep the automated walkthrough independent of public feed rate limits.
  let calls = 0;
  await page.route('https://celestrak.org/**', async (request) => {
    calls++;
    const epoch = new Date().toISOString();
    const records = [0, 0.3, 60, 60.5, 120, 120.4].map((node, i) => ({
      OBJECT_NAME: 'Example satellite ' + i,
      NORAD_CAT_ID: 100078 + i,
      EPOCH: epoch,
      MEAN_MOTION: 12,
      ECCENTRICITY: 0.0001,
      INCLINATION: 88,
      RA_OF_ASC_NODE: node,
      ARG_OF_PERICENTER: 90,
      MEAN_ANOMALY: i % 2 ? 270 : 90,
      BSTAR: 0,
      MEAN_MOTION_DOT: 0,
      MEAN_MOTION_DDOT: 0,
    }));
    await request.fulfill({ json: records, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await page.goto(url, { waitUntil: 'networkidle', timeout: 45000 });
  assert.equal(errors.length, 0, errors.join('\n'));
  assert.deepEqual(await page.locator('header nav button').allInnerTexts(), ['Simulation', 'Live']);
  assert.equal(await read('sat-count'), '192');
  assert.match(await read('notation'), /192\/12\/3/);
  assert.ok(
    await page.locator('canvas').evaluate((canvas) => !!(canvas as HTMLCanvasElement).getContext('webgl2')),
  );
  // On a cold Pages visit these images can still be in flight.
  await page.waitForFunction(() =>
    ['earth.jpg', 'night.jpg'].every((file) =>
      performance.getEntriesByType('resource').some((r) => r.name.endsWith(file)),
    ),
  );
  await page.screenshot({ path: 'test-results/constellation.png' });
  assert.deepEqual(await toolbar.getByRole('button').allInnerTexts(), [
    'Overview',
    'Laser links',
    'Flight paths',
    'Packet route',
  ]);
  await checkToolbar();
  await page.locator('#sky').focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await read('time'), '00:00:00');
  assert.equal(await read('camera'), 'Free orbit');
  await page.keyboard.press('=');
  await page.keyboard.press('Home');
  assert.equal(await read('camera'), 'Perspective');
  await click('collapse');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.locator(':focus').innerText(), 'Overview');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator(':focus').innerText(), 'Laser links');
  assert.equal(await selectedView(), 'Overview');
  await page.keyboard.press('Enter');
  assert.equal(await selectedView(), 'Laser links');
  assert.equal(await page.getAttribute('#expand', 'aria-expanded'), 'false');
  await page.keyboard.press('ArrowRight');
  assert.equal(await read('time'), '00:00:00');
  await page.keyboard.press('End');
  assert.equal(await page.locator(':focus').innerText(), 'Packet route');
  await page.keyboard.press('Home');
  await page.keyboard.press('Space');
  assert.equal(await selectedView(), 'Overview');
  await page.keyboard.press('h');
  assert.ok(await page.locator('#panel').isVisible());
  await click('entry');
  await page.fill('#planes', '7');
  await page.fill('#slots', '19');
  await page.fill('#phase', '7');
  await page.fill('#altitude', '567.89');
  await page.fill('#inclination', '72.125');
  await view('Flight paths');
  await click('configure');
  assert.equal(await page.inputValue('#altitude'), '567.89');
  assert.ok(await page.locator('#draft').isVisible());
  await page.keyboard.press('Escape');
  assert.equal(await read('panel-title'), 'Flight paths');
  assert.equal(await page.locator(':focus').getAttribute('id'), 'configure');
  await view('Overview');
  assert.equal(await page.inputValue('#planes'), '7');
  assert.equal(await read('sat-count'), '192');
  await choose('Apply constellation');
  assert.match(await page.locator('#shell-form .invalid').innerText(), /Phasing/);
  assert.equal(await read('sat-count'), '192');
  await page.fill('#phase', '4');
  await choose('Apply constellation');
  assert.equal(await read('sat-count'), '133');
  assert.match(await read('notation'), /72.125°.*133\/7\/4/);
  await page.screenshot({ path: 'test-results/numbers.png' });
  await page.selectOption('#preset', 'Classroom Delta');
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
  await view('Flight paths');
  assert.equal(await read('camera'), 'North Pole');
  await view('Packet route');
  await view('Overview');
  assert.equal(await read('camera'), 'North Pole');
  await click('fit');
  await view('Laser links');
  assert.equal(await read('active'), '384');
  await page.locator('label.toggle').filter({ hasText: 'Cross-plane' }).click();
  assert.equal(await read('active'), '192');
  await slide('range', 500);
  assert.equal(await read('active'), '0');
  await view('Packet route');
  assert.match(await read('trip'), /No route/);
  assert.ok(await page.isDisabled('#play'));
  await click('example');
  await choose('Route only');
  assert.equal(await read('sat-count'), '6 / 192');
  assert.match(await read('trip'), /66.69 ms/);
  await click('forward');
  assert.match(await read('trip'), /Hop 2/);
  await click('back');
  assert.equal(await read('time'), '0.00 ms');
  await click('itinerary');
  await page.locator('[data-hop]').nth(2).click();
  assert.match(await read('trip'), /Hop 3/);
  await page.screenshot({ path: 'test-results/route.png' });
  await checkSidebar();
  const hopTime = await read('time');
  assert.equal(await page.getAttribute('#forward', 'aria-label'), 'Next hop');
  await view('Laser links');
  assert.equal(await page.getAttribute('#forward', 'aria-label'), 'Next second');
  await choose('1 plane');
  await view('Packet route');
  assert.equal(await read('time'), hopTime);
  assert.match(await read('trip'), /Hop 3/);
  await page.selectOption('#speed', '4');
  await click('play');
  await page.waitForFunction(() =>
    document.querySelector('#trip')?.textContent?.includes('Delivered to Sydney'),
  );
  await click('swap');
  assert.equal(await page.inputValue('#from'), 'Sydney');
  await page.selectOption('#algorithm', 'Hops');
  await view('Flight paths');
  await page.locator('.toggle').filter({ hasText: 'Follow satellite' }).click();
  await slide('revolutions', 3);
  const before = await read('longitude');
  await slide('seek', 0.23);
  assert.notEqual(await read('longitude'), before);
  await click('layers');
  await page.locator('#popup .toggle').filter({ hasText: 'Latitude' }).click();
  await page.keyboard.press('Escape');
  await click('closer');
  await checkSidebar();
  await click('farther');
  await page.screenshot({ path: 'test-results/flight.png' });
  await view('Overview');
  await page.selectOption('#preset', 'Classroom Delta');
  await view('Laser links');
  await click('timing');
  await page.fill('#acquisition', '10');
  await choose('Apply timing');
  assert.match(await page.locator('#timing-form .invalid').innerText(), /shorter/);
  await page.fill('#acquisition', '2');
  await choose('Apply timing');
  await click('watch');
  assert.match(await read('handover'), /Acquiring/);
  assert.ok(Number(await read('fifth-count')) > 0);
  await page.screenshot({ path: 'test-results/switch.png' });
  await click('forward');
  await click('forward');
  assert.match(await read('handover'), /Connected/);
  await page.selectOption('#mesh', 'Adaptive peers');
  await view('Overview');
  await page.selectOption('#preset', 'Thesis Delta');
  await view('Packet route');
  assert.equal(await page.inputValue('#algorithm'), 'Trace');
  assert.equal(await page.inputValue('#elevation'), '25');
  await click('compare');
  assert.equal(await page.locator('[data-algorithm]').count(), 5);
  await page.screenshot({ path: 'test-results/compare.png' });
  await page.locator('[data-algorithm=Greedy]').click();
  assert.equal(await page.inputValue('#algorithm'), 'Greedy');
  assert.match(await read('trip'), /17/);
  await page.selectOption('#to', 'Santiago');
  await click('compare');
  await click('sweep');
  await page.waitForSelector('#samples');
  assert.match(await page.locator('[data-run="2"]').innerText(), /38\/48 delivered/);
  assert.match(await page.locator('[data-run="3"]').innerText(), /48\/48 delivered/);
  await click('next-failure');
  assert.match(await read('sample-label'), /Departure 8 /);
  await page.screenshot({ path: 'test-results/sweep.png' });
  await page.locator('[data-run="2"]').click();
  assert.match(await read('trip'), /hop limit/);
  await click('compare');
  await page.locator('[data-profile="1"]').click();
  assert.doesNotMatch(await read('trip'), /Drop/);
  await page.selectOption('#to', 'Sydney');
  await click('options');
  await page.fill('#departure', '0');
  await choose('Recompute route');
  await click('compare');
  await page.locator('[data-profile="0"]').click();
  await page.selectOption('#algorithm', 'DisCoRoute');
  assert.match(await read('trip'), /Nearest/);
  await choose('Moving mesh');
  const departure = await read('departure-time');
  await click('forward');
  assert.notEqual(await read('departure-time'), departure);
  await choose('Packet');
  await page.selectOption('#algorithm', 'Trace');
  await click('forward');
  assert.match(await read('trip'), /Target/);
  await page.screenshot({ path: 'test-results/trace.png' });
  await click('itinerary');
  assert.match(await read('stops'), /Ranked/);
  assert.match(await read('stops'), /nadir/);
  await click('close');
  await click('options');
  await page.fill('#departure', '0');
  await page.screenshot({ path: 'test-results/gcr.png' });
  await page.selectOption('#downlinks', 'nearest');
  assert.match(await read('route-preview'), /Dropped/);
  await page.selectOption('#recovery', 'flood');
  assert.match(await read('route-preview'), /17 hops/);
  await choose('Recompute route');
  await click('itinerary');
  assert.match(await read('stops'), /Restricted flood/);
  await click('close');
  await click('options');
  await page.selectOption('#downlinks', 'all');
  await page.fill('#count', '3');
  await page.selectOption('#placement', 'manual');
  assert.equal(await page.locator('[data-waypoint]').count(), 3);
  const firstLat = '[data-waypoint="0"] [data-value=lat]';
  const original = await page.inputValue(firstLat);
  await page.locator('[data-waypoint="0"] [data-edit=down]').click();
  assert.notEqual(await page.inputValue(firstLat), original);
  await page.locator('[data-waypoint="1"] [data-edit=up]').click();
  assert.equal(await page.inputValue(firstLat), original);
  await click('add-target');
  await page.locator('[data-waypoint="3"] [data-edit=remove]').click();
  await page.fill(firstLat, '91');
  await choose('Recompute route');
  assert.match(await page.locator('#policy-form .invalid').innerText(), /latitude/);
  await page.fill(firstLat, '78');
  await page.fill('[data-waypoint="0"] [data-value=km]', '111');
  assert.match(await read('route-preview'), /beyond latitude/);
  await page.selectOption('#access', 'either');
  await page.fill('#penalty-plane', '54');
  await page.fill('#weight', '30');
  await page.screenshot({ path: 'test-results/custom.png' });
  await choose('Recompute route');
  assert.match(await read('trip'), /111 km/);
  await click('options');
  assert.equal(await page.inputValue('#access'), 'either');
  assert.equal(await page.inputValue('#weight'), '30');
  assert.equal(await page.inputValue(firstLat), '78');
  await click('close');
  await click('compare');
  assert.equal(await page.locator('[data-profile]').count(), 3);
  await page.locator('[data-profile="0"]').click();
  await click('options');
  assert.equal(await page.inputValue('#access'), 'quadrant');
  assert.equal(await page.inputValue('#radius'), '80');
  await page.fill('#count', '5');
  await page.fill('#limit', '1');
  await page.fill('#departure', '10');
  await choose('Recompute route');
  assert.match(await read('trip'), /hop limit/);
  await slide('seek', 1);
  assert.match(await read('trip'), /Packet dropped/);
  assert.doesNotMatch(await read('leader'), /Delivered/);
  await choose('Live');
  await page.waitForSelector('#live-age');
  assert.equal(await read('sat-count'), '6');
  assert.ok(await toolbar.isHidden());
  await choose('Simulation');
  assert.equal(await selectedView(), 'Packet route');
  assert.match(await read('trip'), /Packet dropped/);
  assert.equal(await page.inputValue('#seek'), '1');
  await view('Laser links');
  assert.equal(await page.inputValue('#mesh'), 'Thesis mesh');
  await view('Flight paths');
  await click('configure');
  await click('entry');
  await page.fill('#altitude', '548.25');
  await choose('Apply constellation');
  assert.equal(await selectedView(), 'Flight paths');
  assert.ok(await page.locator('#showTrack').isVisible());
  assert.equal(await read('configure'), 'Edit shell');
  await view('Packet route');
  assert.match(await read('controls'), /548.25 km/);
  assert.equal(await page.inputValue('#algorithm'), 'Trace');
  await click('options');
  assert.equal(await page.inputValue('#limit'), '1');
  assert.equal(await page.inputValue('#departure'), '10');
  await click('close');
  await choose('Live');
  await page.waitForSelector('#live-age');
  assert.equal(calls, 1);
  await choose('Plane');
  assert.equal(await read('sat-count'), '2');
  await click('utc-forward');
  assert.match(await read('utc-mode'), /Paused/);
  await click('now');
  await click('find');
  await page.fill('#query', '100078');
  await page.press('#query', 'Enter');
  assert.equal(await read('live-find'), 'Example satellite 0');
  await click('inspect-band');
  await page.selectOption('#tolerance', '2');
  await click('seed');
  assert.equal(await page.inputValue('#family'), 'Star');
  assert.equal(await page.inputValue('#planes'), '3');
  await choose('Apply constellation');
  assert.equal(await read('sat-count'), '6');
  await choose('Live');
  await page.selectOption('#catalogue', { label: 'OneWeb' });
  await page.waitForSelector('#live-age');
  await page.selectOption('#catalogue', { label: 'GPS' });
  await page.waitForSelector('#live-age');
  assert.equal(calls, 2);
  await page.setInputFiles('#elements', {
    name: 'example.tle',
    mimeType: 'text/plain',
    buffer: Buffer.from(`DEMO A
1 90001U 26001A   26001.00000000  .00000000  00000-0  00000-0 0  9995
2 90001  53.0000  20.0000 0001000  90.0000 270.0000 15.00000000    12`),
  });
  await page.waitForSelector('#live-age');
  assert.equal(await read('live-find'), 'DEMO A');
  await page.setViewportSize({ width: 390, height: 844 });
  await choose('Simulation');
  await click('expand');
  await page.selectOption('#preset', 'Near-polar Star');
  await click('collapse');
  assert.equal(await read('sat-count'), '66');
  await page.screenshot({ path: 'test-results/phone.png' });
  await checkToolbar();
  await view('Laser links');
  assert.ok(await page.locator('#panel').isHidden());
  await view('Flight paths');
  assert.equal(await read('sat-count'), '66');
  await click('expand');
  await page.screenshot({ path: 'test-results/phone-sheet.png' });
  await view('Packet route');
  assert.ok(await page.locator('#trip').isVisible());
  await page.selectOption('#algorithm', 'Trace');
  await click('options');
  await page.selectOption('#placement', 'manual');
  assert.ok(await page.locator('#dialog').evaluate((e) => e.scrollWidth <= e.clientWidth));
  await page.screenshot({ path: 'test-results/phone-editor.png' });
  await click('close');
  await click('collapse');
  for (const size of [
    { width: 360, height: 720 },
    { width: 568, height: 320 },
    { width: 667, height: 375 },
    { width: 768, height: 1024 },
    { width: 820, height: 390 },
    { width: 1024, height: 690 },
  ]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(100);
    for (const id of ['play', 'camera', 'layers', 'find', 'views', 'scope']) {
      const box = await page.locator('#' + id).boundingBox();
      assert.ok(
        box && box.x >= 0 && box.x + box.width <= size.width && box.y + box.height <= size.height,
        id + ' off screen',
      );
    }
    await click('camera');
    await checkToolbar();
    await page.keyboard.press('Escape');
    await view('Laser links');
    if (await page.locator('#expand').isVisible()) await click('expand');
    await checkToolbar();
    const panel = await page.locator('#panel').boundingBox();
    const globe = await page.locator('#viewport').boundingBox();
    assert.ok(panel && globe);
    assert.ok(panel.x + panel.width <= globe.x || panel.y >= globe.y + globe.height);
    assert.ok(await page.locator('#panel').evaluate((node) => node.scrollWidth <= node.clientWidth));
    if (await page.locator('#transport').isVisible()) {
      const playback = await page.locator('#transport').boundingBox();
      assert.ok(playback && playback.y >= panel.y + panel.height);
    }
    await click('collapse');
    const closed = await page.locator('#viewport').boundingBox();
    assert.ok(closed);
    if (panel.x + panel.width <= globe.x) {
      assert.deepEqual(closed, globe, 'Closing a side panel must preserve position and scale');
    } else {
      assert.equal(
        closed.x + closed.width / 2,
        globe.x + globe.width / 2,
        'The phone preview must stay centered',
      );
    }
  }
  const touch = await browser.newPage({
    viewport: { width: 360, height: 720 },
    isMobile: true,
    hasTouch: true,
  });
  touch.on('pageerror', (error) => errors.push(error.message));
  await touch.goto(url, { waitUntil: 'networkidle', timeout: 45000 });
  const touchTools = touch.getByRole('toolbar', { name: 'Simulation views' });
  await touchTools.getByRole('button', { name: 'Flight paths' }).tap();
  assert.ok(await touch.locator('#panel').isHidden());
  await touch.locator('#expand').tap();
  await touchTools.getByRole('button', { name: 'Laser links' }).tap();
  await touch.locator('#configure').tap();
  await touch.getByRole('button', { name: 'Back to Laser links' }).tap();
  await touch.locator('#collapse').tap();
  await touch.setViewportSize({ width: 568, height: 320 });
  await touchTools.getByRole('button', { name: 'Overview' }).tap();
  assert.equal(await touchTools.getAttribute('aria-orientation'), 'horizontal');
  const preview = await touch.locator('#viewport').boundingBox();
  assert.ok(preview && preview.width > 100 && preview.height > 100);
  await touch.locator('#expand').tap();
  await touch.locator('#entry').tap();
  await touch.fill('#planes', '7');
  await touch.locator('#discard').tap();
  assert.equal(await touch.inputValue('#planes'), '12');
  await touch.close();
  await page.goto(url + '#thesis/santiago');
  await page.waitForSelector('#samples');
  assert.match(await page.locator('[data-run="2"]').innerText(), /38\/48 delivered/);
  await click('close');
  await page.goto(url + '#thesis/edit');
  await page.waitForSelector('#policy-form');
  assert.equal(await page.inputValue('#radius'), '80');
  await click('close');
  assert.deepEqual(errors, []);
  console.log('Passed desktop, tablet and phone checks at ' + url);
} finally {
  await browser.close();
}
