import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog, infer, liveOrbit, parseElements, updatePositions } from '../src/catalog.ts';
import { R, length } from '../src/orbit.ts';

const tle = `0 DEMO A
1 90001U 26001A   26001.00000000  .00000000  00000-0  00000-0 0  9995
2 90001  53.0000  20.0000 0001000  90.0000 270.0000 15.00000000    12`;
const utc = Date.UTC(2026, 0, 1);
const record = {
  OBJECT_NAME: 'DEMO',
  NORAD_CAT_ID: 100078,
  EPOCH: '2026-01-01T00:00:00.000000',
  MEAN_MOTION: 15,
  ECCENTRICITY: 0.0001,
  INCLINATION: 53,
  RA_OF_ASC_NODE: 20,
  ARG_OF_PERICENTER: 90,
  MEAN_ANOMALY: 270,
  BSTAR: 0,
  MEAN_MOTION_DOT: 0,
  MEAN_MOTION_DDOT: 0,
};

test('TLE and six-digit OMM records propagate the same orbit and preserve identity', () => {
  const a = catalog(tle, utc).bodies[0];
  const b = catalog(JSON.stringify([record]), utc).bodies[0];
  assert.equal(a.name, 'DEMO A');
  assert.equal(b.id, '100078');
  assert.ok(Math.abs(a.epoch - utc) < 1);
  assert.ok(Math.abs(b.period - 96) < 0.2);
  assert.ok(b.alt > 500 && b.alt < 650);
  assert.ok(a.point.every((v, i) => Math.abs(v - b.point[i]) < 0.001));
  assert.ok(liveOrbit(b, utc, true).every((v) => Math.abs(length(v) - R - 10) < 1e-5));
  const initial = b.point;
  updatePositions([b], utc + 60000);
  assert.notDeepEqual(initial, b.point);
});

test('bad records and older duplicates do not replace fresh elements', () => {
  const older = { ...record, OBJECT_NAME: 'old', EPOCH: '2025-01-01T00:00:00' };
  const data = catalog(JSON.stringify([record, {}, older]), utc);
  assert.equal(data.rejected, 2);
  assert.equal(data.bodies[0].name, 'DEMO');
  assert.throws(() => parseElements('No data'), /No usable/);
  assert.throws(() => parseElements(tle.replace('2 90001', '2 90002')), /No usable/);
});

test('inference groups across the 360° boundary and separates orbital bands', () => {
  const base = catalog(tle, utc).bodies[0];
  const data = [359.7, 0.3, 119.7, 120.4, 239.9, 240.1].map((node) => ({ ...base, node }));
  const inferred = infer([...data, { ...base, inc: 88 }, { ...base, alt: 1200 }]);
  assert.equal(inferred.length, 3);
  assert.equal(inferred[0].core, 3);
  assert.equal(inferred[0].typical, 2);
  assert.equal(inferred[0].pattern, 'Delta-like');
  assert.equal(data[0].plane, data[1].plane);
  assert.equal(
    infer(
      [
        { ...base, node: 1 },
        { ...base, node: 3 },
      ],
      0.5,
    )[0].planes.length,
    2,
  );
  assert.equal(
    infer(
      [
        { ...base, node: 1 },
        { ...base, node: 3 },
      ],
      1.5,
    )[0].planes.length,
    1,
  );
});
