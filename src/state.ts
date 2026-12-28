import { constellation, presets, total, type Shell, type Vec } from './orbit.ts';
import { defaults, type Link, type Settings } from './network.ts';
import { route, packetAt, type Route, type Algorithm } from './routing.ts';
import { defaultPolicy, thesisPolicy, latitudeLimit, type Downlinks } from './policy.ts';
import { Scheduler, type Topology } from './topology.ts';

export const views = ['Constellation', 'Laser links', 'Flight paths', 'Packet route', 'Live'] as const;
export type Mode = (typeof views)[number];
export type SimulationView = Exclude<Mode, 'Live'>;
type Overlay = Pick<Layers, 'network' | 'rings' | 'track'>;
const initialOverlays = (): Record<SimulationView, Overlay> => ({
  Constellation: { network: false, rings: true, track: false },
  'Laser links': { network: true, rings: false, track: false },
  'Flight paths': { network: false, rings: true, track: true },
  'Packet route': { network: true, rings: false, track: false },
});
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
  topology?: Topology;
  route?: Route;
  packet?: ReturnType<typeof packetAt>;
};

export class Lab {
  view: SimulationView = 'Constellation';
  observing = false;
  get mode(): Mode {
    return this.observing ? 'Live' : this.view;
  }
  editing = false;
  private overlays = initialOverlays();
  private saved?: { layers: Layers; follow: boolean };
  private liveLayers: Layers = {
    labels: true,
    rings: true,
    network: false,
    grid: false,
    earth: true,
    track: false,
  };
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
  algorithm: Algorithm = 'Distance';
  policy = { ...defaultPolicy };
  downlinks: Downlinks = 'all';
  scheduler = new Scheduler();
  showCheckpoints = true;
  numbers = false;
  rerouting = false;
  get replay() {
    return this.routing && !this.rerouting;
  }

  elevation = 10;
  private snapshot?: Frame;
  private packetFollow = true;
  private departure?: string;

  // Other views can advance the clock or edit the links while a packet is paused.
  private departureKey() {
    return JSON.stringify([this.time, this.settings]);
  }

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
    if (mode === this.mode) return;
    if (mode === 'Live') {
      // The public catalogue owns a separate clock and display. Leave the
      // complete simulation, including a paused packet, at its current time.
      this.saved = { layers: this.layers, follow: this.follow };
      this.observing = true;
      this.playing = this.follow = false;
      this.layers = this.liveLayers;
      return;
    }
    if (this.saved) {
      this.observing = false;
      this.layers = this.saved.layers;
      this.follow = this.saved.follow;
      this.saved = undefined;
      if (mode === this.view) return;
    }
    const { network, rings, track } = this.layers;
    this.overlays[this.view] = { network, rings, track };
    const wasPacket = this.routing;
    if (this.replay) {
      this.packetFollow = this.follow;
      this.departure = this.departureKey();
    }
    this.view = mode;
    this.editing = false;
    Object.assign(this.layers, this.overlays[mode]);
    this.follow = this.replay && this.packetFollow;
    if (this.routing || wasPacket) this.playing = false;
    if (this.replay && this.departure !== this.departureKey()) this.invalidate();
  }

  updateShell(change: Partial<Shell>) {
    const plane = this.plane,
      slot = this.selected % this.shell.slots;
    Object.assign(this.shell, change);
    const s = this.shell;
    s.phase = Math.min(s.planes - 1, s.phase);
    if (this.policy.plane > s.planes) this.policy.plane = 0;
    this.policy.margin = Math.min(this.policy.margin, latitudeLimit(s));
    if (s.planes < 3 && this.scope === '3 planes') this.scope = 'All planes';
    this.selected = Math.min(plane, s.planes - 1) * s.slots + Math.min(s.slots - 1, slot);
    this.invalidate();
  }

  load(name: string) {
    this.time = 0;
    this.selected = 2;
    this.playing = false;
    this.updateShell(presets[name]);
    this.numbers = false;
    const thesis = name === 'Thesis Delta';
    this.elevation = thesis ? 25 : 10;
    this.from = thesis ? 'TUM' : 'Munich';
    this.to = 'Sydney';
    this.policy = { ...(thesis ? thesisPolicy : defaultPolicy) };
    this.downlinks = 'all';
    this.algorithm = thesis ? 'Trace' : 'Distance';
    this.scope = 'All planes';
    this.settings = { ...defaults, range: this.shell.altitude > 10000 ? 45000 : defaults.range };
    if (thesis) this.settings.mesh = 'Thesis mesh';
    if (name === 'Adaptive Delta') Object.assign(this.settings, { mesh: 'Adaptive peers', range: 7000 });
    this.overlays = initialOverlays();
    Object.assign(this.layers, this.overlays[this.view]);
    this.rerouting = false;
    this.packetFollow = true;
    this.follow = this.replay;
  }

  setPathOnly(value: boolean) {
    this.pathOnly = value;
    this.snapshot = undefined;
  }

  invalidate() {
    this.departure = undefined;
    this.snapshot = undefined;
    this.packetProgress = 0;
    if (this.routing) this.playing = false;
  }

  tick(dt: number) {
    if (!this.playing) return;
    if (this.replay) {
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

  // A separate scheduler prevents previews and comparisons from advancing
  // a paused simulation or invalidating the current packet.
  experiment() {
    const trial = new Lab();
    trial.setMode('Packet route');
    trial.shell = { ...this.shell };
    trial.settings = { ...this.settings };
    trial.from = this.from;
    trial.to = this.to;
    trial.time = this.time;
    trial.algorithm = this.algorithm;
    trial.elevation = this.elevation;
    trial.policy = { ...this.policy, via: this.policy.via.map((point) => ({ ...point })) };
    trial.downlinks = this.downlinks;
    return trial;
  }

  plan(f: Frame, algorithm = this.algorithm, policy = this.policy) {
    return route(
      this.shell,
      f.points,
      f.network,
      this.from,
      this.to,
      algorithm,
      this.elevation,
      this.time,
      policy,
      this.settings.mesh,
      this.downlinks,
    );
  }

  frame(): Frame {
    if (this.replay && this.snapshot) {
      const f = this.snapshot;
      if (f.route?.stops.length) f.packet = packetAt(f.route, this.packetProgress);
      return f;
    }
    const s = this.shell,
      points = constellation(s, this.time);
    const topology =
      this.layers.network || this.routing || this.mode === 'Laser links'
        ? this.scheduler.at(s, this.settings, this.time, points)
        : undefined;
    const network = topology?.network ?? [];
    const visible = Array.from({ length: total(s) }, (_, id) => this.showsPlane(Math.floor(id / s.slots)));
    const f: Frame = { points, visible, network, topology };
    if (this.routing) {
      f.route = this.plan(f);
      if (f.route.stops.length) {
        f.packet = packetAt(f.route, this.packetProgress);
        if (this.pathOnly) {
          const ids = new Set(f.route.stops.map((x) => x.id));
          f.visible = visible.map((_, id) => ids.has(id));
        }
      }
      if (this.replay) this.snapshot = f;
    }
    return f;
  }
}
