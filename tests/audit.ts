import assert from 'node:assert/strict';
import { Lab } from '../src/state.ts';
import { period } from '../src/orbit.ts';
import { traceProfiles, type Policy } from '../src/policy.ts';
import type { Algorithm } from '../src/routing.ts';

// Paired departures. Every policy sees the same link graph at each time.
// Count every attempt in delivery, and only successful paths in delay and hops.
const lab = new Lab();
lab.load('Thesis Delta');
lab.setMode('Packet route');
const runs = 48;
const cases: { label: string; algorithm: Algorithm; policy?: Policy }[] = [
  { label: 'Dijkstra', algorithm: 'Distance' },
  { label: 'BFS', algorithm: 'Hops' },
  { label: 'DisCoRoute', algorithm: 'DisCoRoute' },
  { label: 'Greedy', algorithm: 'Greedy' },
  ...traceProfiles.map((entry) => ({ ...entry, algorithm: 'Trace' as const })),
];
const quantile = (values: number[], p: number) =>
  values.length ? [...values].sort((a, b) => a - b)[Math.ceil(values.length * p) - 1].toFixed(2) : '—';
const step = period(lab.shell) / runs;
console.log('TUM · ' + runs + ' departures · ' + step.toFixed(5) + ' s apart · ground links included');
console.log('| Destination | Method | Delivered | Median hops | P95 hops | Median ms | Failures |');
console.log('| --- | --- | ---: | ---: | ---: | ---: | --- |');
for (const to of ['Sydney', 'Santiago', 'Cupertino']) {
  lab.to = to;
  const rows = cases.map(() => ({
    hops: [] as number[],
    ms: [] as number[],
    failures: new Map<string, number>(),
  }));
  for (let i = 0; i < runs; i++) {
    lab.time = i * step;
    lab.invalidate();
    const frame = lab.frame();
    const distance = lab.plan(frame, 'Distance');
    const hops = lab.plan(frame, 'Hops');
    for (const [index, c] of cases.entries()) {
      const path = lab.plan(frame, c.algorithm, c.policy);
      const row = rows[index];
      const problem = path.error || path.drop;
      if (problem) {
        const reason = problem.includes('loop')
          ? 'loop'
          : problem.includes('hop limit')
            ? 'hop limit'
            : problem;
        row.failures.set(reason, 1 + (row.failures.get(reason) ?? 0));
        continue;
      }
      assert.equal(path.stops.at(-1)?.name, to);
      assert.ok(!distance.error && path.km >= distance.km - 1e-6);
      assert.ok(!hops.error && path.stops.length >= hops.stops.length);
      row.hops.push(path.stops.length - 1);
      row.ms.push(path.ms);
    }
  }
  for (const [i, r] of rows.entries()) {
    const failed = Array.from(r.failures, ([key, count]) => count + ' ' + key).join(', ') || '—';
    console.log(
      `| ${to} | ${cases[i].label} | ${r.hops.length}/${runs} | ${quantile(r.hops, 0.5)} | ${quantile(r.hops, 0.95)} | ${quantile(r.ms, 0.5)} | ${failed} |`,
    );
  }
}
