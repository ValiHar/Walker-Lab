import './style.css';
import { sources, type Group } from './feed.ts';
import { LiveView } from './live-view.ts';
import { comparison, itineraryHTML, linkInfo, linkOptions, tripInfo } from './inspection.ts';
import { traceProfiles } from './policy.ts';
import { inspectOrbit } from './sweep.ts';
import { editRoute } from './route-editor.ts';
import type { Algorithm } from './routing.ts';
import type { Mesh } from './network.ts';
import { validateShell } from './orbit.ts';
import { icon } from './icons.ts';
import {
  $,
  aboutHTML,
  clock,
  controlsHTML,
  helpHTML,
  layerList,
  number,
  panelHeading,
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
const phone = matchMedia('(max-width: 479px), (max-width: 610px) and (min-height: 521px)');
const toolbar = $('#views');
const tools = [...toolbar.querySelectorAll('button')];
let shellDraft: Record<string, string> | undefined;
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
const live = new LiveView(lab, viewer);
live.dialog = showDialog;
live.closePanel = () => {
  if (mobile.matches) showPanel(false);
};
live.useEstimate = (shell) => {
  lab.numbers = true;
  shellDraft = Object.fromEntries(Object.entries(shell).map(([key, value]) => [key, String(value)]));
  setMode(0);
  showPanel(true);
  write('tip', 'Draft from Live. The phase is unknown. Apply to replace the current shell.');
};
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
  if (lab.observing) {
    live.draw();
    return;
  }
  const f = lab.frame();
  viewer.draw(lab, f);
  updateStatus(f);
}
const panelScroll = new Map<string, number>();
function rememberScroll() {
  if (!lab.editing && !main.classList.contains('collapsed')) {
    panelScroll.set(lab.mode, $('#panel').scrollTop);
  }
}
function showPanel(shown: boolean, moveFocus = false) {
  if (!shown) rememberScroll();
  const opening = shown && main.classList.contains('collapsed');
  main.classList.toggle('collapsed', !shown);
  if (opening && !lab.editing) $('#panel').scrollTop = panelScroll.get(lab.mode) ?? 0;
  canvas.tabIndex = mobile.matches && shown ? -1 : 0;
  $('#expand').setAttribute('aria-expanded', String(shown));
  if (moveFocus) $(shown ? '#collapse' : '#expand').focus();
}

// Keep the toolbar mounted across control updates. Tab enters at the selected
// view, then arrow keys explore the tools without changing the simulation.
function tabStop(target: HTMLButtonElement) {
  for (const tool of tools) tool.tabIndex = tool === target ? 0 : -1;
}
function orientToolbar() {
  toolbar.setAttribute('aria-orientation', phone.matches ? 'horizontal' : 'vertical');
}
phone.onchange = orientToolbar;
orientToolbar();
toolbar.onkeydown = (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const i = tools.indexOf(event.target as HTMLButtonElement);
  const next: Record<string, number> = {
    ArrowDown: i + 1,
    ArrowRight: i + 1,
    ArrowUp: i - 1,
    ArrowLeft: i - 1,
    Home: 0,
    End: tools.length - 1,
  };
  if (!(event.key in next)) return;
  event.preventDefault();
  event.stopPropagation();
  const target = tools[(next[event.key] + tools.length) % tools.length];
  tabStop(target);
  target.focus();
};
toolbar.addEventListener('focusout', (event) => {
  if (!toolbar.contains(event.relatedTarget as Node | null)) tabStop(tools[views.indexOf(lab.view)]);
});

function changePanel() {
  const index = views.indexOf(lab.mode);
  toolbar.hidden = lab.observing;
  if (!lab.observing) {
    tools.forEach((tool, i) => pressed(tool, index === i));
    tabStop(tools[index]);
  }
  main.dataset.view = String(index);
  const active = document.activeElement;
  const restore = active && $('#panel').contains(active) ? active.id : '';
  $('#panel-title').innerHTML = panelHeading(lab);
  $('#expand span').textContent = lab.observing ? 'Catalogue' : 'Controls';
  $('#controls').innerHTML = controlsHTML(lab);
  $('#controls').querySelectorAll<HTMLInputElement>('input[type=range]').forEach(fill);
  if (shellDraft && $('#shell-form')) {
    for (const [key, value] of Object.entries(shellDraft)) input(key).value = value;
    $('#draft').hidden = false;
  } else if (shellDraft && $('#entry')) write('entry', 'Resume draft');
  if (restore) document.getElementById(restore)?.focus({ preventScroll: true });
}
function showScope() {
  const active = document.activeElement as HTMLElement | null;
  const restore = active && $('#scope').contains(active);
  $('#scope').innerHTML = scopeHTML(lab);
  if (restore) {
    if (active.id) document.getElementById(active.id)?.focus();
    else $('#scope [aria-pressed="true"]').focus();
  }
}
function showLegend() {
  if (lab.observing) return;
  const entries: string[] = [];
  if (lab.routing) {
    if (lab.replay) entries.push('<i class="dot gold"></i>Packet');
    entries.push('<i class="line peach"></i>Route');
    if (lab.replay && lab.showCheckpoints && ['Greedy', 'Trace'].includes(lab.algorithm))
      entries.push('<i class="line mint"></i>Current target');
  } else if (lab.mode === 'Laser links') {
    entries.push(
      '<i class="line lost"></i>Released',
      '<i class="line gold"></i>Acquiring',
      '<i class="line mint"></i>Connected',
    );
  } else {
    entries.push('<i class="dot white"></i>Satellite', '<i class="dot peach"></i>Selected plane');
    if (lab.layers.track) entries.push('<i class="line gold"></i>Ground track');
    else if (lab.layers.rings) entries.push('<i class="line mint"></i>Orbit');
  }
  $('#legend').innerHTML = entries.map((e) => '<span>' + e + '</span>').join('');
}
function updateUI() {
  pressed($('#simulation'), !lab.observing);
  pressed($('#live'), lab.observing);
  pressed($('#labels'), lab.layers.labels);
  changePanel();
  $('#transport').hidden = lab.observing;
  $('#live-dock').hidden = !lab.observing;
  if (lab.observing) {
    $('#notice').hidden = true;
    $('#find').title = 'Find by satellite name or NORAD ID';
    cameraName('Perspective');
    live.enter();
    return;
  }
  showScope();
  showLegend();
  const speeds = lab.replay ? [0.25, 0.5, 1, 2, 4] : [1, 10, 30, 60, 120, 300, 600];
  const rate = lab.replay ? lab.packetRate : lab.rate;
  $('#speed').innerHTML = speeds
    .map((v) => `<option value="${v}" ${rate === v ? 'selected' : ''}>${v}×</option>`)
    .join('');
  $('#seek').setAttribute('aria-label', lab.replay ? 'Packet progress' : 'Orbit time');
  for (const [id, label] of [
    ['back', 'Previous'],
    ['forward', 'Next'],
  ]) {
    const button = $('#' + id);
    button.title = label + (lab.replay ? ' hop' : stepSeconds() === 1 ? ' second' : ' minute');
    button.setAttribute('aria-label', button.title);
  }
  $('#find').title = lab.routing ? 'Find a satellite in Overview' : 'Find satellite';
  draw();
}
function updateStatus(f: Frame) {
  const s = lab.shell;
  const shown = f.visible.filter(Boolean).length;
  write('sat-count', shown === total(s) ? number(shown) : number(shown) + ' / ' + number(total(s)));
  write('period', (period(s) / 60).toFixed(1) + ' min');
  if (!lab.editing && lab.mode === 'Laser links') {
    const visible = f.network.filter((e) => f.visible[e.a] && f.visible[e.b]);
    const cross = visible.filter((e) => e.cross).length;
    write('active', number(visible.length));
    write('along-count', number(visible.length - cross));
    const fifth = visible.filter((e) => e.crossing).length;
    write('cross-count', number(cross - fifth));
    write('fifth-count', number(fifth));
    write('event-time', clock(f.topology!.epoch));
    const message = linkInfo(lab, f);
    const handover = $('#handover');
    if (handover.dataset.message !== message) {
      handover.dataset.message = message;
      handover.innerHTML = message;
    }
  } else if (!lab.editing && lab.flight) {
    const { latitude, longitude } = coordinates(f.points[lab.selected]);
    write('latitude', Math.abs(latitude).toFixed(2) + '° ' + (latitude >= 0 ? 'N' : 'S'));
    write('longitude', Math.abs(longitude).toFixed(2) + '° ' + (longitude >= 0 ? 'E' : 'W'));
    write('velocity', Math.sqrt(MU / (R + s.altitude)).toFixed(2) + ' km/s');
  }
  const trip = f.route;
  if (trip && !lab.editing) {
    const node = $('#trip');
    if (trip.error) {
      if (node.dataset.message !== trip.error) {
        node.dataset.message = trip.error;
        node.innerHTML = `<b>No route</b><p>${trip.error}</p><button class="primary" id="example">Load connected example</button>`;
      }
    } else if (f.packet) {
      const html = tripInfo(lab, f);
      if (node.dataset.message !== html) {
        node.dataset.message = html;
        node.innerHTML = html;
      }
    }
    const follow = input('follow');
    if (follow) follow.disabled = !!trip.error;
    write('departure-time', clock(lab.time));
  }
  $('#notice').hidden = !trip?.error;
  const elapsed = lab.time / period(s);
  const progress = lab.replay ? lab.packetProgress : elapsed - Math.max(0, Math.ceil(elapsed - 1e-10) - 1);
  write('time-name', lab.replay ? 'Packet flight' : 'Orbit time');
  const current = trip && lab.replay ? (trip.ms * progress).toFixed(2) + ' ms' : clock(lab.time);
  write('time', current);
  const seek = input('seek');
  seek.value = String(progress);
  seek.setAttribute('aria-valuetext', current);
  fill(seek);
  for (const id of ['play', 'seek', 'back', 'forward', 'reset'])
    input(id).disabled = lab.replay && !!trip?.error;
  const play = $('#play');
  const label = lab.playing ? 'Pause' : lab.replay && progress === 1 ? 'Replay' : 'Play';
  if (play.title !== label) {
    play.setAttribute('aria-label', label);
    play.title = label;
    play.innerHTML = icon(lab.playing ? 'pause' : 'play', 21);
  }
}
function cameraName(name: string) {
  $('#camera span').textContent = name;
  $('#camera').setAttribute('aria-label', 'Camera presets, ' + name);
}
function captureCamera() {
  return { point: viewer.viewpoint(), name: lab.follow ? 'Free orbit' : $('#camera span').textContent! };
}
function restoreCamera(camera: ReturnType<typeof captureCamera>) {
  viewer.restore(camera.point);
  cameraName(camera.name);
}
let beforeLive: ReturnType<typeof captureCamera>;
let beforePacket: ReturnType<typeof captureCamera> | undefined;
function setMode(index: number) {
  closePopup();
  const next = views[index];
  if (lab.mode === next) {
    if (!lab.observing && lab.editing) editShell(false);
    showPanel(true);
    return;
  }
  rememberScroll();
  if (next === 'Live') beforeLive = captureCamera();
  else {
    if (lab.observing) {
      lab.setMode(lab.view);
      restoreCamera(beforeLive);
    }
    if (!lab.routing && next === 'Packet route') beforePacket = captureCamera();
    if (lab.mode !== next && lab.follow) {
      if (lab.routing && beforePacket) restoreCamera(beforePacket);
      else cameraName('Free orbit');
    }
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  }
  const movingToolFocus = toolbar.contains(document.activeElement);
  lab.setMode(next);
  if (lab.follow) cameraName('Tracking');
  updateUI();
  $('#panel').scrollTop = lab.editing ? 0 : (panelScroll.get(next) ?? 0);
  if (movingToolFocus) (lab.observing ? $('#live') : tools[index]).focus();
}
function unfollow() {
  lab.follow = false;
  if (input('follow')) input('follow').checked = false;
  cameraName('Free orbit');
}
function pick(id: number, center = false) {
  if (lab.routing) setMode(0);
  lab.selected = id;
  if (center) {
    viewer.focus(position(lab.shell, id, lab.time));
    cameraName(lab.follow ? 'Tracking' : 'Selected');
  }
  updateUI();
}
viewer.onSelect = (id) => (lab.observing ? live.pick(id) : pick(id));
viewer.onDrag = unfollow;
function play() {
  if (lab.observing) {
    live.pause();
    return;
  }
  if (input('play').disabled) return;
  if (lab.replay && lab.packetProgress >= 1) lab.packetProgress = 0;
  lab.playing = !lab.playing;
  draw();
}
function seek(progress: number) {
  lab.playing = false;
  if (lab.replay) lab.packetProgress = progress;
  else {
    const duration = period(lab.shell);
    const start = Math.max(0, Math.ceil(lab.time / duration - 1e-10) - 1);
    lab.time = (start + progress) * duration;
  }
  draw();
}
function stepSeconds() {
  return lab.mode === 'Laser links' || (lab.routing && lab.rerouting) ? 1 : 60;
}
function step(dir: number) {
  if (lab.observing) {
    live.step(dir);
    return;
  }
  if (input('play').disabled) return;
  lab.playing = false;
  const path = lab.replay ? lab.frame().route : undefined;
  if (path) {
    const targets = path.stops.map((x) => x.km / path.km);
    lab.packetProgress =
      dir === 1
        ? (targets.find((x) => x > lab.packetProgress + 1e-6) ?? 1)
        : (targets.reverse().find((x) => x < lab.packetProgress - 1e-6) ?? 0);
  } else lab.time = Math.max(0, lab.time + dir * stepSeconds());
  draw();
}
function fit() {
  unfollow();
  viewer.preset(23, 13);
  cameraName('Perspective');
}
function resetScenario(name: string) {
  shellDraft = undefined;
  beforePacket = undefined;
  panelScroll.clear();
  $('#panel').scrollTop = 0;
  lab.load(name);
  fit();
  lab.follow = lab.replay;
  if (lab.follow) cameraName('Tracking');
}
function loadPreset(name: string) {
  resetScenario(name);
  updateUI();
}
function restartExample() {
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
    if (key === 'planes' || key === 'slots') {
      const other = input(key === 'planes' ? 'slots' : 'planes');
      const limit = key === 'planes' ? 40 : 72;
      other.max = String(Math.min(Math.max(limit, +other.value), Math.floor(8192 / value)));
      fill(other);
    }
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
    case 'playback':
      lab.rerouting = value === 'Moving mesh';
      lab.follow = !lab.rerouting;
      if (lab.rerouting && beforePacket) restoreCamera(beforePacket);
      else cameraName(lab.follow ? 'Tracking' : 'Free orbit');
      lab.invalidate();
      break;
    case 'family':
      lab.updateShell({ family: value.split(' ')[1] as Shell['family'] });
      break;
    case 'scope':
      lab.scope = value as Scope;
      break;
    case 'path':
      lab.setPathOnly(value === 'Route only');
      break;
  }
  updateUI();
}
function toggle(target: HTMLInputElement) {
  const key = target.id,
    value = target.checked;
  if (key === 'follow') {
    lab.follow = value;
    cameraName(value ? 'Tracking' : 'Free orbit');
  } else if (key === 'along' || key === 'cross' || key === 'fifth') {
    lab.settings[key] = value;
    lab.layers.network = true;
    if (key === 'fifth')
      write(
        'watch',
        lab.settings.fifth || lab.settings.mesh === 'Adaptive peers'
          ? 'Next handover'
          : 'Try a fifth-laser switch',
      );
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
    case 'algorithm':
      selectAlgorithm(v as Algorithm);
      break;
    case 'mesh':
      lab.settings.mesh = v as Mesh;
      lab.layers.network = true;
      updateUI();
      break;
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
      if (v === 'Custom') {
        lab.numbers = true;
        updateUI();
      } else loadPreset(v);
      break;
    case 'speed':
      if (lab.replay) lab.packetRate = +v;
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
  if (lab.observing) {
    live.find();
    return;
  }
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
  showDialog(itineraryHTML(lab, lab.frame().route!));
}
function selectAlgorithm(id: Algorithm) {
  lab.algorithm = id;
  lab.invalidate();
  updateUI();
}
function watch() {
  lab.playing = false;
  if (!lab.settings.fifth && lab.settings.mesh !== 'Adaptive peers') lab.settings.fifth = true;
  const event = lab.scheduler.next(lab.shell, lab.settings, lab.time, lab.selected);
  lab.layers.network = true;
  if (!event) {
    updateUI();
    $('#handover').textContent =
      'No change in the next 12 updates. Try a longer range, another satellite or a later time.';
    return;
  }
  lab.selected = event.id;
  lab.time = event.time;
  lab.rate = 1;
  lab.scope = 'All planes';
  lab.follow = true;
  viewer.preset(23, 13);
  cameraName('Tracking');
  updateUI();
  if (mobile.matches) showPanel(false);
}
function submitForm(form: HTMLFormElement) {
  const value = (key: string) => input(key).valueAsNumber;
  const invalid = (msg: string) => {
    form.querySelector('.invalid')!.textContent = msg;
  };
  const valid = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max;
  if (form.id === 'shell-form') {
    const shell: Shell = {
      family: input('family').value as Shell['family'],
      planes: value('planes'),
      slots: value('slots'),
      phase: value('phase'),
      altitude: value('altitude'),
      inclination: value('inclination'),
    };
    const msg = validateShell(shell);
    if (msg) return invalid(msg);
    shellDraft = undefined;
    lab.updateShell(shell);
    lab.playing = false;
    if (lab.editing) {
      editShell(false);
      return;
    }
  } else if (form.id === 'timing-form') {
    const interval = value('interval'),
      acquisition = value('acquisition');
    if (!valid(interval, 1, 120)) return invalid('The interval must be 1 to 120 whole seconds.');
    if (!(acquisition >= 0 && acquisition < interval))
      return invalid('Acquisition must be at least zero and shorter than one interval.');
    Object.assign(lab.settings, { interval, acquisition });
    dialog.close();
  }
  lab.invalidate();
  updateUI();
  if (form.id === 'shell-form') {
    $('#shell-form .primary').focus({ preventScroll: true });
    write('tip', 'Applied ' + number(total(lab.shell)) + ' satellites. ' + tip('family', lab));
  }
}
document.addEventListener('submit', (e) => {
  if (e.target instanceof HTMLFormElement) {
    e.preventDefault();
    submitForm(e.target);
  }
});

function closePopup(restoreFocus = false) {
  if (popup.hidden) return;
  const anchor = $('#' + popup.dataset.anchor);
  popup.hidden = true;
  anchor.setAttribute('aria-expanded', 'false');
  if (restoreFocus) anchor.focus();
}
function openPopup(id: string) {
  const close = popup.dataset.anchor === id && !popup.hidden;
  closePopup();
  if (close) return;
  popup.dataset.anchor = id;
  popup.innerHTML =
    id === 'layers'
      ? layerList(lab)
      : '<h3>Camera</h3>' +
        ['Perspective', 'North Pole', 'South Pole', 'Equator', 'Selected']
          .map(
            (name, i) =>
              `<button data-angle="${i}" aria-pressed="${name === $('#camera span').textContent}">${name}${icon('check', 16)}</button>`,
          )
          .join('');
  $('#' + id).setAttribute('aria-expanded', 'true');
  popup.hidden = false;
  popup.querySelector<HTMLElement>('button, input')?.focus();
}
function cameraPreset(i: number, name: string) {
  unfollow();
  if (i === 4) {
    if (lab.observing) {
      if (live.selected) viewer.focus(live.selected.point);
    } else {
      const frame = lab.frame();
      viewer.focus(frame.packet?.at ?? frame.points[lab.selected]);
    }
  } else viewer.preset([23, 89.999, -89.999, 0][i], i === 0 ? 13 : 0);
  cameraName(name);
  closePopup(true);
}
async function fullscreen() {
  if (document.fullscreenElement) await document.exitFullscreen();
  else await document.documentElement.requestFullscreen();
}
if (!document.fullscreenEnabled) $('#fullscreen').hidden = true;
document.onfullscreenchange = () => {
  $('#fullscreen').innerHTML = icon(document.fullscreenElement ? 'exit' : 'full');
};

function editShell(open: boolean) {
  rememberScroll();
  lab.editing = open;
  updateUI();
  $('#panel').scrollTop = open ? 0 : (panelScroll.get(lab.mode) ?? 0);
  $('#configure').focus({ preventScroll: true });
}

const actions: Record<string, () => void> = {
  play,
  back: () => step(-1),
  forward: () => step(1),
  reset: () => {
    lab.playing = false;
    if (lab.replay) lab.packetProgress = 0;
    else lab.time = 0;
    draw();
  },
  find,
  change: find,
  close: () => dialog.close(),
  about: () => showDialog(aboutHTML()),
  help: () => showDialog(helpHTML()),
  notice: () => {
    if (lab.editing) editShell(false);
    showPanel(true);
    $('#example')?.focus();
  },
  expand: () => showPanel(true, true),
  collapse: () => showPanel(false, true),
  example: restartExample,
  simulation: () => setMode(views.indexOf(lab.view)),
  live: () => setMode(4),
  configure: () => editShell(!lab.editing),
  discard: () => {
    shellDraft = undefined;
    changePanel();
    $('#altitude').focus();
  },
  entry: () => {
    lab.numbers = !lab.numbers;
    updateUI();
    $('#panel').scrollTop = 0;
  },
  watch,
  timing: () => showDialog(linkOptions(lab)),
  options: () => editRoute(lab, showDialog, updateUI),
  compare: () => showDialog(comparison(lab)),
  sweep: () =>
    void inspectOrbit(lab, showDialog, () => {
      cameraName('Tracking');
      updateUI();
      if (mobile.matches) showPanel(false);
    }),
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
  if (target.id === 'shade') showPanel(false, true);
  const btn = target.closest('button');
  if (!btn) return;
  const data = btn.dataset;
  if (data.view !== undefined) setMode(+data.view);
  else if (data.option) {
    if (btn.getAttribute('aria-pressed') !== 'true') option(data.option, btn.textContent!);
  } else if (data.profile !== undefined) {
    dialog.close();
    lab.policy = { ...traceProfiles[+data.profile].policy };
    selectAlgorithm('Trace');
  } else if (data.algorithm) {
    dialog.close();
    selectAlgorithm(data.algorithm as Algorithm);
  } else if (data.pick !== undefined) {
    dialog.close();
    pick(+data.pick, true);
    if (mobile.matches) showPanel(false);
  } else if (data.hop !== undefined) {
    dialog.close();
    if (lab.rerouting) {
      lab.rerouting = false;
      lab.invalidate();
      updateUI();
    }
    lab.follow = true;
    input('follow').checked = true;
    cameraName('Tracking');
    seek(+data.hop);
    if (mobile.matches) showPanel(false);
  } else if (data.angle !== undefined) cameraPreset(+data.angle, btn.textContent!);
  else actions[btn.id]?.();
});
document.addEventListener('input', (e) => {
  const form = (e.target as HTMLElement).closest('#shell-form');
  if (form) {
    $('#shell-form .invalid').textContent = '';
    shellDraft = Object.fromEntries(
      [...form.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input,select')].map((field) => [
        field.id,
        field.value,
      ]),
    );
    $('#draft').hidden = false;
  }
  if (e.target instanceof HTMLInputElement && e.target.type === 'range' && !dialog.open)
    changeRange(e.target);
});
document.addEventListener('change', (e) => {
  if ((e.target as HTMLElement).closest('#policy-form')) return;
  if (e.target instanceof HTMLInputElement && e.target.type === 'checkbox') toggle(e.target);
  if (e.target instanceof HTMLSelectElement) select(e.target);
});
for (const event of ['pointerover', 'focusin']) {
  $('#controls').addEventListener(event, (e) => {
    const hint = (e.target as HTMLElement).closest<HTMLElement>('[data-hint]')?.dataset.hint;
    if (hint && $('#tip')) write('tip', tip(hint, lab));
  });
}
canvas.onkeydown = (e) => {
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  const delta = e.shiftKey ? 30 : 5;
  const north = e.key === 'ArrowUp' ? delta : e.key === 'ArrowDown' ? -delta : 0;
  const east = e.key === 'ArrowRight' ? delta : e.key === 'ArrowLeft' ? -delta : 0;
  if (north || east) {
    unfollow();
    viewer.rotate(north, east);
  } else if (e.key === '+' || e.key === '=') actions.closer();
  else if (e.key === '-') actions.farther();
  else if (e.key === 'Home') fit();
  else return;
  e.preventDefault();
  e.stopPropagation();
};
document.onkeydown = (e) => {
  if (dialog.open || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Escape') {
    if (!popup.hidden) closePopup(true);
    else if (!main.classList.contains('collapsed')) {
      if (!lab.observing && lab.editing) editShell(false);
      else showPanel(false, true);
    }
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
  else if (e.key.toLowerCase() === 'h') {
    closePopup();
    showPanel(main.classList.contains('collapsed'), true);
  } else if (e.key.toLowerCase() === 'r') fit();
  else if ('12345'.includes(e.key)) setMode(+e.key - 1);
  else return;
  e.preventDefault();
};
mobile.onchange = () => showPanel(!mobile.matches);
$('#layers').setAttribute('aria-expanded', 'false');
$('#layers').setAttribute('aria-controls', 'popup');
cameraName('Perspective');
showPanel(!mobile.matches);
updateUI();
function openLink() {
  const [view, feed] = location.hash.slice(1).toLowerCase().split('/');
  if (view === 'live') {
    const group = (Object.keys(sources) as Group[]).find(
      (name) => name.toLowerCase().replaceAll(' ', '-') === feed,
    );
    live.openFeed(group ?? 'GPS');
    if (!lab.observing) setMode(4);
  } else if (view === 'thesis' || view === 'handover') {
    const thesis = view === 'thesis';
    if (lab.observing) setMode(views.indexOf(lab.view));
    lab.editing = false;
    resetScenario(thesis ? 'Thesis Delta' : 'Classroom Delta');
    lab.pathOnly = thesis;
    if (thesis && feed === 'santiago') lab.to = 'Santiago';
    setMode(thesis ? 3 : 1);
    if (!thesis) watch();
    else {
      updateUI();
      if (feed === 'edit') editRoute(lab, showDialog, updateUI);
      if (feed === 'santiago') actions.sweep();
    }
    history.replaceState(
      null,
      '',
      '#' + view + (thesis && ['edit', 'santiago'].includes(feed) ? '/' + feed : ''),
    );
  }
}
window.addEventListener('hashchange', openLink);
openLink();
let last = performance.now();
function frame(now: number) {
  if (lab.playing || viewer.dirty || (lab.observing && live.due())) {
    lab.tick(Math.min((now - last) / 1000, 0.2));
    draw();
  }
  last = now;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
