import type { Frame, Lab } from './state.ts';
import { algorithms, type Algorithm, type Route } from './routing.ts';
import { footprint } from './geographic.ts';
import { downlinkRules, placements, traceProfiles } from './policy.ts';
import { clock, field, number } from './layout.ts';
import { satelliteName } from './orbit.ts';
import { icon } from './icons.ts';

export function linkInfo(lab: Lab, f: Frame) {
  const t = f.topology!;
  const cfg = lab.settings;
  const local = t.changes.filter((c) => c.id === lab.selected);
  const c = local.find((c) => c.before !== undefined && c.after !== undefined) ?? local[0];
  const switches = t.changes.filter((e) => e.before !== undefined && e.after !== undefined).length;
  const name = (id: number) => satelliteName(lab.shell, id);
  const title = `<small>${switches} terminals switched · ${t.pending.length} acquiring</small>`;
  if (!c) {
    const peer = f.network.find((e) => e.crossing && (e.a === lab.selected || e.b === lab.selected));
    const details = peer
      ? 'Fifth laser to ' + name(peer.a === lab.selected ? peer.b : peer.a)
      : cfg.fifth
        ? 'No fifth peer in mutual reach.'
        : cfg.mesh === 'Adaptive peers'
          ? 'Closest free adjacent peers.'
          : 'Fifth laser pairs opposite tracks.';
    return title + `<p>${name(lab.selected)} · ${details}</p>`;
  }
  const peer = c.after;
  const live = (a: number, b: number) =>
    (a === lab.selected && b === peer) || (a === peer && b === lab.selected);
  const connected = f.network.some((e) => live(e.a, e.b));
  const pending = t.pending.some((e) => live(e.a, e.b));
  const status = connected
    ? 'Connected'
    : pending
      ? 'Acquiring · ' + Math.ceil(t.ready - lab.time) + ' s'
      : 'Offline';
  return (
    title +
    `<p>${name(lab.selected)} · ${c.terminal}</p>
    <div class="peers"><span class="lost">${c.before === undefined ? 'Idle' : name(c.before)}</span> → <span class="${pending ? 'gold' : 'mint'}">${peer === undefined ? 'Idle' : name(peer)}</span></div>
    <small>${status}</small>`
  );
}

export function linkOptions(lab: Lab) {
  return `<h2>Link scheduling</h2>
  <p>Each update releases old assignments. Repointing takes the acquisition time. The routing graph excludes a laser until both endpoints are ready.</p>
  <form class="fields" id="timing-form">
    ${field('interval', 'Update interval (s)', lab.settings.interval)}
    ${field('acquisition', 'Acquisition (s)', lab.settings.acquisition)}
    <p class="invalid" role="alert"></p>
    <button class="primary">Apply timing</button>
  </form>
  <h3>Choosing neighbours</h3>
  <p><b>Fixed offsets</b> minimize the average squared distance across each boundary.</p>
  <p><b>Thesis mesh</b> pairs equal slots. Delta compensates for phase at the wrap. Star leaves the seam open and requires matching directions below 70° latitude.</p>
  <p><b>Adaptive peers</b> propose the two nearest eligible satellites in the next plane. Shorter links reserve both terminals first.</p>
  <p><b>Fifth laser</b> connects mutually nearest satellites moving in opposite directions in different planes. It has a separate terminal. All lasers respect range and Earth obstruction.</p>
  <p>Handovers count terminals that replace one peer with another in a single update. Next handover prioritizes the selected satellite, then finds another changing terminal. Timing changes also apply to packet routes.</p>`;
}

export function comparison(lab: Lab) {
  const f = lab.frame();
  const profiles = traceProfiles
    .map(({ label, policy }, i) => {
      const p = lab.plan(f, 'Trace', policy);
      const warning = p.error || p.drop;
      return `<button data-profile="${i}"><span>${label}</span>${warning ? `<small class="lost">${warning}</small>` : `<b>${p.stops.length - 1}</b><b>${number(Math.round(p.km))}</b><b>${p.ms.toFixed(2)}</b>`}</button>`;
    })
    .join('');
  const rows = (Object.keys(algorithms) as Algorithm[])
    .map((id) => {
      const route = lab.plan(f, id);
      const reason = route.error || route.drop;
      return `<button data-algorithm="${id}" aria-pressed="${id === lab.algorithm}">
    <span>${algorithms[id]}</span>${reason ? '' : `<b>${route.stops.length - 1}</b><b>${number(Math.round(route.km))}</b><b>${route.ms.toFixed(2)}</b>`}
    ${reason ? `<small class="lost">${route.drop ? 'Dropped · ' : ''}${reason}</small>` : ''}</button>`;
    })
    .join('');
  return `<h2>Compare algorithms</h2><p>${lab.from} → ${lab.to} · ${clock(lab.time)}<br>${number(f.network.length)} active ISLs · ${lab.elevation}° elevation · ${downlinkRules[lab.downlinks]} downlinks</p>
  <div id="comparison"><div><span>Choose a route</span><b>Hops</b><b>km</b><b>ms</b></div>${rows}
    <div><span>Trace presets</span><b>Hops</b><b>km</b><b>ms</b></div>${profiles}</div>
  <button class="primary" id="sweep">Compare GCR over one orbit ${icon('right', 13)}</button>
  <p>Choose a preset to reset the GCR settings and run Trace with ten targets, exact egress and equal weights. The June rule reduces radii from the first latitude adjustment onwards.</p>
  <p>Hops include uplink and downlink. Delay counts propagation only. Select an algorithm to replay its result on the globe.</p>
  <h3>What each router knows</h3>
  <p>Dijkstra and BFS use the full graph. Greedy and Trace use local neighbours and divide target distance by status weight. DisCoRoute uses Walker grid coordinates and flight direction to choose where to cross planes.</p>`;
}

export function tripInfo(lab: Lab, f: Frame) {
  const path = f.route!;
  if (lab.rerouting)
    return `<div class="stat"><span>${path.stops.length - 1} hops · ${number(Math.round(path.km))} km</span><b>${path.ms.toFixed(2)} ms</b></div>
    <p>${path.drop || number(f.network.length) + ' active links · ' + (f.topology?.pending.length ?? 0) + ' acquiring'}</p>
    <button id="itinerary">Inspect current path ${icon('right', 13)}</button>`;
  const { a, b, hop } = f.packet!;
  const done = lab.packetProgress === 1;
  const index = done && path.drop ? hop : hop - 1;
  const decision = path.decisions[index];
  const target = decision?.target;
  const goal =
    target === undefined
      ? ''
      : path.checkpoints[target].destination
        ? 'Egress'
        : `Target ${target + 1} / ${path.checkpoints.length - 1}`;
  const checkpoint = target !== undefined ? path.checkpoints[target] : undefined;
  const threshold = checkpoint?.destination
    ? footprint(lab.shell, lab.elevation) - checkpoint.radius
    : checkpoint?.radius;
  const detail =
    threshold === undefined
      ? ''
      : `<div class="reach">${decision.distance === undefined ? (lab.algorithm === 'Trace' ? placements[lab.policy.placement] : 'Destination only') : 'Nadir ' + number(Math.round(decision.distance)) + ' km'} · limit ${number(Math.round(threshold))} km</div>`;
  const heading = done
    ? path.drop
      ? 'Packet dropped'
      : 'Delivered to ' + lab.to
    : 'Hop ' + hop + ' of ' + (path.stops.length - 1);
  return `<div class="stat"><span>${number(Math.round(path.km))} km</span><b>${path.ms.toFixed(2)} ms</b></div>
  <div class="hop"><small>${heading}${goal ? ' · ' + goal : ''}</small><strong>${a.name} → ${b.name}</strong></div>
  ${detail}
  ${path.drop ? `<p class="lost">Drop at ${path.stops.at(-1)!.name} · ${path.drop}</p>` : ''}
  <p>${decision?.reason ?? ''}</p>
  <button id="itinerary">Inspect all hops ${icon('right', 13)}</button>`;
}

export function itineraryHTML(lab: Lab, path: Route) {
  const coverage = footprint(lab.shell, lab.elevation);
  const rows = path.stops
    .map((stop, i) => {
      const d = path.decisions[i];
      const c = d?.target === undefined ? undefined : path.checkpoints[d.target];
      const goal = c
        ? c.destination
          ? 'Egress · ' + Math.round(coverage - c.radius) + ' km acceptable distance'
          : 'Target ' +
            (d.target! + 1) +
            ' · ' +
            Math.round(c.radius) +
            ' km radius' +
            (c.clipped ? ' · latitude adjusted' : '')
        : '';
      const weighted = d?.candidates?.some((c) => c.weight !== 1);
      const choices = d?.candidates
        ?.slice(0, 5)
        .map(
          (x) =>
            `${satelliteName(lab.shell, x.id)} (${Math.round(x.distance)} km${weighted ? ' ÷ ' + number(x.weight) + ' = ' + number(Math.round(x.score)) : ''})`,
        )
        .join(', ');
      return `<button data-hop="${stop.km / path.km}">
      <b>${i}. ${stop.name}</b><span>${((stop.km / path.km) * path.ms).toFixed(2)} ms</span>
      ${goal ? `<small class="mint">${goal}${d.distance === undefined ? '' : ' · nadir ' + number(Math.round(d.distance)) + ' km'}</small>` : ''}
      <small>${d?.reason ?? 'Delivered'}</small>
      ${choices ? `<small>Ranked by ${weighted ? 'distance ÷ weight' : 'target distance'} · ${choices}${d.candidates!.length > 5 ? '…' : ''}</small>` : ''}
      </button>`;
    })
    .join('');
  return `<h2>${lab.from} → ${lab.to}</h2><p>${algorithms[lab.algorithm]} · ${clock(lab.time)}<br>Select a relay to jump to its forwarding decision.</p><div id="stops">${rows}</div>`;
}
