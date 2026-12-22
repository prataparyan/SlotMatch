import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Calendar, auditCalendar } from '../backend/calendar.ts';
import { schedule } from '../schedule.ts';

const a = { id: '20', driveId: 'A', company: 'First', date: '2027-03-31', time: '23:30' };
const b = { ...a, driveId: 'B', company: 'Second', date: '2027-04-01', time: '00:00' };
test('half-open intervals respect exact break boundaries across midnight', () => {
  assert.equal(new Calendar([a], 0).conflict('20', b), undefined);
  assert(new Calendar([a], 1).conflict('20', b));
  assert(new Calendar([b], 15).conflict('20', a));
  assert.equal(new Calendar([a], 30).conflict('20', { ...b, time: '00:30' }), undefined);
  assert.equal(new Calendar([a], 15).conflict('21', a), undefined);
  const warnings = auditCalendar([b, a], 30, new Map([['20', 'Test Student']]));
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].reason, 'Break');
  assert.equal(warnings[0].name, 'Test Student');
});
test('undated legacy bookings reserve their time until dated', () => {
  const legacy = { ...a, date: '' };
  assert(new Calendar([legacy], 0).conflict('20', { ...b, time: a.time }));
  assert(new Calendar([b], 15).conflict('20', legacy));
  assert.equal(auditCalendar([legacy, b], 15, new Map()).length, 1);
});
test('dated availability is exact, recurring options are deduplicated', async () => {
  const slots = [a.date, b.date].map((date, i) => ({
    date,
    id: String(i),
    time: '10:00',
    mentor: 'M',
    topic: 'DSA',
    active: true,
  }));
  const student = { id: '20', name: 'Test', topic: 'DSA', times: [b.date + ' 10:00'] };
  const result = await schedule({ students: [student], slots });
  assert.equal(result.optimized.matches[0].slot, '1');
  const all = await schedule({
    students: [{ ...student, times: ['10:00', ...student.times] }],
    slots,
  });
  assert.equal(all.edges, 2);
  await assert.rejects(
    schedule({ students: [student], slots: [{ ...slots[0], date: '2027-04-31' }] }),
  );
  await assert.rejects(
    schedule({ students: [student], slots: [slots[0], { ...slots[0], id: 'other' }] }),
    /Overlapping/,
  );
});
