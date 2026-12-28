import type { Lab } from './state.ts';
import { $, field, number } from './layout.ts';
import { coordinates, R, DEG } from './orbit.ts';
import { stations } from './network.ts';
import { footprint, targets } from './geographic.ts';
import { icon } from './icons.ts';
import {
  placements,
  accessRules,
  downlinkRules,
  recoveryRules,
  latitudeLimit,
  validatePolicy,
  type Policy,
  type Waypoint,
  type Downlinks,
} from './policy.ts';

const choice = (id: string, label: string, values: Record<string, string>, selected: string) =>
  `<label>${label}<span class="select"><select id="${id}">${Object.entries(values)
    .map(([key, name]) => `<option value="${key}" ${key === selected ? 'selected' : ''}>${name}</option>`)
    .join('')}</select>${icon('down', 15)}</span></label>`;

const pointRow = (p: Waypoint, i: number, size: number) => {
  const box = (key: string, label: string, value: number) =>
    `<input type="number" step="any" data-value="${key}" aria-label="Target ${i + 1} ${label}" value="${Number.isFinite(value) ? value : ''}">`;
  const action = (name: string, label: string, symbol: string, disabled = false) =>
    `<button type="button" data-edit="${name}" title="${label}" aria-label="${label} target ${i + 1}" ${disabled ? 'disabled' : ''}>${symbol}</button>`;
  return `<div data-waypoint="${i}"><span>${i + 1}</span>${box('lat', 'latitude', p.latitude)}
    ${box('lon', 'longitude', p.longitude)}${box('km', 'radius', p.km)}
    <div>${action('up', 'Move up', '↑', i === 0)}${action('down', 'Move down', '↓', i === size - 1)}${action('remove', 'Remove', '×')}</div></div>`;
};

export function editRoute(lab: Lab, show: (html: string) => void, apply: () => void) {
  const p = lab.policy;
  const trace = lab.algorithm === 'Trace',
    local = trace || lab.algorithm === 'Greedy';
  const coverage = footprint(lab.shell, lab.elevation);
  const title = local ? 'Configure GCR · ' + lab.algorithm : 'Routing settings';
  const trial = lab.experiment();
  show(`<h2>${title}</h2>
    <p>${lab.from} → ${lab.to} · ${lab.shell.planes} planes · ${number(coverage)} km footprint radius at ${lab.elevation}°</p>
    <form class="fields" id="policy-form" novalidate>
    <div class="policy-grid">
     <section>
      <h3>Network at departure</h3>
      ${field('departure', 'Departure (s)', +lab.time.toFixed(6))}
      ${choice('downlinks', 'Downlinks', downlinkRules, lab.downlinks)}
      <p>All algorithms use the same ground links and laser mesh.</p>
      ${
        trace
          ? `<h3>Transit checkpoints</h3>
        ${choice('placement', 'Placement', placements, p.placement)}
        <div id="generated">
          ${field('count', 'Target count', p.count)}
          ${field('radius', 'Transit radius (%)', p.radius)}
          ${field('margin', 'Latitude inset (°)', p.margin)}
        </div>
        <p id="placement-note"></p>`
          : local
            ? '<p>Greedy uses a single destination checkpoint. Choose Trace to add intermediate targets.</p>'
            : ''
      }
      ${local ? `<label>Show checkpoint rings<input type="checkbox" id="checkpoints" ${lab.showCheckpoints ? 'checked' : ''}></label>` : ''}
     </section>
     ${
       local
         ? `<section>
      <h3>Forwarding</h3>
      ${choice('access', 'Uplink track', accessRules, p.access)}
      ${field('limit', 'ISL hop limit', p.limit)}
      ${field('uncertainty', 'Egress radius (%)', p.uncertainty)}
      ${choice('recovery', 'If link fails', recoveryRules, p.recovery)}
      <p id="reach-note"></p>
      <h3>Simulated congestion</h3>
      ${field('penalty-plane', 'Plane (0 for none)', p.plane)}
      ${field('weight', 'Status weight (%)', p.weight)}
      <p>Relays divide the distance to the target by the neighbour’s weight. At 50%, a 400 km gap scores as 800 km.</p>
     </section>`
         : ''
     }
    </div>
    ${
      trace
        ? `<section id="manual-targets" hidden>
      <div class="section-title"><h3>Ordered targets</h3><button type="button" id="add-target">+ Add target</button></div>
      <div class="via-labels"><span>#</span><span>Lat °</span><span>Lon °</span><span>km</span><span>Edit</span></div>
      <div id="via-list"></div>
      <p>Each radius is in kilometres. The destination follows the last row. Custom targets stay fixed when you change stations.</p>
    </section>`
        : ''
    }
    <div class="policy-footer"><div><p role="alert" class="invalid"></p><output id="route-preview" aria-live="polite"></output></div>
    <button class="primary">Recompute route</button></div>
    </form>`);

  const form = $<HTMLFormElement>('#policy-form');
  const input = (id: string) => $<HTMLInputElement>('#' + id);
  const num = (id: string) => input(id).valueAsNumber;
  const selected = <T extends string>(id: string) => $<HTMLSelectElement>('#' + id).value as T;
  const via = () =>
    Array.from(form.querySelectorAll<HTMLElement>('[data-waypoint]'), (row) => {
      const value = (key: string) =>
        row.querySelector<HTMLInputElement>('[data-value=' + key + ']')!.valueAsNumber;
      return { latitude: value('lat'), longitude: value('lon'), km: value('km') };
    });
  const putRows = (points: Waypoint[]) => {
    $('#via-list').innerHTML = points.map((point, i) => pointRow(point, i, points.length)).join('');
    $<HTMLButtonElement>('#add-target').disabled = points.length >= 50;
  };
  const draft = (): Policy => {
    if (!local) return p;
    const plane = num('penalty-plane');
    const base: Policy = {
      ...p,
      plane,
      weight: plane ? num('weight') : p.weight,
      access: selected('access'),
      recovery: selected('recovery'),
      limit: num('limit'),
      uncertainty: num('uncertainty'),
    };
    if (!trace) return base;
    const placement = selected<Policy['placement']>('placement');
    if (placement === 'manual') return { ...base, placement, via: via() };
    return {
      ...base,
      placement,
      count: num('count'),
      radius: placement === 'june' ? 150 : num('radius'),
      margin: placement === 'band' ? num('margin') : 0,
    };
  };
  const generated = (policy: Policy) =>
    targets(lab.shell, stations[lab.from], stations[lab.to], lab.elevation, policy, true)
      .slice(0, -1)
      .map((c) => {
        const { latitude, longitude } = coordinates(c.at);
        return {
          latitude: +latitude.toFixed(5),
          longitude: +longitude.toFixed(5),
          km: Math.max(0.01, +c.radius.toFixed(2)),
        };
      });
  let lastGenerated = p.placement === 'manual' ? generated({ ...p, placement: 'band' }) : generated(p);
  const update = () => {
    const policy = draft();
    if (trace) {
      const mode = policy.placement;
      $('#manual-targets').hidden = mode !== 'manual';
      $('#generated').hidden = mode === 'manual';
      input('radius').closest('label')!.hidden = mode === 'june';
      input('margin').closest('label')!.hidden = mode !== 'band';
      $('#placement-note').textContent = {
        band: 'Limit centres to the shell’s latitude band. An inset moves that limit towards the equator.',
        arc: 'Keep the original shortest arc, even where it leaves the shell’s latitude band.',
        june: 'Start at 150% of the footprint radius. From the first latitude adjustment onwards use 100%.',
        manual: 'Edit the generated positions and radii below. The packet must clear them in order.',
      }[mode];
    }
    if (local) {
      input('weight').disabled = policy.plane === 0;
      $('#reach-note').textContent =
        'The full egress area must fit in the footprint. A missing link can trigger a local search.';
    }
    const time = num('departure') === +lab.time.toFixed(6) ? lab.time : num('departure');
    const invalid = !(time >= 0 && time <= 1e9)
      ? 'Use 0 to 1,000,000,000 seconds for departure.'
      : local
        ? validatePolicy(lab.shell, policy, trace)
        : '';
    $('#policy-form .invalid').textContent = invalid;
    const preview = $('#route-preview');
    preview.textContent = '';
    if (invalid) return false;
    trial.time = time;
    trial.policy = policy;
    trial.downlinks = selected<Downlinks>('downlinks');
    trial.invalidate();
    const path = trial.frame().route!;
    if (local) {
      const max = number(coverage * (1 - policy.uncertainty / 100));
      $('#reach-note').textContent =
        'Egress requires a nadir within ' +
        max +
        ' km. ' +
        (policy.recovery === 'flood'
          ? 'If its link is down, search locally for another downlink.'
          : 'If its link is down, drop the packet.');
    }
    let note = '';
    if (trace) {
      const transit = path.checkpoints.slice(0, -1);
      const clipped = transit.filter((t) => t.clipped).length;
      const outside = transit.filter(
        (t) => (Math.abs(coordinates(t.at).latitude) - latitudeLimit(lab.shell)) * DEG * R > t.radius + 1e-7,
      ).length;
      if (policy.placement !== 'manual') {
        lastGenerated = generated(policy);
        if (policy.placement !== 'june')
          $('#placement-note').textContent +=
            ' Transit radius ' + number((policy.radius * coverage) / 100) + ' km.';
      }
      if (outside) note = outside + ' beyond latitude reach';
      else if (clipped) note = clipped + ' adjusted for latitude';
    }
    const result =
      path.error ||
      (path.drop
        ? 'Dropped after ' + (path.stops.length - 1) + ' hops · ' + path.drop
        : path.stops.length -
          1 +
          ' hops · ' +
          number(Math.round(path.km)) +
          ' km · ' +
          path.ms.toFixed(2) +
          ' ms');
    preview.classList.toggle('lost', !!(path.error || path.drop));
    preview.textContent = result + (note ? ' · ' + note : '');
    return true;
  };

  if (trace) {
    putRows(p.placement === 'manual' ? p.via : []);
    $('#placement').onchange = () => {
      if (selected('placement') === 'manual' && !via().length) putRows(lastGenerated);
      update();
    };
    $('#add-target').onclick = () => {
      const rows = via();
      if (rows.length >= 50) return;
      rows.push(generated({ ...p, placement: 'band', count: 1 })[0]);
      putRows(rows);
      $<HTMLInputElement>('#via-list > div:last-child input').focus();
      update();
    };
    $('#via-list').onclick = (event) => {
      const button = (event.target as HTMLElement).closest('button');
      if (!button) return;
      const rows = via(),
        i = Number(button.closest<HTMLElement>('[data-waypoint]')!.dataset.waypoint);
      const action = button.dataset.edit;
      if (action === 'remove') rows.splice(i, 1);
      else {
        const to = i + (action === 'up' ? -1 : 1);
        if (to < 0 || to >= rows.length) return;
        [rows[i], rows[to]] = [rows[to], rows[i]];
      }
      putRows(rows);
      update();
    };
  }
  form.oninput = (e) => {
    if ((e.target as HTMLElement).id !== 'placement') update();
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!update()) return;
    lab.policy = trial.policy;
    lab.downlinks = trial.downlinks;
    lab.time = trial.time;
    if (local) lab.showCheckpoints = input('checkpoints').checked;
    $<HTMLDialogElement>('dialog').close();
    lab.invalidate();
    apply();
  };
  update();
}
