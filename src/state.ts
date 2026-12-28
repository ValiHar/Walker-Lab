import { constellation, presets, total, type Shell, type Vec } from './orbit.ts';
import {
  defaults,
  links,
  packetAt,
  pairs,
  route,
  type Link,
  type Metric,
  type Route,
  type Settings,
} from './network.ts';

export const views = ['Constellation', 'Laser links', 'Flight paths', 'Packet route'] as const;
export type Mode = (typeof views)[number];
export type Scope = 'All planes' | '3 planes' | '1 plane';
export type Layers = {
  labels: boolean;
  rings: boolean;
  network: boolean;
  grid: boolean;
  earth: boolean;
  track: boolean;
};
export type Frame = {
  points: Vec[];
  visible: boolean[];
  network: Link[];
  route?: Route;
  packet?: ReturnType<typeof packetAt>;
};

export class Lab {
  mode: Mode = 'Constellation';
  shell: Shell = { ...presets['Classroom Delta'] };
  settings: Settings = { ...defaults };
  layers: Layers = { labels: true, rings: true, network: false, grid: false, earth: true, track: false };
  scope: Scope = 'All planes';
  pathOnly = false;
  selected = 2;
  time = 0;
  rate = 60;
  playing = false;
  packetProgress = 0;
  packetRate = 1;
  follow = false;
  revolutions = 1;
  from = 'Munich';
  to = 'Sydney';
  metric: Metric = 'Distance';
  elevation = 10;
  private candidates = pairs(this.shell);
  private snapshot?: Frame;

  get routing() {
    return this.mode === 'Packet route';
  }
  get plane() {
    return Math.floor(this.selected / this.shell.slots);
  }
  get flight() {
    return this.mode === 'Flight paths';
  }

  setMode(mode: Mode) {
    const wasPacket = this.routing;
    this.mode = mode;
    this.layers.rings = mode === 'Constellation' || this.flight;
    this.layers.network = mode === 'Laser links' || this.routing;
    this.layers.track = this.flight;
    this.follow = false;
    if (this.routing || wasPacket) this.playing = false;
    if (this.routing) this.follow = true;
    this.invalidate();
  }

  updateShell(change: Partial<Shell>) {
    const plane = this.plane,
      slot = this.selected % this.shell.slots;
    Object.assign(this.shell, change);
    const s = this.shell;
    s.phase = Math.min(s.planes - 1, s.phase);
    if (s.planes < 3 && this.scope === '3 planes') this.scope = 'All planes';
    this.selected = Math.min(plane, s.planes - 1) * s.slots + Math.min(s.slots - 1, slot);
    this.candidates = pairs(s);
    this.invalidate();
  }

  load(name: string) {
    this.time = 0;
    this.selected = 2;
    this.playing = false;
    this.updateShell(presets[name]);
    this.scope = 'All planes';
    this.settings = { ...defaults, range: this.shell.altitude > 10000 ? 45000 : defaults.range };
    this.layers.rings = this.mode === 'Constellation' || this.flight;
    this.layers.network = this.mode === 'Laser links' || this.routing;
    this.layers.track = this.flight;
    this.follow = this.routing;
  }

  invalidate() {
    this.snapshot = undefined;
    this.packetProgress = 0;
    if (this.routing) this.playing = false;
  }

  tick(dt: number) {
    if (!this.playing) return;
    if (this.routing) {
      this.packetProgress = Math.min(1, this.packetProgress + (dt * this.packetRate) / 12);
      if (this.packetProgress >= 1) this.playing = false;
    } else {
      this.time += this.rate * dt;
    }
  }

  showsPlane(p: number) {
    if (this.routing || this.scope === 'All planes') return true;
    const distance = Math.abs(p - this.plane);
    if (this.scope === '1 plane') return distance === 0;
    if (this.shell.family === 'Delta') return distance <= 1 || distance === this.shell.planes - 1;
    // At a Star boundary, keep the slice together without crossing the seam.
    const first = Math.max(0, Math.min(this.plane - 1, this.shell.planes - 3));
    return p >= first && p < first + 3;
  }

  frame(): Frame {
    if (this.routing && this.snapshot) {
      const f = this.snapshot;
      if (f.route?.stops.length) f.packet = packetAt(f.route, this.packetProgress);
      return f;
    }
    const s = this.shell,
      points = constellation(s, this.time);
    const network =
      this.layers.network || this.routing || this.mode === 'Laser links'
        ? links(points, this.candidates, this.settings)
        : [];
    const visible = Array.from({ length: total(s) }, (_, id) => this.showsPlane(Math.floor(id / s.slots)));
    const f: Frame = { points, visible, network };
    if (this.routing) {
      f.route = route(s, points, network, this.from, this.to, this.metric, this.elevation);
      if (f.route.stops.length) {
        f.packet = packetAt(f.route, this.packetProgress);
        if (this.pathOnly) {
          const ids = new Set(f.route.stops.map((x) => x.id));
          f.visible = visible.map((_, id) => ids.has(id));
        }
      }
      this.snapshot = f;
    }
    return f;
  }
}
