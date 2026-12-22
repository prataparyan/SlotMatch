import { readFileSync } from 'node:fs';
import { solve } from '../runtime.ts';
import { schedule } from '../schedule.ts';
import { demo } from '../src/data.ts';

const sample = await schedule(demo);
console.log(
  '21-student demo. First-fit',
  sample.greedy.matches.length,
  'Maximum',
  sample.optimized.matches.length,
);
const input = readFileSync('test/cases/09-large.in', 'utf8');
const [header, ...edges] = input.trim().split('\n');
const [n, m, e] = header.split(' ').map(Number);
const groups = Array.from({ length: n }, (): number[] => []);
for (const line of edges) {
  const [u, v] = line.split(' ').map(Number);
  groups[u - 1].push(v);
}
let seed = 511;
function shuffle<T>(list: T[]) {
  const result = list.slice();
  for (let i = list.length - 1; i > 0; i--) {
    seed = (seed * 48271) % 2147483647;
    const j = seed % (i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
const trials: { run: number; greedy: number; maximum: number; extra: number; ms: number }[] = [];
for (let run = 1; run <= 15; run++) {
  const pairs = shuffle(groups).flatMap((vs, i) => vs.map((v) => i + 1 + ' ' + v));
  const start = performance.now();
  const values = (await solve(header + '\n' + pairs.join('\n'), ['--compare']))
    .split(/\s+/)
    .map(Number);
  const ms = performance.now() - start;
  const greedy = values[0],
    maximum = values[2 * greedy + 1];
  trials.push({ run, greedy, maximum, extra: maximum - greedy, ms: +ms.toFixed(2) });
}
console.log('Synthetic graph', { students: n, slots: m, edges: e });
console.table(trials);
const median = (k: keyof (typeof trials)[number]) =>
  trials.map((t) => t[k]).sort((a, b) => a - b)[7];
console.log('Median of 15 seeded student orders', {
  greedy: median('greedy'),
  maximum: median('maximum'),
  ms: median('ms'),
});
console.log('Time includes process startup, I/O and both matching strategies.');
