import { icon, type Icon } from './icons.ts';
import { stations } from './network.ts';
import { pad, presets, satelliteName, spacing, stagger, total } from './orbit.ts';
import { views, type Lab } from './state.ts';

export const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
export const number = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
export const clock = (sec: number) =>
  [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, Math.floor(sec) % 60].map(pad).join(':');
export const symbol = (lab: Lab) =>
  `${lab.shell.inclination}° : ${total(lab.shell)}/${lab.shell.planes}/${lab.shell.phase}`;
const button = (id: string, image: Icon, title: string, size = 18) =>
  `<button type="button" class="icon" id="${id}" title="${title}" aria-label="${title}">${icon(image, size)}</button>`;
const options = (values: string[], selected: string) =>
  values.map((v) => `<option ${v === selected ? 'selected' : ''}>${v}</option>`).join('');
const select = (id: string, label: string, values: string[], current: string) =>
  `<div class="select"><select id="${id}" aria-label="${label}">${options(values, current)}</select>${icon('down', 15)}</div>`;
const choices = (key: string, items: string[], value: string) =>
  `<div class="segments" role="group" aria-label="${key}">${items.map((item) => `<button data-option="${key}" aria-pressed="${item === value}">${item}</button>`).join('')}</div>`;
const toggle = (key: string, label: string, checked: boolean) =>
  `<label class="toggle"><span>${label}</span><input id="${key}" type="checkbox" ${checked ? 'checked' : ''}><i></i></label>`;
const stat = (key: string, value: string, id = '') =>
  `<div class="stat"><span>${key}</span><b ${id ? 'id="' + id + '"' : ''}>${value}</b></div>`;
const range = (key: string, label: string, n: number, min: number, max: number, step: number, unit = '') => `
  <label class="range" data-hint="${key}"><span>${label}<output id="${key}-out" for="${key}">${number(n)}${unit}</output></span>
  <input type="range" class="slider" id="${key}" min="${min}" max="${max}" step="${step}" value="${n}" data-unit="${unit}" ${max === min ? 'disabled' : ''}></label>`;
export const panelLabels = ['Parameters', 'Laser links', 'Flight paths', 'Packet route'];

export function shellHTML() {
  return `
  <header>
    <div class="brand"><img src="${import.meta.env.BASE_URL}mark.svg" alt="" width="44" height="44"><div><strong>Walker Lab</strong><small>Satellite constellations</small></div></div>
    <nav aria-label="Teaching view">${views.map((view, i) => `<button data-view="${i}" aria-pressed="${i === 0}">${view}</button>`).join('')}</nav>
    <div class="actions"><button id="find" class="pill" aria-label="Find satellite">${icon('search')}<span>Find satellite</span><kbd>/</kbd></button>
    ${button('help', 'question', 'Guide and keyboard shortcuts', 20)}
    ${button('fullscreen', 'full', 'Full screen')}</div>
  </header>
  <main>
    <canvas id="sky" aria-label="3D Earth and satellite constellation. Drag to rotate and scroll to zoom. Select a satellite by clicking it or use Find satellite."></canvas>
    <div id="viewport"></div>
    <div id="leader" hidden><div><b></b><small></small></div></div><div id="hover" hidden></div>
    <div id="shade"></div>
    <aside id="panel" class="glass" aria-label="Simulation controls">
      <div class="panel-top"><span id="panel-title"></span>${button('collapse', 'left', 'Hide controls', 16)}</div>
      <div id="controls"></div>
    </aside>
    <button id="expand" class="pill glass" aria-label="Show controls">${icon('controls')}<span>Parameters</span></button>
    <div id="scope"></div>
    <div id="readout"><span>${icon('satellite')}<b id="sat-count"></b> satellites</span><i></i><span>${icon('clock', 16)}<b id="period"></b> orbit</span></div>
    <div id="toolbox">
      <div class="tools glass">${button('closer', 'plus', 'Zoom in') + button('farther', 'minus', 'Zoom out') + button('fit', 'fit', 'Reset camera')}</div>
      <div class="tools glass">${button('labels', 'tag', 'Toggle labels') + button('layers', 'layers', 'Visible layers')}</div>
    </div>
    <div id="legend"></div><button id="notice" class="pill" hidden>No route · Show options</button>
    <button id="about">${icon('info', 17)}About the model</button>
    <div id="transport" class="glass">
      ${button('play', 'play', 'Play', 21)}
      <div id="timeline">
        <div class="time-head"><b id="time-name"></b><output id="time" for="seek"></output></div>
        <div class="seek-row">${button('back', 'previous', 'Step back', 15)}
        <input type="range" min="0" max="1" step="0.00001" value="0" id="seek" aria-label="Orbit time">
        ${button('forward', 'next', 'Step forward', 15)}</div>
      </div>
      <div class="speed"><select id="speed" aria-label="Playback speed"></select>${icon('down', 13)}</div>
      ${button('reset', 'reset', 'Rewind', 20)}
    </div>
    <button id="camera" class="pill glass">${icon('cube')}<span>Perspective</span>${icon('down', 15)}</button>
    <div id="popup" class="glass" hidden></div>
  </main>
  <dialog id="dialog"></dialog>
  `;
}

const selectNumbers = (id: string, label: string, count: number, current: number) =>
  select(
    id,
    label,
    Array.from({ length: count }, (_, i) => pad(i + 1)),
    pad(current + 1),
  );
export function scopeHTML(lab: Lab) {
  return lab.routing
    ? choices('path', ['Full shell', 'Route only'], lab.pathOnly ? 'Route only' : 'Full shell')
    : choices(
        'scope',
        lab.shell.planes < 3 ? ['All planes', '1 plane'] : ['All planes', '3 planes', '1 plane'],
        lab.scope,
      ) +
        `
      <div class="selection"><label>Plane ${selectNumbers('plane', 'Select plane', lab.shell.planes, lab.plane)}</label>
      <label>Sat ${selectNumbers('slot', 'Select satellite', lab.shell.slots, lab.selected % lab.shell.slots)}</label>
      ${button('locate', 'follow', 'Center selected satellite', 16)}</div>`;
}

export function tip(key: string, lab: Lab) {
  const s = lab.shell;
  const hints: Record<string, string> = {
    altitude: 'Higher satellites travel more slowly. Each can see a wider area of Earth.',
    planes: `Orbital planes are spaced ${number(spacing(s))}° apart in longitude at the ascending nodes.`,
    slots: `Satellites on each ring are separated by ${number(360 / s.slots)}° along the orbit.`,
    inclination: `The ground track reaches ${s.inclination}° north and south of the equator.`,
    phase: `Each successive plane advances its satellites by ${number(stagger(s))}° along their orbits. F ranges from 0 to ${s.planes - 1}.`,
    family: `${s.family} distributes ascending nodes over ${s.family === 'Delta' ? 360 : 180}°. Neighbouring planes are ${number(spacing(s))}° apart.`,
  };
  return hints[key] ?? hints.family;
}

export function controlsHTML(lab: Lab) {
  const s = lab.shell;
  switch (lab.mode) {
    case 'Constellation': {
      const names = Object.keys(presets);
      const chosen = names.find((n) => JSON.stringify(s) === JSON.stringify(presets[n]));
      return `
        <div class="preset">${icon('orbit', 18)}${select('preset', 'Constellation preset', chosen ? names : ['Custom', ...names], chosen ?? 'Custom')}</div>
        ${choices('family', ['Walker Delta', 'Walker Star'], 'Walker ' + s.family)}
        <div class="ranges">
          ${range('altitude', 'Altitude', s.altitude, 300, s.altitude > 3000 ? 30000 : 3000, 10, ' km')}
          ${range('inclination', 'Inclination', s.inclination, 0, 90, 0.1, '°')}
          ${range('planes', 'Orbital planes', s.planes, 1, 72, 1)}
          ${range('slots', 'Satellites per plane', s.slots, 2, 40, 1)}
          ${range('phase', 'Phasing factor F', s.phase, 0, s.planes - 1, 1)}
        </div>
        <div class="summary">${stat('Walker notation', symbol(lab), 'notation')}<p id="tip">${tip('family', lab)}</p></div>`;
    }
    case 'Laser links': {
      const cfg = lab.settings;
      return `
        <p>Each satellite can connect to two neighbours in its plane and one in each adjacent plane. Counts reflect the visible planes.</p>
        ${toggle('along', '<em class="line mint"></em>In-plane', cfg.along)}
        ${toggle('cross', '<em class="line blue"></em>Cross-plane', cfg.cross)}
        <div class="ranges">
        ${range('range', 'Laser range', cfg.range, 500, s.altitude > 3000 || cfg.range > 10000 ? 60000 : 10000, 100, ' km')}
        ${range('cutoff', 'Cross-plane cutoff', cfg.cutoff, 0, 90, 1, '°')}
        </div>
        <div class="summary">${stat('Active links', '0', 'active') + stat('In-plane', '0', 'along-count') + stat('Cross-plane', '0', 'cross-count')}</div>
        <p>Cross-plane links stop above the cutoff latitude in either hemisphere. Earth blocks links through the globe.${s.family === 'Star' ? ' The Star seam stays open.' : ''}</p>`;
    }
    case 'Flight paths':
      return `
        <div class="selected">${icon('satellite', 21)}<b>${satelliteName(s, lab.selected)}</b><button id="change">Change</button></div>
        ${toggle('follow', 'Follow satellite', lab.follow)}
        ${toggle('showRings', '<em class="line peach"></em>Orbital paths', lab.layers.rings)}
        ${toggle('showTrack', '<em class="line gold"></em>Ground track', lab.layers.track)}
        <div class="ranges">${range('revolutions', 'Orbits ahead', lab.revolutions, 1, 4, 1)}</div>
        <div class="summary">${stat('Latitude', '', 'latitude') + stat('Longitude', '', 'longitude') + stat('Orbital speed', '', 'velocity') + stat('Altitude', number(s.altitude) + ' km')}</div>
        <p>The yellow curve traces the point directly below the satellite. Earth rotates under each orbit, shifting the next track westward.</p>`;
    case 'Packet route': {
      const places = Object.keys(stations);
      return `
      <div class="stations">
        <label>From${select('from', 'Sending station', places, lab.from)}</label>
        ${button('swap', 'swap', 'Swap stations')}
        <label>To${select('to', 'Receiving station', places, lab.to)}</label>
      </div>
      ${choices('metric', ['Distance', 'Hops'], lab.metric)}
      <div class="ranges">${range('elevation', 'Minimum elevation', lab.elevation, 0, 45, 1, '°')}</div>
      ${toggle('follow', 'Follow packet', lab.follow)}
      <div class="summary" id="trip"></div>
      <p class="fineprint">Play to trace one packet in slow motion. Positions freeze at <b>${clock(lab.time)}</b>. Only propagation time is counted.</p>`;
    }
  }
}

export function layerList(lab: Lab) {
  return (
    `<h3>Visible layers</h3>` +
    toggle('earth', 'Earth', lab.layers.earth) +
    toggle('grid', 'Latitude grid', lab.layers.grid) +
    toggle('rings', 'Orbital paths', lab.layers.rings) +
    toggle('network', 'Laser links', lab.layers.network) +
    (lab.routing ? '' : toggle('track', 'Ground track', lab.layers.track))
  );
}

export function aboutHTML() {
  return `
  <h2>About the model</h2>
  <p>Walker Lab is a teaching model. The satellites and links are simulated. The lighting stays relative to the camera so the foreground remains visible.</p>
  <h3>Read the Walker notation</h3>
  <p><b>i° : T/P/F</b> gives the inclination, total number of satellites, number of planes and phasing factor. The shift between planes is 360° × F / T. Delta spreads the ascending nodes around a full circle, Star around half a circle.</p>
  <h3>Motion and links</h3>
  <p>Each satellite follows a circular two-body orbit above a spherical Earth. The globe turns once per sidereal day. Drag, perturbations and collisions are omitted. Laser links pair adjacent slots and match neighbouring planes by average separation. A link needs range and an unobstructed line of sight.</p>
  <h3>What a packet sees</h3>
  <p>Ground stations connect above the chosen elevation. The shortest route uses distance or hop count on a fixed snapshot. The time shown uses the speed of light in vacuum. Processing and queueing delays are omitted.</p>
  <p class="credits">Earth imagery from NASA Earth Observatory, Blue Marble July 2004 and Black Marble 2016. <a href="https://github.com/ValiHar/Walker-Lab" target="_blank" rel="noopener">Source and credits ↗</a></p>`;
}
export function helpHTML() {
  return `<h2>Explore Walker Lab</h2>
  <p>Drag Earth to rotate. Scroll or pinch to zoom. Select a satellite to highlight its plane. Use the plane selector to isolate a slice of the shell.</p>
  <h3>Try a short experiment</h3>
  <ol><li>Compare Walker Delta and Walker Star with the same parameters. Look down from the North Pole.</li>
  <li>Enable laser links and shorten their range until the network splits.</li>
  <li>Trace two orbits in Flight paths and look for the westward shift.</li>
  <li>Restore Classroom Delta. Open Packet route and press play. Use the step controls to pause at each relay.</li></ol>
  <h3>Keyboard shortcuts</h3>
  ${stat('Play or pause', 'Space') + stat('Find satellite', '/') + stat('Step backward or forward', '←  →') + stat('Reset camera', 'R') + stat('Toggle controls', 'H') + stat('Teaching views', '1 – 4')}
  `;
}
