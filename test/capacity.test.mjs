import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recommendCapacity } from '../backend/capacity.ts';
import { Calendar } from '../backend/calendar.ts';
import { schedule, MAX_SLOTS, MAX_EDGES } from '../schedule.ts';
import { demo } from '../src/data.ts';

async function plan(input, calendar) {
  const result = await schedule(input, false, undefined, calendar?.excludes);
  return recommendCapacity({ ...input, result, version: 1 }, calendar);
}
function add(input, extras) {
  const slots = extras.map((s, i) => ({
    ...s,
    id: 'extra-' + i,
    mentor: 'Panel ' + i,
    active: true,
  }));
  return { ...input, slots: [...input.slots, ...slots] };
}
const student = (id, ...times) => ({ id, name: 'Candidate ' + id, topic: 'DSA', times });

test('the sample explains both bottlenecks and reproduces all four capacity scenarios', async () => {
  const { baseline, suggestions, bottlenecks } = await plan(demo);
  assert.equal(baseline, 19);
  assert.deepEqual(suggestions, [
    { topic: 'DSA', time: '10:00' },
    { topic: 'Web', time: '10:00' },
  ]);
  assert.deepEqual(
    bottlenecks,
    ['DSA', 'Web'].map((topic) => ({
      topic,
      students: 3,
      slots: 2,
      starts: ['10:00', '10:30'],
    })),
  );
  for (const [extra, expected] of [
    [[], 19],
    [[{ topic: 'DSA', time: '09:00' }], 19],
    [[suggestions[0]], 20],
    [suggestions, 21],
  ]) {
    const result = await schedule(add(demo, extra));
    assert.equal(result.optimized.matches.length, expected);
  }
  assert.deepEqual((await plan(add(demo, suggestions))).suggestions, []);
});

test('alternating paths expose a chain of occupied slots and an alternative requiring a move', async () => {
  const input = {
    slots: demo.slots.slice(0, 2),
    students: [
      student('a', '09:00', '09:30'),
      student('b', '09:30', '10:00'),
      student('c', '09:00'),
    ],
  };
  const result = await plan(input);
  assert.deepEqual(result.bottlenecks, [
    { topic: 'DSA', students: 3, slots: 2, starts: ['09:00', '09:30'] },
  ]);
  const alternative = await schedule(add(input, [{ topic: 'DSA', time: '10:00' }]));
  assert.equal(alternative.optimized.matches.length, 3);
});

test('a missing topic and duplicate demand receive distinct seats, even with cancelled slots', async () => {
  const input = {
    slots: [{ ...demo.slots[0], active: false }],
    students: [
      student('a', '09:00'),
      student('b', '09:00', '09:30'),
      student('c', '09:00'),
      { ...student('d', '11:00'), topic: 'Web' },
    ],
  };
  const result = await plan(input);
  assert.deepEqual(
    result.suggestions.map((s) => s.time),
    ['09:00', '09:00', '09:30', '11:00'],
  );
  assert.equal(result.bottlenecks[0].slots, 0);
  assert.equal((await schedule(add(input, result.suggestions))).optimized.matches.length, 4);
});

test('company dates, exact times, breaks and cancelled slots constrain suggestions', async () => {
  const day = '2027-03-09',
    next = '2027-03-10';
  const input = {
    slots: [day, next].map((date, i) => ({ ...demo.slots[i], date, active: false })),
    students: [student('a', '09:30'), student('b', day + ' 09:30'), student('c', day + ' 10:00')],
  };
  const calendar = new Calendar(
    input.students.map(({ id }) => ({
      id,
      date: day,
      time: '09:00',
      driveId: 'other',
      company: 'First',
    })),
    30,
  );
  const result = await plan(input, calendar);
  assert.equal(result.unavailable, 1);
  assert.deepEqual(result.suggestions, [
    { topic: 'DSA', time: '10:00', date: day },
    { topic: 'DSA', time: '09:30', date: next },
  ]);
  const testRun = await schedule(
    add(input, result.suggestions),
    false,
    undefined,
    calendar.excludes,
  );
  assert.equal(testRun.optimized.matches.length, 2);
  assert.equal(testRun.optimized.waiting[0].student, 'b');
});

test('recommendations respect the slot and eligible-pair limits', async () => {
  const students = [student('a', '09:00'), student('b', '09:00')];
  const slots = Array.from({ length: MAX_SLOTS - 1 }, (_, i) => ({
    ...demo.slots[0],
    id: String(i),
    mentor: 'M' + i,
    active: false,
  }));
  const input = { students, slots };
  const one = await plan(input);
  assert.equal(one.suggestions.length, 1);
  assert.equal(one.limited, 1);
  const result = await schedule({ students, slots: [] });
  const full = await recommendCapacity({
    students,
    slots: [],
    result: { ...result, edges: MAX_EDGES - 1 },
  });
  assert.equal(full.suggestions.length, 0);
  assert.equal(full.limited, 2);
});

test('each subset improves coverage by its size across seeded timetables', async () => {
  let seed = 7321;
  const pick = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let trial = 0; trial < 25; trial++) {
    const slots = demo.slots.slice(0, pick(6)).map((s) => ({ ...s, active: pick(4) > 0 }));
    const students = Array.from({ length: 7 }, (_, i) =>
      student(String(i), ...Array.from({ length: pick(3) + 1 }, () => demo.slots[pick(5)].time)),
    );
    const input = { students, slots };
    const result = await plan(input);
    const subset = result.suggestions.filter(() => pick(2));
    assert.equal(result.suggestions.length, students.length - result.baseline);
    assert.equal(
      (await schedule(add(input, subset))).optimized.matches.length,
      result.baseline + subset.length,
    );
    assert.equal(
      result.bottlenecks.reduce((n, g) => n + g.students - g.slots, 0),
      result.suggestions.length,
    );
  }
});
