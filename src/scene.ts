import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Brush, makeEarth, stars, type Ink } from './drawing.ts';
import { R, TAU, groundTrack, planeAt, satelliteName, scale, surface, total, type Vec } from './orbit.ts';
import { coordinates, length, mix } from './orbit.ts';
import { footprint } from './geographic.ts';
import { stations } from './network.ts';
import type { Body } from './catalog.ts';
import type { Frame, Lab, Layers } from './state.ts';

const lost: Ink = [1, 0.39, 0.39, 1],
  violet: Ink = [0.82, 0.59, 1, 0.76];
const mint: Ink = [0.64, 0.95, 0.87, 1],
  peach: Ink = [1, 0.72, 0.48, 1],
  gold: Ink = [1, 0.83, 0.37, 1];
const sky: Ink = [0.4, 0.74, 1, 0.75],
  white: Ink = [0.85, 1, 0.97, 1];
const faded = (color: Ink, alpha: number): Ink => [color[0], color[1], color[2], alpha];
const vector = (p: Vec) => new THREE.Vector3(...p).divideScalar(R);

export class Viewer {
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(40, 1, 0.002, 150);
  private renderer: THREE.WebGLRenderer;
  private controls: OrbitControls;
  private globe = makeEarth(() => {
    this.dirty = true;
  });
  private strokes = new Brush();
  private markers = new Brush(true);
  private grid = new Brush();
  private routeLinks = new THREE.Group();
  private tube = new THREE.CylinderGeometry(1, 1, 1, 10);
  private bright = new THREE.MeshBasicMaterial({ color: 0xffb354, depthWrite: false, transparent: true });
  private released = new THREE.MeshBasicMaterial({ color: 0xff666b, depthWrite: false, transparent: true });
  private connected = new THREE.MeshBasicMaterial({ color: 0x73ffcf, depthWrite: false, transparent: true });
  private passed = new THREE.MeshBasicMaterial({ color: 0xffebad, depthWrite: false, transparent: true });
  private label = document.querySelector<HTMLElement>('#leader')!;
  private hover = document.querySelector<HTMLElement>('#hover')!;
  private canvas: HTMLCanvasElement;
  private viewport = document.querySelector<HTMLElement>('#viewport')!;
  private width = 1;
  private height = 1;
  private available = 1;
  private labelFlipX = 0;
  private zoomFactor = 1;
  private fitDistance = 1;
  private start?: [number, number];
  private hits: { x: number; y: number; id: number; name: string }[] = [];
  dirty = true;
  onSelect = (id: number) => {
    void id;
  };
  onDrag = () => {};

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.camera.position.copy(vector(surface(23, 13)));
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enablePan = false;
    this.controls.enableDamping = false;
    this.controls.rotateSpeed = 0.55;
    this.controls.addEventListener('change', () => {
      this.dirty = true;
    });
    this.scene.add(
      stars(),
      this.globe,
      this.strokes.mesh,
      this.markers.mesh,
      this.grid.mesh,
      this.routeLinks,
    );
    this.grid.mesh.renderOrder = 0;
    for (let n = -75; n <= 75; n += 15) {
      this.grid.stroke(
        Array.from({ length: 181 }, (_, i) => surface(n, i * 2, R + 5)),
        faded(mint, 0.19),
      );
    }
    for (let n = -180; n < 180; n += 15) {
      this.grid.stroke(
        Array.from({ length: 91 }, (_, i) => surface(2 * i - 90, n, R + 5)),
        faded(mint, 0.19),
      );
    }
    this.grid.flush(1);
    const observe = new ResizeObserver(() => this.resize());
    observe.observe(canvas);
    observe.observe(this.viewport);
    this.resize();
    this.preset(23, 13);
    this.bindInput();
  }

  private bindInput() {
    this.canvas.addEventListener('pointerdown', (e) => {
      this.start = [e.clientX, e.clientY];
      this.hover.hidden = true;
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (this.start && Math.hypot(e.clientX - this.start[0], e.clientY - this.start[1]) > 4) {
        this.start = undefined;
        this.onDrag();
      }
      if (e.buttons || e.pointerType === 'touch') return;
      const hit = this.pick(e, 11);
      this.canvas.style.cursor = hit ? 'pointer' : 'grab';
      this.hover.hidden = !hit;
      if (hit) {
        this.hover.textContent = hit.name;
        this.hover.style.transform = `translate(${hit.x + 10}px,${hit.y - 34}px)`;
      }
    });
    this.canvas.addEventListener('pointerleave', () => {
      this.hover.hidden = true;
    });
    this.canvas.addEventListener('pointercancel', () => {
      this.start = undefined;
    });
    this.canvas.addEventListener('pointerup', (e) => {
      const hit = this.start && this.pick(e, e.pointerType === 'touch' ? 22 : 12);
      this.start = undefined;
      if (hit) this.onSelect(hit.id);
    });
  }
  private pick(e: PointerEvent, limit: number) {
    const box = this.canvas.getBoundingClientRect();
    let closest;
    for (const hit of this.hits) {
      const d = Math.hypot(e.clientX - box.left - hit.x, e.clientY - box.top - hit.y);
      if (d < limit) {
        closest = hit;
        limit = d;
      }
    }
    return closest;
  }

  private resize() {
    const box = this.canvas.getBoundingClientRect(),
      region = this.viewport.getBoundingClientRect();
    const w = (this.width = Math.max(1, box.width)),
      h = (this.height = Math.max(1, box.height));
    this.available = Math.max(1, Math.min(region.width, region.height)) / h;
    // Leave room for the label between its satellite and the sidebar on narrow screens.
    const space = box.right - region.left;
    this.labelFlipX = w - Math.min(space * 0.49, 235);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(w, h, false);
    this.camera.setViewOffset(
      w,
      h,
      w / 2 + box.left - region.left - region.width / 2,
      h / 2 + box.top - region.top - region.height / 2,
      w,
      h,
    );
    this.dirty = true;
  }

  viewpoint() {
    // Normalize by the fit distance so this also works after a panel or window resize.
    return this.camera.position.clone().divideScalar(this.fitDistance);
  }

  restore(point: THREE.Vector3) {
    this.camera.position.copy(point).multiplyScalar(this.fitDistance);
    this.dirty = true;
  }

  preset(latitude: number, longitude: number) {
    this.zoomFactor = 1;
    this.camera.position.copy(vector(surface(latitude, longitude))).multiplyScalar(this.fitDistance);
    this.controls.update();
    this.dirty = true;
  }

  zoom(factor: number) {
    this.camera.position.multiplyScalar(factor);
    this.controls.update();
    this.dirty = true;
  }

  rotate(north: number, east: number) {
    const { x, y, z } = this.camera.position;
    const { latitude, longitude } = coordinates([x, y, z]);
    this.focus(surface(Math.min(89.999, Math.max(-89.999, latitude + north)), longitude + east));
  }

  focus(point: Vec) {
    this.camera.position.copy(vector(point).setLength(this.camera.position.length()));
    this.controls.update();
    this.dirty = true;
  }

  private projections(point: Vec, hideBack: boolean) {
    const v = vector(point),
      ray = this.camera.position.clone().sub(v);
    if (hideBack) {
      const t = THREE.MathUtils.clamp(-v.dot(ray) / ray.lengthSq(), 0, 1);
      if (v.clone().addScaledVector(ray, t).lengthSq() < 0.99999) return;
    }
    const ndc = v.project(this.camera);
    if (Math.abs(ndc.z) > 1 || Math.abs(ndc.x) > 1 || Math.abs(ndc.y) > 1) return;
    return { x: ((1 + ndc.x) * this.width) / 2, y: ((1 - ndc.y) * this.height) / 2 };
  }

  private addLabel(point: Vec, name: string, sub: string, hideBack: boolean) {
    const spot = this.projections(point, hideBack);
    if (!spot || spot.y < 36 || spot.y > this.height - 52) return;
    this.label.hidden = false;
    this.label.classList.toggle('left', spot.x > this.labelFlipX);
    this.label.style.transform = `translate(${spot.x}px,${spot.y}px)`;
    this.label.querySelector('b')!.textContent = name;
    this.label.querySelector('small')!.textContent = sub;
  }

  private showHandover(lab: Lab, f: Frame) {
    const t = f.topology!;
    const id = lab.selected;
    const source = f.points[id];
    let segment = 0;
    for (const e of t.pending) {
      if (!f.visible[e.a] || !f.visible[e.b]) continue;
      this.strokes.line(f.points[e.a], f.points[e.b], faded(gold, 0.6));
    }
    for (const change of t.changes) {
      if (change.id !== id) continue;
      const { before, after } = change;
      if (before !== undefined && f.visible[before]) {
        const dest = f.points[before];
        for (let i = 0; i < 10; i++) {
          this.pathSegment(
            segment++,
            mix(source, dest, i / 10),
            mix(source, dest, (i + 0.54) / 10),
            false,
            this.released,
          );
        }
        this.markers.pen(dest, lost, 25);
      }
      if (after !== undefined && f.visible[after]) {
        const pair = (e: { a: number; b: number }) =>
          (e.a === id && e.b === after) || (e.b === id && e.a === after);
        const live = f.network.some(pair),
          pending = t.pending.some(pair);
        if (!live && !pending) continue;
        this.pathSegment(segment++, source, f.points[after], false, live ? this.connected : this.bright);
        this.markers.pen(f.points[after], live ? mint : gold, 30);
      }
    }
  }

  private showTargets(lab: Lab, f: Frame) {
    const path = f.route!,
      hop = f.packet!.hop;
    const index = lab.packetProgress === 1 && path.drop ? hop : hop - 1;
    const active = path.decisions[index]?.target;
    if (active === undefined) return;
    const coverage = footprint(lab.shell, lab.elevation);
    for (const [i, target] of path.checkpoints.entries()) {
      const center = scale(target.at, 1.002);
      const color = i === active ? mint : faded(i < active ? gold : sky, 0.73);
      this.markers.pen(center, color, i === active ? 25 : 14);
      const angle = (target.destination ? coverage - target.radius : target.radius) / R;
      // A radius at least half the circumference covers the entire Earth.
      if (angle >= Math.PI) continue;
      const { latitude, longitude } = coordinates(target.at);
      const north = surface(latitude + 90, longitude, 1),
        east = surface(0, longitude + 90, 1);
      const steps = lab.replay && i === active ? 128 : 64;
      const ring = Array.from({ length: steps + 1 }, (_, k) => {
        const offset = (TAU * k) / steps;
        return center.map(
          (v, j) =>
            v * Math.cos(angle) +
            (R + 14) * Math.sin(angle) * (north[j] * Math.cos(offset) + east[j] * Math.sin(offset)),
        ) as Vec;
      });
      this.strokes.stroke(ring, i === active && lab.replay ? mint : faded(color, 0.44));
      if (i !== active || !lab.replay) continue;
      const relay = path.stops[index].at;
      const sub = scale(relay, (R + 14) / length(relay));
      this.strokes.line(relay, sub, mint);
      this.markers.pen(sub, white, 15);
    }
  }

  private pathSegment(index: number, a: Vec, b: Vec, done: boolean, paint?: THREE.MeshBasicMaterial) {
    let mesh = this.routeLinks.children[index] as THREE.Mesh;
    if (!mesh) {
      mesh = new THREE.Mesh(this.tube, this.bright);
      mesh.renderOrder = 2;
      this.routeLinks.add(mesh);
    }
    mesh.visible = true;
    mesh.material = paint ?? (done ? this.passed : this.bright);
    const start = vector(a),
      end = vector(b);
    const direction = end.clone().sub(start);
    const size = (this.camera.position.length() / this.height) * 0.96;
    mesh.scale.set(size, direction.length(), size);
    mesh.position.copy(start.lerp(end, 0.5));
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  }

  private prepare(radius: number, layers: Layers, target?: Vec, packet = false) {
    this.zoomFactor = this.camera.position.length() / this.fitDistance;
    const tangent = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * this.available * 0.99;
    this.fitDistance = radius * Math.sqrt(1 + 1 / (tangent * tangent));
    this.controls.minDistance = radius + 0.045;
    this.controls.maxDistance = this.fitDistance * 2.35;
    this.camera.position.setLength(this.fitDistance * this.zoomFactor);
    if (target) this.focus(target);
    this.controls.update();
    this.camera.updateMatrixWorld();
    this.globe.visible = layers.earth;
    this.grid.mesh.visible = layers.grid;
    this.hits = [];
    this.label.hidden = true;
    this.label.classList.toggle('packet', packet);

    for (const mesh of this.routeLinks.children) mesh.visible = false;
  }
  private finish() {
    const dpi = this.renderer.getPixelRatio();
    this.strokes.flush(dpi);
    this.markers.flush(dpi);
    this.renderer.render(this.scene, this.camera);
    this.dirty = false;
  }

  drawLive(
    items: Body[],
    selected: Body | undefined,
    orbits: Vec[][],
    ground: Vec[],
    layers: Layers,
    follow: boolean,
  ) {
    let radius = 1.1;
    for (const item of items) radius = Math.max(radius, length(item.point) / R);
    this.prepare(radius, layers, follow ? selected?.point : undefined);
    const dense = items.length > 1000;
    for (const path of orbits) this.strokes.stroke(path, faded(mint, orbits.length > 15 ? 0.23 : 0.53));
    if (ground.length) this.strokes.stroke(ground, gold);
    for (const [id, b] of items.entries()) {
      const sel = b === selected;
      const plane = b.shell === selected?.shell && b.plane === selected.plane;
      const color = sel ? gold : plane ? peach : b.shell === selected?.shell ? white : faded(sky, 0.77);
      this.markers.pen(b.point, color, sel ? 23 : plane ? 15 : dense ? 6.6 : 12);
      const screen = this.projections(b.point, layers.earth);
      if (screen) this.hits.push({ ...screen, id, name: b.name });
    }
    if (layers.labels && selected && items.includes(selected))
      this.addLabel(
        selected.point,
        selected.name,
        'NORAD ' + selected.id + ' · ' + Math.round(length(selected.point) - R) + ' km',
        layers.earth,
      );
    this.finish();
  }
  draw(lab: Lab, f: Frame) {
    const { shell: s, layers, selected, plane, time } = lab;
    const radius = 1 + s.altitude / R;
    this.prepare(
      radius,
      layers,
      lab.follow ? (lab.routing ? f.packet?.at : f.points[selected]) : undefined,
      lab.replay,
    );
    const density = total(s) > 600 && lab.scope === 'All planes';
    const track = lab.routing ? undefined : f.points[selected];
    const radiusKm = R + s.altitude;
    if (layers.rings) {
      for (let p = 0; p < s.planes; p++) {
        if (!lab.showsPlane(p)) continue;
        const pos = planeAt(s, p, time);
        const ring = Array.from({ length: 193 }, (_, i) => pos((TAU * i) / 192));
        const active = plane === p && !lab.routing;
        this.strokes.stroke(ring, active ? peach : faded(mint, lab.flight ? 0.1 : density ? 0.17 : 0.44));
      }
    }
    if (layers.track && track) {
      const sub = scale(track, (R + 8) / radiusKm);
      const path = groundTrack(s, selected, time, lab.revolutions);
      this.strokes.stroke(
        path.map((p) => scale(p, (R + 8) / R)),
        gold,
      );
      this.strokes.line(track, sub, white);
      this.markers.pen(sub, gold, 19);
    }
    if (layers.network && !(lab.routing && lab.pathOnly && f.packet)) {
      for (const { a, b, cross, crossing } of f.network) {
        if (!f.visible[a] || !f.visible[b]) continue;
        const near = !lab.routing && (a === selected || b === selected);
        const alpha = lab.routing ? (density ? 0.085 : 0.24) : near ? 1 : density ? 0.44 : 0.79;
        this.strokes.line(f.points[a], f.points[b], faded(crossing ? violet : cross ? sky : mint, alpha));
      }
    }

    f.points.forEach((point, id) => {
      if (!f.visible[id]) return;
      const active = !lab.routing && id === selected;
      const hot = !lab.routing && Math.floor(id / s.slots) === plane;
      const dim = lab.routing || (lab.flight && !hot);
      const color = active ? white : hot ? peach : dim ? faded(mint, 0.53) : white;
      const size = active ? 22 : hot ? (density ? 12 : 16) : density ? 7 : dim ? 8 : 12;
      this.markers.pen(point, color, size);
      const screen = this.projections(point, layers.earth);
      if (screen && !lab.routing) this.hits.push({ ...screen, id, name: satelliteName(s, id) });
    });

    if (lab.mode === 'Laser links' && layers.network) this.showHandover(lab, f);
    if (lab.routing) {
      for (const city of [lab.from, lab.to]) this.markers.pen(scale(stations[city], 1.002), mint, 34);
      if (f.packet && f.route) {
        const { at, hop, a, b } = f.packet;
        if (lab.showCheckpoints) this.showTargets(lab, f);
        const stops = f.route.stops;
        for (let i = 1; i < stops.length; i++) {
          this.pathSegment(i - 1, stops[i - 1].at, stops[i].at, i < hop);
          if (i < stops.length - 1 || f.route.drop) this.markers.pen(stops[i].at, peach, 21);
        }
        if (lab.rerouting) {
          const relay = stops[Math.floor(stops.length / 2)];
          if (layers.labels)
            this.addLabel(
              relay.at,
              f.route.drop ? 'Dropped' : stops.length - 1 + ' hops',
              f.route.ms.toFixed(2) + ' ms',
              layers.earth,
            );
        } else {
          this.markers.pen(scale(at, 1.002), f.route.drop && lab.packetProgress === 1 ? lost : gold, 39);
          if (layers.labels)
            this.addLabel(
              at,
              lab.packetProgress === 1
                ? f.route.drop
                  ? 'Packet dropped'
                  : lab.to
                : 'Packet · ' + hop + ' / ' + (stops.length - 1),
              lab.packetProgress === 1 ? (f.route.drop ? b.name : 'Delivered') : a.name + ' → ' + b.name,
              layers.earth,
            );
        }
      }
    } else if (layers.labels && track) {
      this.addLabel(
        track,
        satelliteName(s, selected),
        lab.mode === 'Laser links' && f.topology?.changes.some((c) => c.id === selected)
          ? f.topology.pending.some((e) => e.a === selected || e.b === selected)
            ? 'Acquiring laser'
            : 'Link update'
          : s.altitude.toLocaleString('en-US') + ' km altitude',
        layers.earth,
      );
    }
    this.finish();
  }
}
