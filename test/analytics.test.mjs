import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { database } from '../backend/database.ts';
import { placementAnalytics } from '../backend/analytics.ts';
import { insertCollege } from '../backend/colleges.ts';
import { getCapacity, getDrive, deleteDrive, updateDrive } from '../backend/drives.ts';
import { changeInterview } from '../backend/interviews.ts';
import { aggregate, driveRows, percent, rates } from '../src/analyticsModel.ts';

test('empty selections have no peak or invented percentages', () => {
  const summary = aggregate([]);
  assert.equal(summary.waiting, 0);
  assert.equal(summary.peak, 0);
  assert.deepEqual(summary.peaks, []);
  for (const value of Object.values(rates(summary))) assert.equal(percent(value), '—');
});

test(
  'college analytics across drives, dates, status changes and cancellations',
  { timeout: 60000 },
  async (t) => {
    const folder = await mkdtemp(join(tmpdir(), 'slotmatch-analytics-'));
    const db = await database({ folder });
    t.after(async () => {
      await db.close();
      await rm(folder, { recursive: true, force: true });
    });
    const client = db.prisma;
    const account = (username) =>
      client.user.create({ data: { username, passwordHash: 'disabled' } });
    const owner = await account('owner');
    const peer = await account('peer');
    const rows = Array.from({ length: 5 }, (_, i) => ({
      enrollment_id: String(i + 1),
      name: 'Person ' + i,
      eligible: i === 4 ? 'No' : 'Yes',
    }));
    const applicant = (id, time) => ({
      enrollment_id: String(id),
      topic: 'DSA',
      available_times: time,
      status: time ? 'Shortlisted' : 'Applied',
    });
    const slot = (slot_id, start_time, interview_date, active = 'yes') => ({
      slot_id,
      start_time,
      interview_date,
      active,
      topic: 'DSA',
      mentor_id: 'Panel',
    });
    const first = '2027-02-10',
      last = '2027-02-11';
    const campus = await client.$transaction((tx) =>
      insertCollege(tx, owner.id, { name: 'Examples', code: 'EX', rows }, [
        {
          company: 'Company A',
          name: 'Morning',
          date: first,
          applications: [
            applicant(1, '09:00'),
            applicant(2, '10:30'),
            applicant(3, '11:00'),
            applicant(4, ''),
          ],
          slots: [
            slot('1', '09:00', first),
            slot('2', '10:30', last),
            slot('3', '11:00', first, 'no'),
            slot('4', '14:00', last),
          ],
        },
        {
          company: 'Company A',
          name: 'No slots',
          date: '2027-03-01',
          applications: [applicant(1, '09:00')],
          slots: [],
        },
        {
          company: 'Company B',
          name: 'Overlap',
          date: first,
          applications: [applicant(1, '09:00')],
          slots: [slot('only', '09:00', first, 'no')],
        },
      ]),
    );
    const read = () => placementAnalytics(client, owner.id, campus);
    const report = await read();
    const [empty] = report.drives;
    const d = report.drives.find((drive) => drive.name === 'Morning');
    const blocked = report.drives.find((drive) => drive.name === 'Overlap');
    await t.test(
      'a repeat applicant counts in each drive while eligibility stays college-wide',
      () => {
        assert.equal(report.eligible, 4);
        assert.equal(report.roster, 5);
        assert.equal(empty.name, 'No slots');
        assert.deepEqual([d.date, d.lastDate], [first, last]);
        assert.deepEqual(d.hours, [
          { hour: 9, scheduled: 1 },
          { hour: 10, scheduled: 1 },
        ]);
        assert.deepEqual(d.interviewers, [
          { mentor: 'Panel', scheduled: 2, active: 3, completed: 0, cancelled: 1 },
        ]);
        const all = aggregate(report.drives);
        assert.deepEqual(all.peaks, [9, 10]);
        assert.equal(all.waiting, 3);
        assert.deepEqual(all.companies, [
          { company: 'Company A', applications: 5, shortlisted: 4 },
          { company: 'Company B', applications: 1, shortlisted: 1 },
        ]);
        assert.deepEqual(rates(all), {
          shortlist: 83.3,
          completion: 0,
          efficiency: 40,
          utilization: 66.7,
          cancellation: 40,
        });
        assert.equal(driveRows([d])[0].cancellation_pct, 25);
      },
    );
    await t.test(
      'only owners can read analytics, even after granting coordination access',
      async () => {
        await client.membership.create({
          data: { driveId: d.id, userId: peer.id, role: 'COORDINATOR' },
        });
        await assert.rejects(placementAnalytics(client, peer.id, campus), { status: 403 });
        const separate = await client.$transaction((tx) =>
          insertCollege(tx, owner.id, { name: 'Other college', code: 'SECOND', rows }, []),
        );
        assert.deepEqual((await placementAnalytics(client, owner.id, separate)).drives, []);
      },
    );
    await t.test('zero capacity and calendar conflicts have distinct recommendations', async () => {
      assert.equal(rates(empty).utilization, null);
      assert.equal(rates(empty).cancellation, null);
      assert.equal(rates(blocked).cancellation, 100);
      assert.equal(rates(blocked).completion, null);
      const plan = await getCapacity(client, empty.id, owner.id);
      assert.equal(plan.suggestions.length, 1);
      const overlap = await getCapacity(client, blocked.id, owner.id);
      assert.equal(overlap.unavailable, 1);
      assert.equal(overlap.suggestions.length, 0);
    });
    await t.test(
      'completion tracks live status, and restoring a cancelled slot removes it from the numerator',
      async () => {
        const drive = await getDrive(client, d.id, owner.id);
        const { next } = await changeInterview(client, peer, drive.live[0].liveId, {
          action: 'start',
        });
        const running = (await read()).drives.find((r) => r.id === d.id);
        assert.equal(running.completed, 0);
        assert.equal(running.running, 1);
        await changeInterview(client, peer, next.liveId, { action: 'complete' });
        const complete = (await read()).drives.find((r) => r.id === d.id);
        assert.equal(complete.completed, 1);
        assert.equal(complete.interviewers[0].completed, 1);
        assert.equal(rates(complete).completion, 50);
        const saved = await updateDrive(client, d.id, owner.id, {
          ...drive,
          slots: drive.slots.map((s) => ({ ...s, active: true })),
        });
        const restored = (await read()).drives.find((r) => r.id === d.id);
        assert.equal(restored.cancelled, 0);
        assert.equal(restored.scheduled, 3);
        assert.equal(rates(restored).completion, 33.3);
        await deleteDrive(client, d.id, owner.id, saved.drive.version);
        assert(!(await read()).drives.some((r) => r.id === d.id));
      },
    );
  },
);
