import { icon, type Icon } from './icons.ts';
import { algorithms } from './routing.ts';
import { meshes, stations } from './network.ts';
import { pad, presets, satelliteName, spacing, stagger, total } from './orbit.ts';
import { views, type Lab, type Mode } from './state.ts';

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
export const field = (id: string, label: string, value: number) =>
  `<label>${label}<input type="number" step="any" id="${id}" name="${id}" required value="${value}"></label>`;
const viewTools: Record<Mode, { icon: Icon; label: string; hint: string }> = {
  Constellation: { icon: 'globe', label: 'Overview', hint: 'Build a Walker constellation' },
  'Laser links': { icon: 'links', label: 'Laser links', hint: 'Inspect the network and handovers' },
  'Flight paths': { icon: 'orbit', label: 'Flight paths', hint: 'Trace an orbit and its ground track' },
  'Packet route': { icon: 'route', label: 'Packet route', hint: 'Compare routes and follow a packet' },
  Live: { icon: 'satellite', label: 'Live catalogue', hint: 'Explore a public catalogue' },
};

function viewToolbar() {
  return views
    .filter((view) => view !== 'Live')
    .map((view, index) => {
      const { icon: image, label, hint } = viewTools[view];
      return `<button type="button" data-view="${index}" aria-keyshortcuts="${index + 1}" title="${hint} (${index + 1})">${icon(image, 22)}${label}</button>`;
    })
    .join('');
}

export function panelHeading(lab: Lab) {
  const { label, icon: image } = viewTools[lab.mode];
  if (!lab.observing && lab.editing)
    return `<button id="configure">${icon('arrow', 17)}Back to ${label}</button>`;
  return `${icon(image, 20)}${label}`;
}

export function shellHTML() {
  return `
  <header>
    <div class="brand"><img src="${import.meta.env.BASE_URL}mark.svg" alt="" width="44" height="44"><div><strong>Walker Lab</strong><small>Satellite constellations</small></div></div>
    <nav aria-label="Data source">
      <button id="simulation" aria-pressed="true">${icon('cube', 17)}Simulation</button>
      <button id="live" aria-pressed="false">Live</button>
    </nav>
    <div class="actions"><button id="find" class="pill" aria-label="Find satellite">${icon('search')}<span>Find satellite</span><kbd>/</kbd></button>
    ${button('help', 'question', 'Guide and keyboard shortcuts', 20)}
    ${button('fullscreen', 'full', 'Full screen')}</div>
  </header>
  <main>
    <canvas id="sky" tabindex="0" aria-label="3D Earth and satellite constellation. Drag or use arrow keys to rotate. Scroll or press plus and minus to zoom. Home resets the camera. Select a satellite by clicking it or use Find satellite."></canvas>
    <div id="viewport" aria-hidden="true"></div>
    <div id="leader" hidden><div><b></b><small></small></div></div><div id="hover" hidden></div>
    <div id="shade"></div>
    <div id="views" class="glass" role="toolbar" aria-label="Simulation views" aria-orientation="horizontal">
      ${viewToolbar()}
    </div>
    <button id="expand" class="pill glass" aria-label="Show controls" aria-controls="panel" aria-keyshortcuts="h" title="Show controls (H)">${icon('controls')}<span>Controls</span></button>
    <aside id="panel" class="glass" aria-labelledby="panel-title">
      <div class="panel-top">
        <h2 id="panel-title"></h2>
        <button id="collapse" class="icon" title="Hide controls (H)" aria-label="Hide controls" aria-controls="panel">${icon('left', 20)}${icon('x', 20)}</button>
      </div>
      <div id="controls"></div>
    </aside>
    <div id="scope"></div>
    <div id="readout"><span>${icon('satellite')}<b id="sat-count"></b> satellites</span><i></i><span>${icon('clock', 16)}<b id="period"></b> orbit</span></div>
    <div id="toolbox">
      <div class="tools glass">${button('closer', 'plus', 'Zoom in') + button('farther', 'minus', 'Zoom out') + button('fit', 'fit', 'Reset camera')}</div>
      <div class="tools glass">${button('labels', 'tag', 'Toggle labels') + button('layers', 'layers', 'Visible layers')}</div>
    </div>
    <div id="legend"></div><button id="notice" class="pill" hidden>No route · Show options</button>
    <div id="live-dock" class="glass" hidden></div><div id="transport" class="glass">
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
    <div id="camera-tools">
      <button id="about" title="About the model">${icon('info', 17)}About the model</button>
      <button id="camera" class="pill glass" title="Camera presets" aria-controls="popup" aria-expanded="false">${icon('cube')}<span>Perspective</span>${icon('down', 15)}</button>
    </div>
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
    inclination: `The ground track reaches ${Math.min(s.inclination, 180 - s.inclination)}° north and south of the equator.`,
    phase: `Each successive plane advances its satellites by ${number(stagger(s))}° along their orbits. F ranges from 0 to ${s.planes - 1}.`,
    family: `${s.family} distributes ascending nodes over ${s.family === 'Delta' ? 360 : 180}°. Neighbouring planes are ${number(spacing(s))}° apart.`,
  };
  return hints[key] ?? hints.family;
}

function shellControls(lab: Lab) {
  const s = lab.shell;
  const names = Object.keys(presets);
  const chosen = names.find((n) => JSON.stringify(s) === JSON.stringify(presets[n]));
  const custom = lab.numbers || !chosen;
  const title = `<div class="preset">${icon('orbit', 18)}${select('preset', 'Constellation preset', [...names, 'Custom'], custom ? 'Custom' : chosen!)}</div>`;
  const info = `<div class="summary">${stat('Walker notation', symbol(lab), 'notation')}<p id="tip">${tip('family', lab)}</p></div>`;
  if (lab.numbers)
    return (
      title +
      `
        <form id="shell-form" class="fields" novalidate>
          <label>Walker family ${select('family', 'Walker family', ['Delta', 'Star'], s.family)}</label>
          ${field('altitude', 'Altitude (km)', s.altitude)}
          ${field('inclination', 'Inclination (°)', s.inclination)}
          ${field('planes', 'Orbital planes', s.planes)}
          ${field('slots', 'Satellites per plane', s.slots)}
          ${field('phase', 'Phasing factor F', s.phase)}
          <div class="section-title" id="draft" hidden>Unapplied changes<button id="discard" type="button">Discard</button></div>
          <p>Up to 8,192 satellites. F must be smaller than the plane count.</p>
          <p class="invalid" role="alert"></p>
          <button type="submit" class="primary">Apply constellation</button>
        </form>` +
      info
    );
  return (
    title +
    `
        ${choices('family', ['Walker Delta', 'Walker Star'], 'Walker ' + s.family)}
        <div class="ranges">
          ${range('altitude', 'Altitude', s.altitude, 100, s.altitude > 3000 ? 50000 : 3000, s.altitude % 10 ? 0.01 : 10, ' km')}
          ${range('inclination', 'Inclination', s.inclination, 0, s.inclination > 90 ? 180 : 90, 0.01, '°')}
          ${range('planes', 'Orbital planes', s.planes, 1, Math.min(Math.max(72, s.planes), Math.floor(8192 / s.slots)), 1)}
          ${range('slots', 'Satellites per plane', s.slots, 1, Math.min(Math.max(40, s.slots), Math.floor(8192 / s.planes)), 1)}
          ${range('phase', 'Phasing factor F', s.phase, 0, s.planes - 1, 1)}
        </div>` +
    info
  );
}

export function controlsHTML(lab: Lab) {
  if (lab.observing) return '';
  if (lab.view === 'Constellation' || lab.editing) {
    return `<section class="configuration">
      <div class="section-title">Constellation<button type="button" id="entry">${lab.numbers ? 'Sliders' : 'Enter values'}</button></div>
      ${shellControls(lab)}
    </section>`;
  }
  const name =
    Object.entries(presets).find(([, preset]) => JSON.stringify(lab.shell) === JSON.stringify(preset))?.[0] ??
    'Custom ' + lab.shell.family;
  return (
    `<div class="section-title shell-summary">
      <span><b>${name}</b>${number(lab.shell.altitude)} km</span>
      <button id="configure">${icon('controls', 14)}Edit shell</button>
    </div>` + viewControls(lab)
  );
}

function viewControls(lab: Lab) {
  const s = lab.shell;
  switch (lab.view) {
    case 'Constellation':
      return '';
    case 'Laser links': {
      const cfg = lab.settings;
      return `
        <div class="group"><div class="section-title">Peer assignment<button id="timing">Timing ${icon('right', 13)}</button></div>
        ${select('mesh', 'Peer assignment', [...meshes], cfg.mesh)}</div>
        <div class="group">
        ${toggle('along', '<em class="line mint"></em>In-plane', cfg.along)}
        ${toggle('cross', '<em class="line blue"></em>Cross-plane', cfg.cross)}
        ${toggle('fifth', '<em class="line violet"></em>Fifth laser', cfg.fifth)}
        </div>
        <div class="ranges">
        ${range('range', 'Laser range', cfg.range, 500, s.altitude > 3000 || cfg.range > 10000 ? 110000 : 10000, 100, ' km')}
        ${range('cutoff', 'Cross-plane cutoff', cfg.cutoff, 0, 90, 1, '°')}
        </div>
        <div class="link-stats">${stat('In-plane', '0', 'along-count') + stat('Across', '0', 'cross-count') + stat('Fifth', '0', 'fifth-count') + stat('Total', '0', 'active')}</div>
        <div class="event-box"><div class="section-title">Handovers <span id="event-time"></span></div>
          <div id="handover"></div>
          <button class="primary" id="watch">${cfg.fifth || cfg.mesh === 'Adaptive peers' ? 'Next handover' : 'Try a fifth-laser switch'} ${icon('next', 13)}</button>
        </div>`;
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
      const gcr = lab.algorithm === 'Greedy' || lab.algorithm === 'Trace';
      return `
      <div class="stations">
        <label>From${select('from', 'Sending station', places, lab.from)}</label>
        ${button('swap', 'swap', 'Swap stations')}
        <label>To${select('to', 'Receiving station', places, lab.to)}</label>
      </div>
      <div class="group">
        <div class="section-title">Routing algorithm<button id="compare">Compare ${icon('right', 13)}</button></div>
        <div class="select"><select id="algorithm" aria-label="Routing algorithm">${Object.entries(algorithms)
          .map(
            ([id, label]) =>
              `<option value="${id}" ${lab.algorithm === id ? 'selected' : ''}>${label}</option>`,
          )
          .join('')}</select>${icon('down', 15)}</div>
        <div class="section-title"><span><b id="departure-time">${clock(lab.time)}</b> departure</span><button id="options" class="${gcr ? 'gcr' : ''}">${gcr ? 'Configure GCR' : 'Settings'} ${icon('right', 13)}</button></div>
      </div>
      ${range('elevation', 'Minimum elevation', lab.elevation, 0, 60, 1, '°')}
      ${choices('playback', ['Packet', 'Moving mesh'], lab.rerouting ? 'Moving mesh' : 'Packet')}
      ${lab.replay ? toggle('follow', 'Follow packet', lab.follow) : ''}
      <div class="summary" id="trip"></div>
      <p class="fineprint">${lab.settings.mesh}${lab.settings.fifth ? ' + fifth laser' : ''} · ${lab.replay ? 'Fixed at departure.' : 'Play to recompute as the mesh changes.'} Delay counts propagation only.</p>`;
    }
  }
}

export function layerList(lab: Lab) {
  return (
    `<h3>Visible layers</h3>` +
    toggle('earth', 'Earth', lab.layers.earth) +
    toggle('grid', 'Latitude grid', lab.layers.grid) +
    toggle('rings', 'Orbital paths', lab.layers.rings) +
    (lab.observing ? '' : toggle('network', 'Laser links', lab.layers.network)) +
    (lab.routing ? '' : toggle('track', 'Ground track', lab.layers.track))
  );
}

export function aboutHTML() {
  return `
  <h2>About the model</h2>
  <p>Walker Lab is a teaching model. Its configurable Walker shells and lasers are simulated. Lighting stays relative to the camera.</p>
  <h3>Live catalogue</h3>
  <p>SGP4 projects public <a href="https://celestrak.org/NORAD/elements/" target="_blank" rel="noopener">CelesTrak</a> elements to UTC once per second. These estimates can drift, especially for stale elements or manoeuvring satellites. Grouping by altitude, inclination and node angle suggests plane populations. Real network links and operational assignments are unknown.</p>
  <h3>Read the Walker notation</h3>
  <p><b>i° : T/P/F</b> gives the inclination, total number of satellites, number of planes and phasing factor. The shift between planes is 360° × F / T. Delta spreads the ascending nodes around a full circle, Star around half a circle.</p>
  <h3>Motion and links</h3>
  <p>Each satellite follows a circular two-body orbit above a spherical Earth. The globe turns once per sidereal day. Drag, perturbations and collisions are omitted. Laser links pair adjacent slots. Across planes, choose fixed offsets, the thesis grid or adaptive peers. The optional fifth laser pairs satellites moving in opposite directions. A released peer appears red and an acquiring peer appears gold. A link needs range and an unobstructed line of sight.</p>
  <h3>What a packet sees</h3>
  <p>Ground stations connect above the chosen elevation unless a downlink restriction applies. Compare Dijkstra, breadth-first search, GCR Greedy, GCR Trace and DisCoRoute on a shared snapshot. Trace follows ordered ground targets. Greedy aims straight for the receiving station. The bright ring marks the acceptable nadir area. Use Configure GCR for weighted neighbour selection, ordered custom targets and local delivery recovery. The time shown uses the speed of light in vacuum. Processing and queueing delays are omitted.</p>
  <p class="credits">Earth imagery from NASA Earth Observatory, Blue Marble July 2004 and Black Marble 2016. <a href="https://github.com/ValiHar/Walker-Lab" target="_blank" rel="noopener">Source and credits ↗</a></p>`;
}
export function helpHTML() {
  return `<h2>Explore Walker Lab</h2>
  <p>Choose Overview, Laser links, Flight paths or Packet route in the bottom toolbar. All four views share one constellation. Open Controls to adjust the current view. Edit shell changes the constellation from any other view. Live pauses the simulation and opens a separate catalogue.</p>
  <p>Drag Earth to rotate. Scroll or pinch to zoom. Select a satellite to highlight its plane. Use the plane selector to isolate a slice of the shell.</p>
  <h3>Try a short experiment</h3>
  <ol><li>Compare Walker Delta and Walker Star with the same parameters. Look down from the North Pole.</li>
  <li>Enable laser links and shorten their range until the network splits.</li>
  <li>Trace two orbits in Flight paths and look for the westward shift.</li>
  <li>Load Adaptive Delta and choose Next handover in Laser links. Or try a fifth laser with Classroom Delta. Step one second at a time through the release and acquisition.</li>
  <li>Load Thesis Delta. In Packet route choose Compare, run Trace and inspect each relay. Use Configure GCR to edit each target, change how neighbours are ranked or test a downlink outage. Select Moving mesh to recalculate as the network moves.</li><li>Open Live and choose a public catalogue. Inspect an inferred shell, isolate a plane or draft a Walker model.</li></ol>
  <h3>Keyboard shortcuts</h3>
  <p>Tab to the view toolbar, use the arrows to move and press Enter to choose. Escape closes the current menu, editor or panel. With the globe focused, use the arrow keys to rotate, + and − to zoom, and Home to reset the camera.</p>
  ${stat('Play or pause', 'Space') + stat('Find satellite', '/') + stat('Step backward or forward', '←  →') + stat('Reset camera', 'R') + stat('Toggle controls', 'H') + stat('Simulation views', '1 – 4') + stat('Live catalogue', '5')}
  `;
}
