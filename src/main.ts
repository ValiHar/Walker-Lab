import './style.css';
import { icon, type Icon } from './icons.ts';
import {
  $,
  aboutHTML,
  clock,
  controlsHTML,
  helpHTML,
  layerList,
  number,
  panelLabels,
  scopeHTML,
  shellHTML,
  symbol,
  tip,
} from './layout.ts';
import { MU, R, coordinates, period, position, satelliteName, total, type Shell } from './orbit.ts';
import { Viewer } from './scene.ts';
import { Lab, views, type Frame, type Layers, type Scope } from './state.ts';

$('#app').innerHTML = shellHTML();
const lab = new Lab();
const main = $('main'),
  dialog = $<HTMLDialogElement>('dialog'),
  popup = $('#popup');
const canvas = $<HTMLCanvasElement>('#sky');
const mobile = matchMedia('(max-width: 930px), (max-height: 580px)');
function startViewer() {
  try {
    return new Viewer(canvas);
  } catch (error) {
    $('#app').innerHTML =
      '<div class="unsupported"><h2>Walker Lab needs WebGL 2</h2><p>Open the demo in a browser with hardware acceleration enabled.</p></div>';
    throw error;
  }
}
const viewer = startViewer();
const input = (id: string) => $<HTMLInputElement>('#' + id);
const pressed = (e: Element, on: boolean) => e.setAttribute('aria-pressed', String(on));
const write = (id: string, value: string) => {
  const el = $('#' + id);
  if (el && el.textContent !== value) el.textContent = value;
};
function fill(e: HTMLInputElement) {
  const f = (Number(e.value) - Number(e.min)) / (Number(e.max) - Number(e.min) || 1);
  e.style.setProperty('--fill', 100 * f + '%');
  if (e.dataset.unit !== undefined) {
    const text = number(+e.value) + e.dataset.unit;
    write(e.id + '-out', text);
    e.setAttribute('aria-valuetext', text);
  }
}
function draw() {
  const f = lab.frame();
  viewer.draw(lab, f);
  updateStatus(f);
}
function showPanel(shown: boolean) {
  main.classList.toggle('collapsed', !shown);
  $('#expand').setAttribute('aria-expanded', String(shown));
}
function changePanel() {
  const index = views.indexOf(lab.mode);
  $('#panel-title').innerHTML =
    icon((['controls', 'signal', 'orbit', 'signal'] as Icon[])[index]) + panelLabels[index];
  $('#expand span').textContent = panelLabels[index];
  $('#controls').innerHTML = controlsHTML(lab);
  $('#controls').querySelectorAll<HTMLInputElement>('input[type=range]').forEach(fill);
}
function showScope() {
  $('#scope').innerHTML = scopeHTML(lab);
}
function showLegend() {
  const entries: string[] = [];
  if (lab.routing) {
    entries.push('<i class="dot gold"></i>Packet', '<i class="line peach"></i>Route');
  } else {
    entries.push('<i class="dot white"></i>Satellite', '<i class="dot peach"></i>Selected plane');
    if (lab.layers.track) entries.push('<i class="line gold"></i>Ground track');
    else if (lab.layers.rings) entries.push('<i class="line mint"></i>Orbit');
  }
  $('#legend').innerHTML = entries.map((e) => '<span>' + e + '</span>').join('');
}
function updateUI() {
  document
    .querySelectorAll<HTMLElement>('[data-view]')
    .forEach((el, i) => pressed(el, views[i] === lab.mode));
  changePanel();
  showScope();
  showLegend();
  pressed($('#labels'), lab.layers.labels);
  const speeds = lab.routing ? [0.25, 0.5, 1, 2, 4] : [1, 10, 30, 60, 120, 300, 600];
  const rate = lab.routing ? lab.packetRate : lab.rate;
  $('#speed').innerHTML = speeds
    .map((v) => `<option value="${v}" ${rate === v ? 'selected' : ''}>${v}×</option>`)
    .join('');
  $('#seek').setAttribute('aria-label', lab.routing ? 'Packet progress' : 'Orbit time');
  $('#find').title = lab.routing ? 'Find a satellite in Constellation' : 'Find satellite';
  draw();
}
function updateStatus(f: Frame) {
  const s = lab.shell;
  const shown = f.visible.filter(Boolean).length;
  write('sat-count', shown === total(s) ? number(shown) : number(shown) + ' / ' + number(total(s)));
  write('period', (period(s) / 60).toFixed(1) + ' min');
  if (lab.mode === 'Laser links') {
    const visible = f.network.filter((e) => f.visible[e.a] && f.visible[e.b]);
    const cross = visible.filter((e) => e.cross).length;
    write('active', number(visible.length));
    write('along-count', number(visible.length - cross));
    write('cross-count', number(cross));
  } else if (lab.flight) {
    const { latitude, longitude } = coordinates(f.points[lab.selected]);
    write('latitude', Math.abs(latitude).toFixed(2) + '° ' + (latitude >= 0 ? 'N' : 'S'));
    write('longitude', Math.abs(longitude).toFixed(2) + '° ' + (longitude >= 0 ? 'E' : 'W'));
    write('velocity', Math.sqrt(MU / (R + s.altitude)).toFixed(2) + ' km/s');
  }
  const trip = f.route;
  if (trip) {
    const node = $('#trip');
    if (trip.error) {
      if (node.dataset.message !== trip.error) {
        node.dataset.message = trip.error;
        node.innerHTML = `<b>No route</b><p>${trip.error}</p><button class="primary" id="example">Load connected example</button>`;
      }
    } else if (f.packet) {
      const { a, b, hop } = f.packet;
      const title =
        lab.packetProgress === 1 ? 'Delivered to ' + lab.to : 'Hop ' + hop + ' of ' + (trip.stops.length - 1);
      const html = `<div class="stat"><span>${number(Math.round(trip.km))} km</span><b>${trip.ms.toFixed(2)} ms</b></div>
        <div class="hop"><small>${title}</small><strong>${a.name} → ${b.name}</strong></div><button id="itinerary">View all hops ${icon('right', 13)}</button>`;
      if (node.dataset.message !== html) {
        node.dataset.message = html;
        node.innerHTML = html;
      }
    }
    const follow = input('follow');
    follow.disabled = !!trip.error;
  }
  $('#notice').hidden = !trip?.error;
  const elapsed = lab.time / period(s);
  const progress = trip ? lab.packetProgress : elapsed - Math.max(0, Math.ceil(elapsed - 1e-10) - 1);
  write('time-name', trip ? 'Packet flight' : 'Orbit time');
  const current = trip ? (trip.ms * progress).toFixed(2) + ' ms' : clock(lab.time);
  write('time', current);
  const seek = input('seek');
  seek.value = String(progress);
  seek.setAttribute('aria-valuetext', current);
  fill(seek);
  for (const id of ['play', 'seek', 'back', 'forward', 'reset']) input(id).disabled = !!trip?.error;
  const play = $('#play');
  const label = lab.playing ? 'Pause' : trip && progress === 1 ? 'Replay' : 'Play';
  if (play.title !== label) {
    play.setAttribute('aria-label', label);
    play.title = label;
    play.innerHTML = icon(lab.playing ? 'pause' : 'play', 21);
  }
}
function setMode(index: number) {
  if (lab.mode === views[index]) {
    showPanel(true);
    return;
  }
  const leavingTracking = lab.routing || lab.follow;
  lab.setMode(views[index]);
  if (!mobile.matches) showPanel(true);
  if (lab.routing || lab.flight || leavingTracking) viewer.preset(23, 13);
  if (lab.flight) viewer.focus(position(lab.shell, lab.selected, lab.time));
  if (lab.routing || lab.flight || leavingTracking)
    cameraName(lab.routing ? 'Tracking' : lab.flight ? 'Selected' : 'Perspective');
  $('#panel').scrollTop = 0;
  updateUI();
}
function cameraName(name: string) {
  $('#camera span').textContent = name;
}
function unfollow() {
  lab.follow = false;
  if (input('follow')) input('follow').checked = false;
  cameraName('Free orbit');
}
function pick(id: number, center = false) {
  if (lab.routing) {
    lab.setMode('Constellation');
    cameraName('Free orbit');
  }
  lab.selected = id;
  if (center) {
    viewer.focus(position(lab.shell, id, lab.time));
    cameraName(lab.follow ? 'Tracking' : 'Selected');
  }
  updateUI();
}
viewer.onSelect = (id) => pick(id);
viewer.onDrag = unfollow;
function play() {
  if (input('play').disabled) return;
  if (lab.routing && lab.packetProgress >= 1) lab.packetProgress = 0;
  lab.playing = !lab.playing;
  draw();
}
function seek(progress: number) {
  lab.playing = false;
  if (lab.routing) lab.packetProgress = progress;
  else {
    const duration = period(lab.shell);
    const start = Math.max(0, Math.ceil(lab.time / duration - 1e-10) - 1);
    lab.time = (start + progress) * duration;
  }
  draw();
}
function step(dir: number) {
  if (input('play').disabled) return;
  lab.playing = false;
  const path = lab.routing ? lab.frame().route : undefined;
  if (path) {
    const targets = path.stops.map((x) => x.km / path.km);
    lab.packetProgress =
      dir === 1
        ? (targets.find((x) => x > lab.packetProgress + 1e-6) ?? 1)
        : (targets.reverse().find((x) => x < lab.packetProgress - 1e-6) ?? 0);
  } else lab.time = Math.max(0, lab.time + dir * 60);
  draw();
}
function fit() {
  unfollow();
  viewer.preset(23, 13);
  cameraName('Perspective');
}
function loadPreset(name: string) {
  lab.load(name);
  fit();
  lab.follow = lab.routing;
  if (lab.follow) cameraName('Tracking');
  updateUI();
}
function restartExample() {
  lab.from = 'Munich';
  lab.to = 'Sydney';
  lab.elevation = 10;
  lab.metric = 'Distance';
  loadPreset('Classroom Delta');
}

function markCustom() {
  const menu = $<HTMLSelectElement>('#preset');
  if (menu.options[0].value !== 'Custom') menu.add(new Option('Custom', 'Custom'), 0);
  menu.value = 'Custom';
}
function changeRange(target: HTMLInputElement) {
  fill(target);
  const key = target.id,
    value = target.valueAsNumber;
  if (key === 'seek') {
    seek(value);
    return;
  }
  if (key === 'range' || key === 'cutoff') lab.settings[key] = value;
  else if (key === 'revolutions') lab.revolutions = value;
  else if (key === 'elevation') {
    lab.elevation = value;
    lab.invalidate();
  } else {
    lab.updateShell({ [key]: value });
    const phase = input('phase');
    phase.max = String(lab.shell.planes - 1);
    phase.disabled = lab.shell.planes === 1;
    phase.value = String(lab.shell.phase);
    fill(phase);
    markCustom();
    write('notation', symbol(lab));
    write('tip', tip(key, lab));
    if (key === 'planes' || key === 'slots') showScope();
  }
  draw();
}

function option(key: string, value: string) {
  switch (key) {
    case 'family':
      lab.updateShell({ family: value.split(' ')[1] as Shell['family'] });
      break;
    case 'scope':
      lab.scope = value as Scope;
      break;
    case 'path':
      lab.pathOnly = value === 'Route only';
      break;
    case 'metric':
      lab.metric = value === 'Distance' ? 'Distance' : 'Hops';
      break;
  }
  const time = lab.packetProgress,
    playing = lab.playing;
  lab.invalidate();
  if (key === 'path') {
    lab.packetProgress = time;
    lab.playing = playing;
  }
  updateUI();
}
function toggle(target: HTMLInputElement) {
  const key = target.id,
    value = target.checked;
  if (key === 'follow') {
    lab.follow = value;
    cameraName(value ? 'Tracking' : 'Free orbit');
  } else if (key === 'along' || key === 'cross') {
    lab.settings[key] = value;
    lab.layers.network = true;
  } else if (key === 'showTrack') lab.layers.track = value;
  else if (key === 'showRings') lab.layers.rings = value;
  else {
    lab.layers[key as keyof Layers] = value;
    if (input('showTrack')) input('showTrack').checked = lab.layers.track;
    if (input('showRings')) input('showRings').checked = lab.layers.rings;
  }
  showLegend();
  draw();
}
function select(target: HTMLSelectElement) {
  const key = target.id,
    v = target.value;
  switch (key) {
    case 'from':
    case 'to': {
      const other = key === 'from' ? 'to' : 'from';
      if (lab[other] === v) lab[other] = lab[key];
      lab[key] = v;
      lab.invalidate();
      updateUI();
      break;
    }
    case 'plane':
      pick((+v - 1) * lab.shell.slots + (lab.selected % lab.shell.slots), true);
      break;
    case 'slot':
      pick(lab.plane * lab.shell.slots + (+v - 1), true);
      break;
    case 'preset':
      if (v !== 'Custom') loadPreset(v);
      break;
    case 'speed':
      if (lab.routing) lab.packetRate = +v;
      else lab.rate = +v;
      break;
  }
}

function showDialog(content: string) {
  lab.playing = false;
  draw();
  dialog.innerHTML = `<button class="icon" aria-label="Close dialog" id="close">${icon('x')}</button>${content}`;
  dialog.showModal();
  dialog.scrollTop = 0;
}
function find() {
  showDialog(
    `<h2>Find satellite</h2><input id="query" type="search" autocomplete="off" placeholder="Plane 03 or P03 S06" aria-label="Search plane or satellite"><div id="results"></div>`,
  );
  const search = input('query');
  function filter() {
    const query = search.value
      .toLowerCase()
      .replace(/plane/g, 'p')
      .replace(/satellite/g, 's')
      .replace(/[^a-z0-9]/g, '');
    const hits: string[] = [];
    for (let i = 0; i < total(lab.shell); i++) {
      const label = satelliteName(lab.shell, i),
        name = label.toLowerCase().replace(' · ', '');
      const unpadded = name.replace(/([ps])0/g, '$1');
      if (query && !name.includes(query) && !unpadded.includes(query)) continue;
      hits.push(
        `<button data-pick="${i}">${icon('satellite')}${label}<span>${icon('right', 14)}</span></button>`,
      );
    }
    $('#results').innerHTML = hits.join('') || '<p>No satellites match in this shell.</p>';
  }
  search.oninput = filter;
  search.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      document.querySelector<HTMLButtonElement>('[data-pick]')?.click();
    }
  };
  filter();
  search.focus();
}
function itinerary() {
  const path = lab.frame().route!;
  showDialog(`<h2>${lab.from} → ${lab.to}</h2><p>Choose a stop to position the packet there. The time at each stop counts propagation since departure.</p>
    <div id="results">${path.stops.map((stop, i) => `<button data-hop="${stop.km / path.km}">${i}. ${stop.name}<span>${((stop.km / path.km) * path.ms).toFixed(2)} ms</span></button>`).join('')}</div>`);
}
function closePopup() {
  popup.hidden = true;
  pressed($('#layers'), false);
  pressed($('#camera'), false);
}
function openPopup(id: string) {
  const close = popup.dataset.anchor === id && !popup.hidden;
  closePopup();
  if (close) return;
  popup.dataset.anchor = id;
  popup.innerHTML =
    id === 'layers'
      ? layerList(lab)
      : ['Perspective', 'North Pole', 'South Pole', 'Equator', 'Selected']
          .map((name, i) => `<button data-angle="${i}">${name}</button>`)
          .join('');
  pressed($('#' + id), true);
  popup.hidden = false;
}
function cameraPreset(i: number, name: string) {
  unfollow();
  if (i === 4) {
    const frame = lab.frame();
    viewer.focus(frame.packet?.at ?? frame.points[lab.selected]);
  } else viewer.preset([23, 89.999, -89.999, 0][i], i === 0 ? 13 : 0);
  cameraName(name);
  closePopup();
}
async function fullscreen() {
  if (document.fullscreenElement) await document.exitFullscreen();
  else await document.documentElement.requestFullscreen();
}
if (!document.fullscreenEnabled) $('#fullscreen').hidden = true;
document.onfullscreenchange = () => {
  $('#fullscreen').innerHTML = icon(document.fullscreenElement ? 'exit' : 'full');
};

const actions: Record<string, () => void> = {
  play,
  back: () => step(-1),
  forward: () => step(1),
  reset: () => {
    lab.playing = false;
    if (lab.routing) lab.packetProgress = 0;
    else lab.time = 0;
    draw();
  },
  find,
  change: find,
  close: () => dialog.close(),
  about: () => showDialog(aboutHTML()),
  help: () => showDialog(helpHTML()),
  notice: () => showPanel(true),
  expand: () => showPanel(true),
  collapse: () => showPanel(false),
  shade: () => showPanel(false),
  example: restartExample,
  itinerary,
  swap: () => {
    [lab.from, lab.to] = [lab.to, lab.from];
    lab.invalidate();
    updateUI();
  },
  closer: () => viewer.zoom(0.82),
  farther: () => viewer.zoom(1 / 0.82),
  fit,
  labels: () => {
    lab.layers.labels = !lab.layers.labels;
    pressed($('#labels'), lab.layers.labels);
    draw();
  },
  locate: () => pick(lab.selected, true),
  layers: () => openPopup('layers'),
  camera: () => openPopup('camera'),
  fullscreen,
};
document.addEventListener('click', (e) => {
  const target = e.target as HTMLElement;
  if (target === dialog) {
    const rect = dialog.getBoundingClientRect();
    if (e.clientX < rect.left || e.clientY < rect.top || e.clientX > rect.right || e.clientY > rect.bottom)
      dialog.close();
    return;
  }
  if (!target.closest('#popup,#camera,#layers')) closePopup();
  if (target.id === 'shade') showPanel(false);
  const btn = target.closest('button');
  if (!btn) return;
  const data = btn.dataset;
  if (data.view !== undefined) setMode(+data.view);
  else if (data.option) option(data.option, btn.textContent!);
  else if (data.pick !== undefined) {
    dialog.close();
    pick(+data.pick, true);
    if (mobile.matches) showPanel(false);
  } else if (data.hop !== undefined) {
    dialog.close();
    lab.follow = true;
    input('follow').checked = true;
    cameraName('Tracking');
    seek(+data.hop);
    if (mobile.matches) showPanel(false);
  } else if (data.angle !== undefined) cameraPreset(+data.angle, btn.textContent!);
  else actions[btn.id]?.();
});
document.addEventListener('input', (e) => {
  if (e.target instanceof HTMLInputElement && e.target.type === 'range') changeRange(e.target);
});
document.addEventListener('change', (e) => {
  if (e.target instanceof HTMLInputElement && e.target.type === 'checkbox') toggle(e.target);
  if (e.target instanceof HTMLSelectElement) select(e.target);
});
for (const event of ['pointerover', 'focusin']) {
  $('#controls').addEventListener(event, (e) => {
    const hint = (e.target as HTMLElement).closest<HTMLElement>('[data-hint]')?.dataset.hint;
    if (hint && lab.mode === 'Constellation') write('tip', tip(hint, lab));
  });
}
document.onkeydown = (e) => {
  if (dialog.open || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Escape') {
    closePopup();
    if (mobile.matches) showPanel(false);
    return;
  }
  if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement) return;
  if (e.key === '/') find();
  else if (e.key === ' ') {
    if (e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible') && e.target.id !== 'play')
      return;
    if (!e.repeat) play();
  } else if (e.key === 'ArrowRight') step(1);
  else if (e.key === 'ArrowLeft') step(-1);
  else if (e.key.toLowerCase() === 'h') showPanel(main.classList.contains('collapsed'));
  else if (e.key.toLowerCase() === 'r') fit();
  else if ('1234'.includes(e.key)) setMode(+e.key - 1);
  else return;
  e.preventDefault();
};
mobile.onchange = () => showPanel(!mobile.matches);
showPanel(!mobile.matches);
updateUI();
let last = performance.now();
function frame(now: number) {
  if (lab.playing || viewer.dirty) {
    lab.tick(Math.min((now - last) / 1000, 0.2));
    draw();
  }
  last = now;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
