import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runLab } from '../backend/lab.ts';
import { solve } from '../runtime.ts';
import { count, examples, linksFor, playback } from '../src/labModel.ts';

test('Greedy trap shows Rahul’s whole alternating path, then flips it in one step', async () => {
  const graph = examples[0].graph;
  const result = await runLab(graph);
  const greedy = playback(graph, 'greedy', result.greedy);
  assert.deepEqual(greedy.at(-1).matches.slice(1), [1, 0, 3, 4]);
  const frames = playback(graph, 'optimized', result.optimized);
  const bfs = frames.find((f) => f.kind === 'bfs' && f.phase === 2);
  assert.deepEqual(bfs.queue, [2]);
  const nextLayer = frames.find((f) => f.kind === 'discover' && f.phase === 2);
  assert.equal(nextLayer.levels[1], 1);
  assert.deepEqual(nextLayer.queue, [1]);
  const index = frames.findIndex((f) => f.found && f.path.length > 1);
  assert.ok(index > 0);
  const before = frames[index];
  assert.equal(before.phase, 2);
  assert.deepEqual(before.matches, greedy.at(-1).matches);
  assert.deepEqual(linksFor(before), {
    added: [
      [2, 1],
      [1, 2],
    ],
    released: [[1, 1]],
  });
  assert.equal(frames[index + 1].kind, 'flip');
  assert.deepEqual(frames[index + 1].matches.slice(1), [2, 1, 3, 4]);
  assert.equal(count(frames.at(-1).matches), 4);
});

test('DFS discards a failed branch before showing the successful route', async () => {
  const graph = examples.find((example) => example.name === 'DFS backtracking').graph;
  const run = await runLab(graph);
  const frames = playback(graph, 'optimized', run.optimized);
  const at = frames.findIndex((f) => f.kind === 'backtrack');
  assert.ok(at > 0);
  assert.deepEqual(frames[at - 1].path, [[3, 1]]);
  assert.deepEqual(frames[at].path, []);
  assert.deepEqual(frames[at + 1].path, [[3, 2]]);
  assert.deepEqual(frames.at(-1).matches.slice(1), [1, 3, 2]);
});

test('Every replay uses legal one-to-one matches and ends at the regular solver output', async () => {
  let seed = 21;
  const pick = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const graphs = [
    ...examples.map((x) => x.graph),
    { slots: 1, options: [[]] },
    { slots: 2, options: [[2, 1], [], [1]] },
    { slots: 6, options: Array.from({ length: 6 }, () => [1, 2, 3, 4, 5, 6]) },
  ];
  for (let j = 0; j < 30; j++) {
    const slots = 1 + pick(6);
    graphs.push({
      slots,
      options: Array.from({ length: 1 + pick(6) }, () =>
        Array.from({ length: slots }, (_, i) => i + 1).filter(() => pick(2)),
      ),
    });
  }
  for (const graph of graphs) {
    const n = graph.options.length;
    const edges = graph.options.flatMap((row, i) =>
      [...row].sort((a, b) => a - b).map((v) => i + 1 + ' ' + v),
    );
    const input = [n, graph.slots, edges.length].join(' ') + '\n' + edges.join('\n') + '\n';
    const numbers = (await solve(input, ['--compare'])).split(/\s+/).map(Number);
    const run = await runLab(graph);
    let p = 0;
    for (const algorithm of ['greedy', 'optimized']) {
      const expected = Array(n + 1).fill(0);
      const size = numbers[p++];
      for (let j = 0; j < size; j++) {
        const u = numbers[p++],
          v = numbers[p++];
        expected[u] = v;
      }
      assert.ok(Number.isSafeInteger(run[algorithm].ns) && run[algorithm].ns >= 0);
      const frames = playback(graph, algorithm, run[algorithm]);
      let matched = 0;
      for (const frame of frames) {
        if (frame.kind === 'take' || frame.kind === 'flip') matched++;
        assert.equal(count(frame.matches), matched);
        assert.equal(new Set(frame.matches.filter(Boolean)).size, matched);
        for (let u = 1; u <= n; u++)
          if (frame.matches[u]) assert.ok(graph.options[u - 1].includes(frame.matches[u]));
        for (const [u, v] of frame.path) assert.ok(graph.options[u - 1].includes(v));
        assert.doesNotMatch(frame.title + ' ' + frame.detail, /undefined|NaN/);
      }
      assert.deepEqual(frames.at(-1).matches, expected);
    }
  }
});

test('Lab rejects malformed edges and oversized examples before running C++', async () => {
  for (const bad of [
    null,
    {},
    { slots: 7, options: [[1]] },
    { slots: 0, options: [[]] },
    { slots: 2, options: [] },
    { slots: 2, options: Array(7).fill([]) },
    ...[[0], [3], ['1'], [1, 1], [1.5], null].map((row) => ({ slots: 2, options: [row] })),
  ])
    await assert.rejects(runLab(bad), { status: 400 });
});
