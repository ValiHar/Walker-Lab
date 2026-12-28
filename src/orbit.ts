// Distances in km, time in seconds. North is +Y, Greenwich is +X and east is −Z.
export type Vec = [number, number, number];
export type Shell = {
  family: 'Delta' | 'Star';
  planes: number;
  slots: number;
  phase: number;
  inclination: number;
  altitude: number;
};

export const R = 6371;
export const MU = 398600.4418;
export const TAU = 2 * Math.PI;
export const DEG = TAU / 360;
export const SPIN = TAU / 86164.0905;
export const presets: Record<string, Shell> = {
  'Classroom Delta': { family: 'Delta', planes: 12, slots: 16, phase: 3, inclination: 53, altitude: 1100 },
  'Near-polar Star': { family: 'Star', planes: 6, slots: 11, phase: 2, inclination: 86.4, altitude: 780 },
  'Broadband Delta': { family: 'Delta', planes: 72, slots: 22, phase: 1, inclination: 53.2, altitude: 540 },
  'Thesis Delta': { family: 'Delta', planes: 72, slots: 22, phase: 22, inclination: 53.2, altitude: 540 },
  'Adaptive Delta': { family: 'Delta', planes: 5, slots: 10, phase: 2, inclination: 65, altitude: 1700 },
  'Navigation Delta': { family: 'Delta', planes: 3, slots: 8, phase: 1, inclination: 56, altitude: 23222 },
};

export const total = (s: Shell) => s.planes * s.slots;
export const period = (s: Shell) => TAU * Math.sqrt((R + s.altitude) ** 3 / MU);
export const spacing = (s: Shell) => (s.family === 'Delta' ? 360 : 180) / s.planes;
export const stagger = (s: Shell) => (360 * s.phase) / total(s);
export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const length = (a: Vec) => Math.sqrt(dot(a, a));
export const scale = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k];
export const difference = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mix = (a: Vec, b: Vec, t: number): Vec => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
export const pad = (n: number) => String(n).padStart(2, '0');
export const satelliteName = (s: Shell, id: number) =>
  'P' + pad(1 + Math.floor(id / s.slots)) + ' · S' + pad(1 + (id % s.slots));

export function surface(latitude: number, longitude: number, radius = R): Vec {
  const horizontal = radius * Math.cos(latitude * DEG);
  return [
    horizontal * Math.cos(longitude * DEG),
    radius * Math.sin(latitude * DEG),
    -horizontal * Math.sin(longitude * DEG),
  ];
}
export function coordinates(a: Vec) {
  return { latitude: Math.asin(a[1] / length(a)) / DEG, longitude: Math.atan2(-a[2], a[0]) / DEG };
}

// The two basis vectors of a circular orbit, expressed in the rotating Earth frame.
export function planeAt(s: Shell, plane: number, t: number) {
  const node = plane * spacing(s) * DEG - SPIN * t;
  const i = s.inclination * DEG;
  const c = Math.cos(node),
    sn = Math.sin(node),
    ci = Math.cos(i),
    si = Math.sin(i);
  return (angle: number): Vec => {
    const x = (R + s.altitude) * Math.cos(angle),
      y = (R + s.altitude) * Math.sin(angle);
    return [c * x - sn * ci * y, si * y, -sn * x - c * ci * y];
  };
}

export function anomaly(s: Shell, plane: number, slot: number, t: number) {
  return TAU * (slot / s.slots + (plane * s.phase) / total(s) + t / period(s));
}

export function position(s: Shell, id: number, t: number) {
  const p = Math.floor(id / s.slots);
  return planeAt(s, p, t)(anomaly(s, p, id % s.slots, t));
}

export function constellation(s: Shell, t: number): Vec[] {
  const result: Vec[] = [];
  for (let p = 0; p < s.planes; p++) {
    const point = planeAt(s, p, t);
    const start = anomaly(s, p, 0, t);
    for (let k = 0; k < s.slots; k++) result.push(point(start + (TAU * k) / s.slots));
  }
  return result;
}

export function groundTrack(s: Shell, id: number, start: number, orbits: number, steps = 240) {
  return Array.from({ length: steps * orbits + 1 }, (_, i) =>
    scale(position(s, id, start + (i * period(s)) / steps), R / (R + s.altitude)),
  );
}

export function ascending(s: Shell, id: number, t: number) {
  return Math.cos(anomaly(s, Math.floor(id / s.slots), id % s.slots, t)) >= 0;
}
export function validateShell(s: Shell): string {
  const valid = (n: number, min: number, max: number) => Number.isFinite(n) && n >= min && n <= max;
  if (!valid(s.altitude, 100, 50000)) return 'Altitude must be between 100 and 50,000 km.';
  if (!valid(s.inclination, 0, 180)) return 'Inclination must be between 0° and 180°.';
  if (!Number.isInteger(s.planes) || !valid(s.planes, 1, 360))
    return 'Enter a whole number of planes from 1 to 360.';
  if (!Number.isInteger(s.slots) || !valid(s.slots, 1, 360))
    return 'Enter 1 to 360 whole satellites per plane.';
  if (!Number.isInteger(s.phase) || !valid(s.phase, 0, s.planes - 1))
    return 'Phasing F must be an integer from 0 to ' + (s.planes - 1) + '.';
  if (total(s) > 8192)
    return 'This viewer supports up to 8,192 satellites. Reduce planes or satellites per plane.';
  return '';
}
