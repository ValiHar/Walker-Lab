import type { Body, Catalogue } from './catalog.ts';
import { cacheAge, loadFeed, feedFormat, sources, type Group } from './feed.ts';
import { $, number } from './layout.ts';
import { icon } from './icons.ts';
import { coordinates, length, R, validateShell, type Shell, type Vec } from './orbit.ts';
import type { Lab } from './state.ts';
import type { Viewer } from './scene.ts';

const escape = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const utc = (n: number) => new Date(n).toISOString().slice(0, 19).replace('T', ' ');
const age = (n: number) => {
  const hours = (Date.now() - n) / 3600000;
  return hours < 0
    ? 'in ' + number(-hours) + ' h'
    : hours < 1
      ? Math.floor(hours * 60) + ' min old'
      : number(hours) + ' h old';
};
const warning = (s: string) => `<p class="lost">${escape(s)}</p>`;
const list = (id: string, label: string, items: string[], index: number) =>
  `<div class="select"><select id="${id}" aria-label="${label}">${items.map((name, i) => `<option value="${i}" ${i === index ? 'selected' : ''}>${escape(name)}</option>`).join('')}</select>${icon('down', 15)}</div>`;
const info = (title: string, value: string) => `<div class="stat"><span>${title}</span><b>${value}</b></div>`;

export class LiveView {
  private api?: typeof import('./catalog.ts');
  private set?: Catalogue;
  private fetched = 0;
  private source = '';
  private saved = false;
  private refreshAfter = Infinity;
  private feed = 'GPS';
  private token = 0;
  private status = '';
  private utc = 0;
  private paused = false;
  private scope = 0;
  private sensitivity = 1;
  private members: Body[] = [];
  private visible: Body[] = [];
  private orbits: Vec[][] = [];
  private ground: Vec[] = [];
  private renderedAt = -1;
  private lab: Lab;
  private viewer: Viewer;
  selected?: Body;
  dialog = (content: string) => {
    void content;
  };
  closePanel = () => {};
  useEstimate = (shell: Shell) => {
    void shell;
  };

  constructor(lab: Lab, viewer: Viewer) {
    this.lab = lab;
    this.viewer = viewer;
  }
  private get band() {
    return this.set!.bands[this.selected!.shell];
  }
  private get plane() {
    return this.band.planes[this.selected!.plane];
  }

  openFeed(group: Group) {
    if (this.lab.observing && group !== this.feed) void this.load(group);
    else if (group !== this.feed) {
      this.set = undefined;
      this.feed = group;
    }
  }
  enter() {
    this.lab.playing = false;
    this.lab.follow = false;
    this.paused = false;
    this.utc = Date.now();
    this.viewer.preset(24, 12);
    $('#legend').innerHTML =
      '<span><i class="dot white"></i>Catalogue</span><span><i class="dot peach"></i>Selected plane</span>';
    $('#live-dock').innerHTML = `<button class="icon" id="utc-play" aria-label="Pause UTC clock"></button>
      <button class="icon" id="utc-back" title="Back ten minutes" aria-label="Back ten minutes">${icon('previous', 14)}</button>
      <div><b id="utc-mode"></b><small id="utc-time"></small></div>
      <button class="icon" id="utc-forward" title="Forward ten minutes" aria-label="Forward ten minutes">${icon('next', 14)}</button>
      <button id="now">Now</button>`;
    $('#utc-play').onclick = () => this.pause();
    $('#utc-back').onclick = () => this.step(-1);
    $('#utc-forward').onclick = () => this.step(1);
    $('#now').onclick = () => this.now();
    if (!this.set || (this.feed !== 'Local file' && Date.now() - this.fetched >= cacheAge))
      void this.load(this.feed === 'Local file' ? 'GPS' : this.feed);
    else {
      if (this.feed !== 'Local file') this.source = 'Memory cache';
      this.refresh();
    }
    this.draw();
  }

  private async load(name: string, file?: File) {
    const token = ++this.token;
    this.refreshAfter = Infinity;
    this.feed = name;
    this.set = undefined;
    if (this.lab.observing && !file)
      history.replaceState(null, '', '#live/' + name.toLowerCase().replaceAll(' ', '-'));
    this.selected = undefined;
    this.visible = [];
    this.members = [];
    this.orbits = [];
    this.ground = [];
    this.lab.follow = false;
    this.scope = 0;
    this.sensitivity = 1;
    this.paused = false;
    this.status = '<p role="status">Reading orbital elements…</p>';
    this.panel();
    this.viewer.dirty = true;
    try {
      this.api = await import('./catalog.ts');
      if (token !== this.token) return;
      this.panel();
      const group = name as Group;
      if (file && file.size > 15000000) throw Error('Choose a file up to 15 MB.');
      const data = file
        ? {
            catalogue: this.api.catalog(await file.text(), Date.now()),
            fetched: Date.now(),
            source: 'Local file',
            saved: false,
          }
        : await loadFeed(group, this.api.catalog);
      if (token !== this.token) return;
      this.utc = Date.now();
      this.set = data.catalogue;
      this.fetched = data.fetched;
      this.source = data.source;
      this.saved = data.saved;
      this.status = '';
      if (!file) this.refreshAfter = this.fetched + cacheAge;
      const first = this.set.bands[0].members;
      this.selected = first.reduce((a, b) =>
        a.point[0] / length(a.point) > b.point[0] / length(b.point) ? a : b,
      );
      if (this.lab.observing) {
        this.viewer.preset(24, 12);
        this.refresh();
      }
    } catch (error) {
      if (token !== this.token) return;
      this.status =
        warning(error instanceof Error ? error.message : 'Catalogue unavailable.') +
        '<p>Choose another feed or import a local TLE or JSON file.</p>';
      if (this.lab.observing) this.panel();
    }
  }

  private async refreshFeed() {
    if (!this.api || !this.set || this.feed === 'Local file') return;
    this.refreshAfter = Infinity;
    const token = this.token;
    const group = this.feed as Group;
    try {
      const data = await loadFeed(group, this.api.catalog, false);
      if (this.token !== token) return;
      const next = data.catalogue;
      if (this.sensitivity !== 1) next.bands = this.api.infer(next.bodies, this.sensitivity);
      const oldId = this.selected?.id;
      this.set = next;
      this.selected = next.bodies.find((b) => b.id === oldId) ?? next.bands[0].members[0];
      this.fetched = data.fetched;
      this.source = data.source;
      this.saved = data.saved;
      this.refreshAfter = data.fetched + cacheAge;
      this.status = '';
    } catch (error) {
      if (this.token !== token) return;
      this.status = warning(
        'Update failed. Keeping previous elements. ' + (error instanceof Error ? error.message : ''),
      );
    }
    if (this.lab.observing) this.refresh();
  }
  private panel() {
    const choices = Object.keys(sources);
    if (this.feed === 'Local file') choices.push('Local file');
    const feed = list('catalogue', 'Satellite catalogue', choices, choices.indexOf(this.feed));
    const b = this.selected,
      set = this.set;
    const source =
      this.feed === 'Local file'
        ? 'Local file'
        : feedFormat(this.feed as Group) === 'tle'
          ? 'CelesTrak TLE'
          : 'CelesTrak GP JSON';
    $('#controls').innerHTML = `<div class="group"><div class="section-title">Orbit catalogue
      <button id="import-file">Import TLE / JSON</button>
      <input type="file" id="elements" hidden accept=".txt,.tle,.json,.3le"></div>${feed}
      <p class="fineprint">${source} · SGP4 positions</p></div>${this.status}`;
    $('#scope').innerHTML = '';
    if (set && b) {
      const band = this.band;
      const label = escape(b.name);
      $('#controls').insertAdjacentHTML(
        'beforeend',
        `
        <div class="group"><div class="section-title">Inferred shells<button id="inspect-band">Inspect ${icon('right', 13)}</button></div>
        ${list(
          'band',
          'Inferred shell',
          set.bands.map(
            (g) => `${g.alt.toFixed(0)} km · ${g.inc.toFixed(1)}° · ${number(g.members.length)} sats`,
          ),
          b.shell,
        )}
        ${info(band.pattern, band.core + ' supported planes')}
        ${list(
          'live-plane',
          'Inferred plane',
          band.planes.map((p, i) => `Plane ${i + 1} · ${p.node.toFixed(1)}° · ${p.members.length} sats`),
          b.plane,
        )}
        </div>
        <div class="summary">
          <button id="live-find">${icon('search', 15)}<span>${label}</span></button>
          ${info('NORAD ID', escape(b.id))}
          ${info('Latitude / longitude', '<span id="live-coord"></span>')}
          ${info('Altitude', '<span id="live-height"></span>')}
          ${info('Element epoch', '<span id="live-age"></span>')}
          <label class="toggle"><span>Follow satellite</span><input id="follow" type="checkbox" ${this.lab.follow ? 'checked' : ''}><i></i></label>
        </div>
        <div class="group"><div class="section-title"><span id="feed-source"></span><span id="feed-refresh"></span></div><p class="fineprint" id="catalog-age"></p><p class="fineprint">Estimated positions from orbital elements. Plane grouping is approximate.</p></div>`,
      );
      $('#scope').innerHTML =
        `<div class="segments" role="group" aria-label="Catalogue scope">${['All', 'Shell', 'Plane'].map((name, i) => `<button data-filter="${i}" aria-pressed="${this.scope === i}">${name}</button>`).join('')}</div>`;
      document.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach(
        (el, i) =>
          (el.onclick = () => {
            this.scope = i;
            this.refresh();
          }),
      );
      $('#band').onchange = (e) => {
        this.scope = 1;
        this.select(set.bands[+(e.target as HTMLSelectElement).value].members[0], true);
      };
      $('#live-plane').onchange = (e) => {
        this.scope = 2;
        this.select(band.planes[+(e.target as HTMLSelectElement).value].members[0], true);
      };
      $('#live-find').onclick = () => this.find();
      $('#inspect-band').onclick = () => this.inspect();
    }
    $('#catalogue').onchange = (e) => {
      const choice = choices[+(e.target as HTMLSelectElement).value];
      if (choice !== 'Local file') void this.load(choice);
    };
    const file = $<HTMLInputElement>('#elements');
    $('#import-file').onclick = () => file.click();
    file.onchange = () => {
      if (file.files?.[0]) void this.load('Local file', file.files[0]);
    };
  }

  private refresh() {
    if (!this.set || !this.selected) return;
    this.members =
      this.scope === 2 ? this.plane.members : this.scope === 1 ? this.band.members : this.set.bodies;
    this.renderedAt = -1;
    this.panel();
    this.draw();
  }
  private select(body: Body, focus: boolean) {
    this.selected = body;
    if (focus) {
      this.api!.updatePositions([body], this.utc);
      this.viewer.focus(body.point);
    }
    this.refresh();
  }
  pick(index: number) {
    if (this.visible[index]) this.select(this.visible[index], false);
  }

  find() {
    if (!this.set) {
      this.dialog('<h2>Satellite search</h2><p>Load an orbit catalogue to search by name or NORAD ID.</p>');
      return;
    }
    const items = this.set.bodies;
    this.dialog(
      `<h2>Find satellite</h2><input id="query" type="search" aria-label="Search by name or NORAD ID" placeholder="Name or NORAD ID"><div id="results"></div>`,
    );
    const input = $<HTMLInputElement>('#query');
    const filter = () => {
      const q = input.value.toUpperCase().trim();
      const results = items.filter((b) => b.id.includes(q) || b.name.toUpperCase().includes(q)).slice(0, 100);
      $('#results').innerHTML =
        results.map((b) => `<button>${escape(b.name)}<span>${escape(b.id)}</span></button>`).join('') ||
        '<p>No matching satellite.</p>';
      document.querySelectorAll<HTMLButtonElement>('#results button').forEach(
        (el, i) =>
          (el.onclick = () => {
            $<HTMLDialogElement>('dialog').close();
            this.select(results[i], true);
            this.closePanel();
          }),
      );
    };
    input.oninput = filter;
    input.onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        document.querySelector<HTMLButtonElement>('#results button')?.click();
      }
    };
    filter();
    input.focus();
  }

  private inspect() {
    const set = this.set!,
      band = this.band;
    const scale = this.sensitivity;
    const high = band.alt > 4000;
    const peak = Math.max(...band.planes.map((p) => p.members.length));
    const guess: Shell = {
      family: band.pattern === 'Star-like' ? 'Star' : 'Delta',
      altitude: +band.alt.toFixed(2),
      inclination: +band.inc.toFixed(2),
      planes: band.core,
      slots: Math.round(band.typical),
      phase: 0,
    };
    const seed = band.core >= 3 && !validateShell(guess);
    this.dialog(`<h2>Inferred geometry</h2>
      <p>${number(band.members.length)} of ${number(set.bodies.length)} satellites · ${band.inc.toFixed(2)}° · ${number(band.alt)} km mean altitude</p>
      <div class="histogram">${band.planes.map((p) => `<i title="${p.node.toFixed(2)}°, ${p.members.length} satellites" style="height:${Math.max(3, (100 * p.members.length) / peak)}%;left:${p.node / 3.6}%"></i>`).join('')}</div>
      <div class="axis"><span>0°</span><span>90°</span><span>180°</span><span>270°</span><span>360°</span></div>
      <p>Each bar shows population by right ascension of the ascending node (RAAN) at ${utc(set.inferredAt)} UTC.</p>
      <div class="summary">${info('Plane clusters', String(band.planes.length))}${info('Supported planes', String(band.core))}${info('Typical population', String(band.typical))}${info('Node span', number(band.spread) + '°')}${info('Median element epoch', utc(set.medianEpoch) + ' UTC')}</div>
      <h3>Grouping tolerance</h3>
      ${list('tolerance', 'Grouping tolerance', ['Tight', 'Standard', 'Loose'], [0.5, 1, 1.5].indexOf(scale))}
      <p>Group satellites within ${number((high ? 300 : 40) * scale)} km and ${number((high ? 5 : 0.42) * scale)}° of a running mean, then group orbital nodes within ${number((high ? 17 : 2.4) * scale)}°. Supported planes contain at least two satellites and at least a third of the median cluster size. Typical population is their median.</p>
      <p>Outliers, drift and deployment orbits can split a plane or merge neighbours. ${set.rejected} records were unusable or duplicates. Phasing and operational status are unknown.</p>
      ${seed ? `<button class="primary" id="seed">Edit as Walker ${guess.family} · ${guess.planes} × ${guess.slots}</button><p>The model starts at F = 0. Review and apply the estimate before simulation.</p>` : ''}`);
    $('#tolerance').onchange = (e) => {
      this.sensitivity = [0.5, 1, 1.5][+(e.target as HTMLSelectElement).value];
      set.bands = this.api!.infer(set.bodies, this.sensitivity);
      this.refresh();
      this.inspect();
    };
    if (seed)
      $('#seed').onclick = () => {
        $<HTMLDialogElement>('dialog').close();
        this.useEstimate(guess);
      };
  }

  pause() {
    if (this.paused) this.now();
    else {
      this.paused = true;
      this.draw();
    }
  }
  step(dir: number) {
    this.paused = true;
    this.utc += dir * 600000;
    this.draw();
  }
  now() {
    this.paused = false;
    this.utc = Date.now();
    this.draw();
  }
  due() {
    return !this.paused && Date.now() - this.utc >= 1000;
  }
  draw() {
    if (!this.paused && this.due()) this.utc = Date.now();
    if (!this.paused && Date.now() >= this.refreshAfter && !$<HTMLDialogElement>('dialog').open)
      void this.refreshFeed();
    $('#utc-mode').textContent = this.paused ? 'Paused · UTC' : 'Live · UTC';
    $('#utc-time').textContent = utc(this.utc);
    $('#utc-play').innerHTML = icon(this.paused ? 'play' : 'pause');
    $('#utc-play').setAttribute('aria-label', this.paused ? 'Resume now' : 'Pause UTC clock');
    const b = this.selected;
    const layers = this.lab.layers;
    if (this.api && b && this.set) {
      if (this.renderedAt !== this.utc) {
        this.visible = this.api.updatePositions(this.members, this.utc);
        const reps =
          this.scope === 2 || this.band.planes.length > 40
            ? [b]
            : this.band.planes.map((p, i) => (i === b.plane ? b : p.members[0]));
        this.orbits = reps.map((rep) => this.api!.liveOrbit(rep, this.utc));
        this.ground = this.api.liveOrbit(b, this.utc, true);
        this.renderedAt = this.utc;
      }
      const { latitude, longitude } = coordinates(b.point);
      const current = this.visible.includes(b);
      $('#live-coord').textContent = current
        ? latitude.toFixed(2) + '°, ' + longitude.toFixed(2) + '°'
        : 'Unavailable';
      $('#live-height').textContent = current ? number(length(b.point) - R) + ' km' : 'Unavailable';
      $('#live-age').textContent = age(b.epoch);
      $('#live-age').classList.toggle('lost', Math.abs(Date.now() - b.epoch) > 72 * 3600000);
      const local = this.feed === 'Local file';
      const expired = Date.now() - this.fetched >= cacheAge;
      $('#feed-source').textContent = local ? 'Imported file' : expired ? 'Stale cache' : this.source;
      $('#feed-source').classList.toggle('lost', !local && expired);
      $('#feed-refresh').textContent = local
        ? 'On this device'
        : this.status
          ? 'Refresh failed'
          : expired
            ? this.paused
              ? 'Refresh on resume'
              : 'Refreshing…'
            : 'Next check ' + utc(this.fetched + cacheAge).slice(11, 16) + ' UTC';
      $('#catalog-age').textContent =
        (local ? 'Imported ' : 'Fetched ') +
        utc(this.fetched) +
        ' UTC · ' +
        age(this.fetched) +
        (this.saved || local ? '' : ' · Session only');
      $('#period').textContent = b.period.toFixed(1) + ' min';
    } else $('#period').textContent = '—';
    $('#sat-count').textContent = number(this.visible.length);
    this.viewer.drawLive(
      this.visible,
      b,
      layers.rings ? this.orbits : [],
      layers.track ? this.ground : [],
      layers,
      this.lab.follow,
    );
  }
}
