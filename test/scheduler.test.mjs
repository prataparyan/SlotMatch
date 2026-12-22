import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { solve } from '../runtime.ts';
import { schedule } from '../schedule.ts';
import { demo } from '../src/data.ts';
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
test('preserve mentor and time across re-keyed slots, but reroute to schedule more students', async () => {
  const [a, b] = demo.slots;
  const student = { ...demo.students[0], times: [a.time, b.time] };
  const prior = new Map([[student.id, { name: student.name, slot: a }]]);
  const slots = [b, { ...a, id: 'new-key' }];
  const plan = async (students, slots) =>
    (await schedule({ students, slots }, false, prior)).optimized;
  const stable = await plan([student], slots);
  assert.deepEqual(stable.matches, [{ student: student.id, slot: 'new-key' }]);
  const expanded = await plan([student, demo.students[2]], slots);
  assert.deepEqual(expanded.matches, [
    { student: student.id, slot: b.id },
    { student: demo.students[2].id, slot: 'new-key' },
  ]);
  const sameTime = await plan([student], [b, { ...a, mentor: 'Replacement' }]);
  assert.equal(sameTime.matches[0].slot, a.id);
  const reused = await plan(
    [student],
    [
      { ...b, id: a.id },
      { ...a, id: 'real' },
    ],
  );
  assert.equal(reused.matches[0].slot, 'real');
  assert.deepEqual((await plan([student], [])).matches, []);
});

test('rescheduling agrees with exhaustive search on 40 seeded graphs, including ties', async () => {
  let seed = 579;
  const pick = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let trial = 0; trial < 40; trial++) {
    const slots = demo.slots.slice(0, 5);
    const students = demo.students.slice(0, 6).map((s) => ({
      ...s,
      times: slots.filter(() => pick(2)).map((v) => v.time),
    }));
    for (const s of students) if (!s.times.length) s.times.push('22:00');
    const prior = new Map(
      students
        .slice(0, 5)
        .map((s, i) => [
          s.id,
          { name: s.name, slot: { ...slots[i], mentor: pick(2) ? slots[i].mentor : 'Old' } },
        ]),
    );
    const result = (await schedule({ students, slots }, false, prior)).optimized.matches;
    // Each digit represents a separate objective. No count can reach ten.
    function score(s, v) {
      const old = prior.get(s.id)?.slot;
      return 100 + (old?.time === v.time ? (old.mentor === v.mentor ? 11 : 1) : 0);
    }
    function brute(i, used) {
      if (i === students.length) return 0;
      const s = students[i];
      let best = brute(i + 1, used);
      slots.forEach((v, j) => {
        if (!(used & (1 << j)) && s.times.includes(v.time))
          best = Math.max(best, score(s, v) + brute(i + 1, used | (1 << j)));
      });
      return best;
    }
    assert.equal(new Set(result.map((m) => m.student)).size, result.length);
    assert.equal(new Set(result.map((m) => m.slot)).size, result.length);
    const total = result.reduce((sum, m) => {
      const s = students.find((s) => s.id === m.student);
      const v = slots.find((v) => v.id === m.slot);
      assert(s.times.includes(v.time));
      return sum + score(s, v);
    }, 0);
    assert.equal(total, brute(0, 0), 'trial ' + trial);
  }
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
