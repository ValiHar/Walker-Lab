import type { Shell } from './orbit.ts';

export const placements = {
  band: 'Limit latitude',
  arc: 'Great circle',
  june: 'June radius rule',
  manual: 'Custom list',
};
export const accessRules = {
  quadrant: 'Destination quadrant',
  either: 'Either direction',
  ascending: 'Prefer ascending',
  descending: 'Prefer descending',
};
export const recoveryRules = { drop: 'Drop packet', flood: 'Restricted flooding' };
export const downlinkRules = { all: 'All visible', nearest: 'Nearest only', none: 'Outage' };
export type Downlinks = keyof typeof downlinkRules;
export type Waypoint = { latitude: number; longitude: number; km: number };
export type Policy = {
  placement: keyof typeof placements;
  count: number;
  radius: number;
  margin: number;
  via: Waypoint[];
  uncertainty: number;
  limit: number;
  access: keyof typeof accessRules;
  plane: number;
  weight: number;
  recovery: keyof typeof recoveryRules;
};

export const defaultPolicy: Policy = {
  placement: 'band',
  count: 10,
  radius: 150,
  margin: 0,
  via: [],
  uncertainty: 0,
  limit: 64,
  access: 'quadrant',
  plane: 0,
  weight: 50,
  recovery: 'drop',
};
export const thesisPolicy: Policy = { ...defaultPolicy, radius: 80 };
export const traceProfiles: { label: string; policy: Policy }[] = [
  { label: 'Thesis example · 80%', policy: thesisPolicy },
  { label: 'Uniform · 150%', policy: defaultPolicy },
  { label: 'June · 150% → 100%', policy: { ...defaultPolicy, placement: 'june' } },
];
export const latitudeLimit = (s: Shell) => Math.min(s.inclination, 180 - s.inclination);

export function validatePolicy(s: Shell, p: Policy, trace: boolean) {
  const within = (value: number, min: number, max: number) => value >= min && value <= max;
  if (!(p.access in accessRules) || !(p.recovery in recoveryRules)) return 'Choose a forwarding rule.';
  if (!within(p.uncertainty, 0, 50)) return 'Egress radius must be 0 to 50%.';
  if (!Number.isInteger(p.limit) || !within(p.limit, 1, 512))
    return 'Enter a whole number from 1 to 512 for the hop limit.';
  if (!Number.isInteger(p.plane) || !within(p.plane, 0, s.planes))
    return 'Use 0 for no congestion or a plane from 1 to ' + s.planes + '.';
  if (p.plane && !(p.weight > 0 && p.weight <= 100)) return 'Status weight must be above 0 and at most 100%.';
  if (!trace) return '';
  if (!(p.placement in placements)) return 'Choose a placement rule.';
  if (p.placement === 'manual') {
    if (!within(p.via.length, 1, 50)) return 'Enter 1 to 50 transit checkpoints.';
    for (const [i, point] of p.via.entries()) {
      const prefix = 'Checkpoint ' + (i + 1) + ' needs ';
      if (!within(point.latitude, -90, 90)) return prefix + 'a latitude from −90° to 90°.';
      if (!within(point.longitude, -180, 180)) return prefix + 'a longitude from −180° to 180°.';
      if (!(point.km > 0 && point.km <= 20000)) return prefix + 'a radius above 0 and up to 20,000 km.';
    }
    return '';
  }
  if (!Number.isInteger(p.count) || !within(p.count, 1, 50))
    return 'Trace takes 1 to 50 intermediate targets.';
  if (p.placement !== 'june' && !(p.radius > 0 && p.radius <= 500))
    return 'Use a positive transit radius up to 500%.';
  if (p.placement === 'band' && !within(p.margin, 0, latitudeLimit(s)))
    return 'The latitude inset must be between 0° and ' + latitudeLimit(s) + '°.';
  return '';
}
