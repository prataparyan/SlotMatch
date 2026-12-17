import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { solve } from '../runtime.mjs';
import { schedule } from '../schedule.mjs';
import { demo } from '../src/data.js';
const fixtures = JSON.parse(readFileSync('test/expected.json'));
for (const { name, maximum, greedy } of fixtures) {
  test(name, async () => {
    const input = readFileSync('test/cases/' + name + '.in', 'utf8');
    const [, , , ...edges] = input.trim().split(/\s+/).map(Number);
    const valid = new Set();
    for (let i = 0; i < edges.length; i += 2) valid.add(edges[i] + ',' + edges[i + 1]);
    const out = (await solve(input, ['--compare'])).split(/\s+/).map(Number);
    let i = 0;
    for (const expected of [greedy, maximum]) {
      const count = out[i++];
      assert.equal(count, expected);
      const students = new Set(),
        slots = new Set();
      for (let j = 0; j < count; j++) {
        const u = out[i++],
          v = out[i++];
        assert(valid.has(u + ',' + v));
        assert(!students.has(u) && !slots.has(v));
        students.add(u);
        slots.add(v);
      }
    }
    assert.equal(i, out.length);
  });
}
test('cancel all Web slots and explain the missing matches', async () => {
  const data = { ...demo, slots: demo.slots.map((s) => ({ ...s, active: s.topic !== 'Web' })) };
  const result = await schedule(data);
  assert.equal(result.optimized.matches.length, 14);
  assert.equal(result.optimized.waiting.filter((w) => w.reason === 'No compatible slot').length, 6);
  assert.equal(result.optimized.waiting.length, 7);
});
test('case-insensitive topics, unused slots and duplicate times', async () => {
  const result = await schedule({
    students: [{ id: 'a', name: 'A', topic: 'dsa', times: ['09:00', '09:00'] }],
    slots: demo.slots,
  });
  assert.equal(result.edges, 1);
  assert.equal(result.optimized.matches[0].slot, 'M0S0');
  assert.equal((await schedule({ students: [], slots: [] })).optimized.matches.length, 0);
});
test('invalid slot overlaps and duplicate student IDs are rejected', async () => {
  await assert.rejects(
    schedule({ ...demo, slots: [...demo.slots, { ...demo.slots[0], id: 'duplicate' }] }),
    /Overlapping/,
  );
  await assert.rejects(
    schedule({ ...demo, students: [demo.students[0], demo.students[0]] }),
    /Duplicate/,
  );
});
test('independent exhaustive search on 25 seeded small graphs', async () => {
  let seed = 241;
  const bit = () => {
    seed = (seed * 48271) % 2147483647;
    return seed % 5 < 2;
  };
  for (let trial = 0; trial < 25; trial++) {
    const rows = Array.from({ length: 6 }, () => [1, 2, 3, 4, 5].filter(bit));
    function brute(i, used) {
      if (i === rows.length) return 0;
      let best = brute(i + 1, used);
      for (const v of rows[i])
        if (!(used & (1 << v))) best = Math.max(best, 1 + brute(i + 1, used | (1 << v)));
      return best;
    }
    const edges = rows.flatMap((row, i) => row.map((v) => [i + 1, v].join(' ')));
    const input = '6 5 ' + edges.length + '\n' + edges.join('\n');
    assert.equal(parseInt(await solve(input)), brute(0, 0));
  }
});
