import { test } from 'node:test';
import assert from 'node:assert/strict';
import { propose, sampleDrive, report, updateStatus } from '../src/demo/model.ts';
import { recommendCapacity } from '../backend/capacity.ts';

test('demo previews the recommended slots without changing the original or another visit', async () => {
  const original = await sampleDrive();
  assert.equal(original.result.greedy.matches.length, 15);
  assert.equal(original.result.optimized.matches.length, 19);
  const { suggestions } = await recommendCapacity(original);
  assert.equal(suggestions.length, 2);
  const additions = suggestions.map((slot, i) => ({
    ...slot,
    id: 'extra' + i,
    mentor: 'Extra ' + i,
    active: true,
  }));
  const { drive, preview } = await propose(
    { ...original, slots: [...original.slots, ...additions] },
    original,
  );
  assert.deepEqual([preview.before, preview.after, preview.waiting], [19, 21, 0]);
  assert.equal(report(drive).drives[0].scheduled, 21);
  assert.equal(report(original).drives[0].scheduled, 19);
  assert.deepEqual(report(drive).drives[1], report(original).drives[1]);
  assert.equal((await sampleDrive()).slots.length, original.slots.length);
});

test('demo locks running interviews and updates completion figures only for this visit', async () => {
  const initial = await sampleDrive();
  const running = updateStatus(initial, initial.live[0].liveId, 'start');
  const slot = running.result.optimized.matches[0].slot;
  const slots = running.slots.map((s) => (s.id === slot ? { ...s, active: false } : s));
  await assert.rejects(propose({ ...running, slots }, running), /Reset the running/);
  const done = updateStatus(running, running.live[0].liveId, 'complete');
  assert.equal(report(done).drives[0].completed, 1);
  assert.equal(report(initial).drives[0].completed, 0);
  const reset = updateStatus(done, done.live[0].liveId, 'reset');
  const { drive } = await propose({ ...reset, slots }, reset);
  assert.equal(report(drive).drives[0].cancelled, 1);
});
