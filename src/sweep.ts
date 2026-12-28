import type { Lab } from './state.ts';
import { period } from './orbit.ts';
import { traceProfiles, type Policy } from './policy.ts';
import { $, clock, number } from './layout.ts';

type Run = { label: string; algorithm: 'Greedy' | 'Trace'; policy: Policy };
type Sample = { hops: number; failure: string; ms: number };

export async function inspectOrbit(lab: Lab, show: (html: string) => void, replay: () => void) {
  const count = 48,
    step = period(lab.shell) / count;
  const trial = lab.experiment();
  trial.setMode('Laser links');
  const runs: Run[] = [
    { label: 'Greedy', algorithm: 'Greedy', policy: trial.policy },
    { label: 'Current Trace', algorithm: 'Trace', policy: trial.policy },
    ...traceProfiles.map((p) => ({ ...p, algorithm: 'Trace' as const })),
  ];
  show(`<h2>GCR over one orbit</h2>
  <p>${lab.from} → ${lab.to} · ${count} departures, ${number(step)} seconds apart. Each column uses the same mesh for every policy.</p>
  <div id="sweep-results" role="status">Calculating routes…</div>`);
  const dialog = $<HTMLDialogElement>('dialog');
  const panel = $('#sweep-results');
  const results: Sample[][] = runs.map(() => []);
  let highest = 1;
  let yieldAt = performance.now() + 24;
  for (let i = 0; i < count; i++) {
    if (performance.now() >= yieldAt) {
      panel.textContent = 'Calculating departure ' + (i + 1) + ' of ' + count + '…';
      await new Promise(requestAnimationFrame);
      if (!dialog.open || !panel.isConnected) return;
      yieldAt = performance.now() + 24;
    }
    trial.time = lab.time + i * step;
    trial.invalidate();
    const frame = trial.frame();
    for (const [j, run] of runs.entries()) {
      const path = trial.plan(frame, run.algorithm, run.policy);
      const hops = path.stops.length - 1,
        failure = path.drop || path.error;
      if (!failure) highest = Math.max(highest, hops);
      results[j].push({ hops, ms: path.ms, failure });
    }
  }

  panel.removeAttribute('role');
  const rows = results
    .map((samples, i) => {
      const delivered = samples
        .filter((s) => !s.failure)
        .map((s) => s.hops)
        .sort((a, b) => a - b);
      const p95 = delivered[Math.ceil(delivered.length * 0.95) - 1] ?? '—';
      const bars = samples
        .map(
          (s) =>
            `<i class="${s.failure ? 'failure' : ''}" style="height:${s.failure ? 100 : Math.max(4, (s.hops * 100) / highest)}%"></i>`,
        )
        .join('');
      return `<button data-run="${i}"><strong>${runs[i].label}</strong>
      <span>${delivered.length}/${count} delivered · P95 ${p95} hops</span>
      <div class="columns" aria-hidden="true">${bars}</div><small></small></button>`;
    })
    .join('');
  panel.innerHTML = `<div class="stat"><label for="sample-time" id="sample-label"></label><button id="next-failure">Next failure</button></div>
    <input id="sample-time" aria-label="Sample departure" type="range" min="0" max="${count - 1}" step="1" value="0">
    <div id="samples">${rows}</div>
    <p>Height shows hop count, including ground links. Red marks failed attempts. P95 is the 95th percentile of delivered hop counts. Select a departure, then choose a row to replay it.</p>`;
  const slider = $<HTMLInputElement>('#sample-time');
  const failures = results[0].map((_, i) => i).filter((i) => results.some((r) => r[i].failure));
  const buttons = Array.from(panel.querySelectorAll<HTMLButtonElement>('[data-run]'));
  function update() {
    const i = slider.valueAsNumber;
    $('#sample-label').textContent =
      'Departure ' + (i + 1) + ' / ' + count + ' · ' + clock(lab.time + i * step);
    slider.setAttribute('aria-valuetext', $('#sample-label').textContent!);
    slider.style.setProperty('--fill', (i * 100) / (count - 1) + '%');
    for (const [j, btn] of buttons.entries()) {
      const s = results[j][i];
      btn.querySelector('small')!.textContent = s.failure || s.hops + ' hops · ' + s.ms.toFixed(2) + ' ms';
      btn.querySelector('small')!.classList.toggle('lost', !!s.failure);
      btn.querySelector('.selected-time')?.classList.remove('selected-time');
      btn.querySelector('.columns')!.children[i].classList.add('selected-time');
    }
  }
  slider.oninput = update;
  $('#next-failure').hidden = !failures.length;
  $('#next-failure').onclick = () => {
    slider.valueAsNumber = failures.find((i) => i > slider.valueAsNumber) ?? failures[0];
    update();
  };
  for (const [j, btn] of buttons.entries())
    btn.onclick = () => {
      lab.time += slider.valueAsNumber * step;
      lab.policy = { ...runs[j].policy };
      lab.algorithm = runs[j].algorithm;
      lab.rerouting = false;
      lab.follow = true;
      lab.invalidate();
      dialog.close();
      replay();
    };
  update();
}
