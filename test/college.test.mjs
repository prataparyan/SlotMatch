import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { database } from '../backend/database.ts';
import { api } from '../backend/api.ts';
import { setupColleges } from '../backend/collegeSetup.ts';
import { campuses } from '../src/collegeDirectory.ts';
import {
  exampleAllocations,
  exampleApplications,
  exampleRoster,
  exampleSlots,
} from '../src/campusExample.ts';

test('College registration and placements', { timeout: 90000 }, async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'slotmatch-campus-'));
  const db = await database({ folder });
  const server = api(db.prisma).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await db.close();
    await rm(folder, { recursive: true, force: true });
  });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const client = () => {
    let cookie = '';
    return async (path, data, expected = 200, method = data ? 'POST' : 'GET') => {
      const response = await fetch(origin + '/api/' + path, {
        method,
        headers: { cookie, origin, 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      const result = await response.json();
      if (expected) assert.equal(response.status, expected, path + ' ' + (result.error || ''));
      if (response.headers.has('set-cookie'))
        cookie = response.headers.get('set-cookie').split(';')[0];
      return expected ? result : response.status;
    };
  };
  const owner = client(),
    student = client(),
    other = client(),
    password = randomUUID();
  await owner('register', { username: 'placement_admin', password }, 201);
  await other('register', { username: 'other_admin', password }, 201);
  const college = await owner('campuses', { demo: true }, 201);
  const path = 'campuses/' + college.id;
  const identity = { college: college.code, enrollmentId: '20', name: '  aryan  Singh ' };
  const company = college.drives.find((d) => d.name === 'Company A');
  const companyPath = 'drives/' + company.id;
  const row = exampleRoster[19];
  await t.test(
    'college analytics use the owner’s college, count each application once and exclude standalone drives',
    async () => {
      await client()(path + '/analytics', undefined, 401);
      await other(path + '/analytics', undefined, 403);
      const report = await owner(path + '/analytics');
      assert.deepEqual([report.roster, report.eligible, report.drives.length], [100, 90, 2]);
      const a = report.drives.find((d) => d.id === company.id);
      assert.deepEqual(
        [a.applications, a.shortlisted, a.scheduled, a.completed, a.cancelled, a.active],
        [50, 45, 45, 0, 0, 45],
      );
      assert.equal(a.interviewers.length, 5);
      assert.deepEqual(a.hours[0], { hour: 9, scheduled: 10 });
      const b = report.drives.find((d) => d.fixed);
      assert.deepEqual([b.applications, b.shortlisted, b.scheduled], [3, 2, 2]);
      assert(!JSON.stringify(report).includes('Aryan'));
      assert(!JSON.stringify(report).includes('@example.invalid'));
    },
  );
  await t.test(
    '100 students, 90 eligible, 50 applications, 45 shortlisted and scheduled before signup',
    async () => {
      assert.equal(college.students.length, 100);
      assert.equal(college.students.filter((s) => s.eligible).length, 90);
      assert.equal(company.applications.length, 50);
      assert.equal(company.applications.filter((s) => s.slot).length, 45);
      assert.equal((await owner(companyPath)).students.length, 45);
      assert.deepEqual(await student('colleges'), [{ name: college.name, code: college.code }]);
      await other(path, undefined, 403);
      await other(path + '/roster', { version: 1, rows: [row] }, 403, 'PUT');
      assert.equal((await other('campuses')).length, 0);
    },
  );
  await t.test(
    'name mismatch and unknown IDs fail both verification and direct submission',
    async () => {
      const first = await student('students/verify', { ...identity, name: 'Someone else' }, 400);
      const second = await student('students/verify', { ...identity, enrollmentId: '9999' }, 400);
      assert.deepEqual(first, second);
      await student('students/register', { ...identity, name: 'Wrong Name', password }, 400);
      assert.deepEqual(await student('students/verify', identity), { verified: true });
      await student('students/register', { ...identity, password }, 201);
      await other('students/register', { ...identity, password }, 409);
    },
  );
  const get = async () => (await student('session')).student;
  await t.test(
    'a student sees only personal assignments across companies and can sign back in by name',
    async () => {
      const me = await get();
      assert.equal(me.placements.length, 2);
      assert.equal(me.placements.find((p) => p.company === 'Company B').slot.mentor, 'Anika Shah');
      assert(me.placements.every((p) => p.status === 'SCHEDULED'));
      assert(!JSON.stringify(me).includes('example.invalid'));
      await student('campuses', undefined, 403);
      await student(path + '/analytics', undefined, 403);
      await student(companyPath, undefined, 403);
      await student(companyPath + '/capacity', undefined, 403);
      await student('logout', {});
      await student('students/login', {
        college: college.code,
        identifier: identity.name,
        password,
      });
      assert.deepEqual(await get(), me);
    },
  );
  await t.test(
    'company sheet preview respects identities, dates, scope and fixed assignments',
    async () => {
      const route = path + '/placements/preview';
      const replacement = {
        collegeVersion: college.version,
        driveId: company.id,
        version: company.version,
        company: company.company,
        applications: exampleApplications.slice().reverse(),
        slots: exampleSlots.map((s, i) => ({ ...s, slot_id: 'rekey-' + i })),
      };
      const before = await owner(path);
      const me = await get();
      const reordered = await owner(route, replacement);
      assert.equal(reordered.unchanged, 45);
      assert.deepEqual(reordered.changes, []);
      const dated = await owner(route, { ...replacement, date: '2027-02-01' });
      assert.equal(dated.changes.length, 45);
      assert.equal(dated.unchanged, 0);
      await other(route, replacement, 403);
      await student(route, replacement, 403);
      await owner(route, { ...replacement, version: 0 }, 409);
      await owner(route, { ...replacement, collegeVersion: 0 }, 409);
      const fixed = college.drives.find((d) => d.company === 'Company B');
      const locked = await owner('drives/' + fixed.id);
      await owner('drives/' + fixed.id + '/capacity', undefined, 400);
      await owner('drives/' + fixed.id + '/preview', locked, 400);
      const corrected = await owner(route, {
        company: fixed.company,
        driveId: fixed.id,
        version: fixed.version,
        collegeVersion: college.version,
        fixed: true,
        applications: exampleAllocations.map((r, i) => (i ? r : { ...r, start_time: '16:00' })),
      });
      assert.equal(corrected.changes.length, 1);
      assert.equal(corrected.changes[0].to.time, '16:00');
      assert.deepEqual(await owner(path), before);
      assert.deepEqual(await get(), me);
    },
  );
  await t.test(
    'different colleges isolate ID 20, duplicate names require IDs, leading zeroes are preserved',
    async () => {
      const another = await other(
        'campuses',
        { code: 'TEST2', name: 'Test 2', rows: [row, { ...row, enrollment_id: '020' }] },
        201,
      );
      const peer = client();
      await peer(
        'students/login',
        { college: another.code, identifier: '20', by: 'id', password },
        401,
      );
      await peer(
        'students/register',
        { ...identity, college: another.code, enrollmentId: '020', password },
        201,
      );
      assert.equal((await peer('session')).student.placements.length, 0);
      await peer(
        'students/login',
        { college: another.code, identifier: identity.name, password },
        400,
      );
      await peer('students/login', {
        college: another.code,
        identifier: '020',
        by: 'id',
        password,
      });
      assert.equal((await peer('session')).student.id, '020');
    },
  );
  await t.test(
    'reject invalid or ineligible imports, stale edits and attempts to bypass shortlisting',
    async () => {
      const request = { company: 'C', fixed: true, collegeVersion: 1 };
      for (const id of ['91', '101']) {
        await owner(
          path + '/placements',
          { ...request, applications: [{ ...exampleAllocations[0], enrollment_id: id }] },
          400,
        );
      }
      await owner(
        path + '/roster',
        { version: 1, rows: [{ ...row, name: 'Replacement' }] },
        400,
        'PUT',
      );
      await owner(path + '/roster', { version: 1, rows: [row, row] }, 400, 'PUT');
      await owner(path + '/roster', { version: 1, rows: [{ ...row, eligible: 'No' }] }, 400, 'PUT');
      const drive = await owner(companyPath);
      await owner(companyPath, { ...drive, students: drive.students.slice(1) }, 400, 'PUT');
      await owner(
        companyPath + '/student-login',
        { studentId: '20', action: 'create', version: drive.version },
        403,
      );
      const restored = await owner(path);
      assert.equal(restored.version, 1);
      assert.equal(restored.drives.length, 2);
      assert.equal(restored.students.find((s) => s.id === '20').registered, true);
    },
  );
  await t.test(
    'new drives, corrected allocations and waitlists update the same login',
    async () => {
      const input = {
        company: 'Company C',
        fixed: true,
        collegeVersion: 1,
        date: '2027-01-14',
        applications: exampleAllocations,
      };
      const { driveId } = await owner(path + '/placements', input);
      await owner(path + '/placements', input, 409);
      const latest = async () => (await get()).placements.find((p) => p.id === driveId);
      assert.equal((await latest()).slot.mentor, 'Anika Shah');
      assert.equal((await latest()).date, '2027-01-14');
      const fixed = await owner('drives/' + driveId);
      await owner('drives/' + driveId, fixed, 400, 'PUT');
      await owner(path + '/placements', {
        ...input,
        collegeVersion: 2,
        driveId,
        version: 1,
        applications: [{ enrollment_id: '20', status: 'Not shortlisted' }],
      });
      assert.equal((await latest()).status, 'REJECTED');
      assert.equal((await latest()).slot, null);
      const drive = await owner(companyPath);
      await owner(companyPath, { ...drive, slots: [] }, 200, 'PUT');
      assert.equal((await get()).placements.find((p) => p.id === company.id).status, 'WAITLISTED');
      // Updating a timetable now invalidates previews across the college.
      await owner(path + '/roster', { version: 3, rows: [row] }, 409, 'PUT');
      const fresh = await owner(path);
      assert.equal(fresh.version, 4);
      await owner(
        path + '/roster',
        { version: fresh.version, rows: [{ ...row, email: 'dummy@example.invalid' }] },
        200,
        'PUT',
      );
      assert.equal((await get()).placements.length, 3);
    },
  );
  await t.test(
    'deleting a company drive keeps college logins, enrollments and other drives',
    async () => {
      const before = await owner(path);
      const target = before.drives.find((d) => d.company === 'Company B');
      const route = 'drives/' + target.id;
      const request = { version: target.version };
      const me = await get();
      const remaining = me.placements.filter((p) => p.id !== target.id);
      assert.equal(remaining.length, me.placements.length - 1);
      await other(route, request, 403, 'DELETE');
      await student(route, request, 403, 'DELETE');
      await owner(route, { version: target.version + 1 }, 409, 'DELETE');
      assert.deepEqual(await owner(path), before);
      await owner(route, request, 200, 'DELETE');
      const after = await owner(path);
      assert.equal(after.version, before.version + 1);
      assert.deepEqual(after.students, before.students);
      assert.deepEqual(
        after.drives,
        before.drives.filter((d) => d.id !== target.id),
      );
      assert.deepEqual(await get(), { ...me, placements: remaining });
      for (const table of ['application', 'student', 'mentor', 'slot', 'assignment']) {
        assert.equal(await db.prisma[table].count({ where: { driveId: target.id } }), 0);
      }
      await student('logout', {});
      await student('students/login', {
        college: college.code,
        by: 'id',
        identifier: '20',
        password,
      });
      assert.deepEqual(await get(), { ...me, placements: remaining });
    },
  );
  await t.test('exactly one simultaneous registration can claim a roster entry', async () => {
    const claim = {
      college: college.code,
      name: exampleRoster[90].name,
      enrollmentId: '91',
      password,
    };
    const results = await Promise.all(
      [client(), client()].map((c) => c('students/register', claim, 0)),
    );
    assert.deepEqual(results.sort(), [201, 409]);
    const applicant = client();
    await applicant('students/login', {
      college: college.code,
      identifier: '91',
      by: 'id',
      password,
    });
    assert((await applicant('session')).student.placements.every((p) => p.status === 'INELIGIBLE'));
  });
  await t.test(
    'Provision three independent college rosters without overwriting existing records',
    async () => {
      assert.deepEqual(
        await setupColleges(db.prisma, 'placement_admin'),
        campuses.map((c) => c.code),
      );
      assert.deepEqual(await setupColleges(db.prisma, 'placement_admin'), []);
      await assert.rejects(setupColleges(db.prisma, 'other_admin'), /assigned elsewhere/);
      const list = await owner('campuses');
      const directory = await student('colleges');
      const seen = new Set();
      for (const c of campuses) {
        assert.deepEqual(
          directory.find((x) => x.code === c.code),
          c,
        );
        const id = list.find((x) => x.code === c.code).id;
        const branch = await owner('campuses/' + id);
        assert.equal(branch.students.length, 5);
        assert.equal(branch.drives.length, 1);
        for (const s of branch.students) {
          assert(!seen.has(s.email));
          seen.add(s.email);
        }
        await other('campuses/' + id, undefined, 403);
        await other('campuses/' + id + '/examples/students', undefined, 403);
      }
      const [noida, solan] = campuses.map((c) => list.find((x) => x.code === c.code));
      const endpoint = 'campuses/' + noida.id;
      const original = await owner(endpoint);
      const valid = {
        college_code: noida.code,
        enrollment_id: '600',
        name: 'New Student',
        eligible: 'Yes',
      };
      for (const code of [undefined, solan.code]) {
        const wrong = { ...valid, enrollment_id: '601', college_code: code };
        await owner(endpoint + '/roster', { version: 1, rows: [valid, wrong] }, 400, 'PUT');
      }
      const app = {
        college_code: noida.code,
        enrollment_id: '20',
        topic: 'DSA',
        available_times: '09:00',
      };
      const payload = { collegeVersion: 1, company: 'Test', applications: [app], slots: [] };
      await owner(
        endpoint + '/placements',
        { ...payload, applications: [{ ...app, college_code: solan.code }] },
        400,
      );
      await owner(
        endpoint + '/placements',
        {
          ...payload,
          slots: [
            {
              college_code: solan.code,
              mentor_id: 'Other',
              slot_id: '1',
              topic: 'DSA',
              start_time: '09:00',
            },
          ],
        },
        400,
      );
      assert.deepEqual(await owner(endpoint), original);
      await owner(endpoint + '/roster', { version: 1, rows: [valid] }, 200, 'PUT');
      assert.equal((await owner('campuses/' + solan.id)).students.length, 5);
    },
  );

  const day = '2027-03-12',
    next = '2027-03-13';
  const calendarCollege = await owner(
    'campuses',
    { code: 'CAL20', name: 'Calendar college', rows: [row] },
    201,
  );
  const campus = 'campuses/' + calendarCollege.id;
  const placements = campus + '/placements';
  const version = async () => (await owner(campus)).version;
  const allocation = (company, time) => ({
    company,
    date: day,
    fixed: true,
    applications: [{ enrollment_id: '20', topic: 'DSA', start_time: time, mentor_id: 'Panel' }],
  });
  const slot = (start_time, interview_date = day, slot_id = start_time) => ({
    slot_id,
    mentor_id: 'Panel',
    topic: 'DSA',
    start_time,
    interview_date,
  });
  const auto = (company, available_times, slots) => ({
    company,
    date: day,
    applications: [{ enrollment_id: '20', topic: 'DSA', available_times }],
    slots,
  });
  await t.test(
    'fixed conflicts are explained before saving and rejected transactionally',
    async () => {
      await owner(placements, { ...allocation('Google', '10:00'), collegeVersion: 1 });
      const before = await owner(campus);
      const collision = { ...allocation('Microsoft', '10:00'), collegeVersion: before.version };
      const preview = await owner(placements + '/preview', collision);
      assert.equal(preview.blocked, true);
      assert.equal(preview.conflicts[0].company, 'Google');
      assert.equal(preview.conflicts[0].reason, 'Overlap');
      assert.equal(preview.conflicts[0].suggested, day + ' 10:30');
      await owner(placements, collision, 409);
      assert.deepEqual(await owner(campus), before);
      await owner(placements, { ...collision, date: '2027-02-30' }, 400);
      await owner(placements, { ...collision, date: '' }, 400);
      await owner(
        placements,
        {
          ...collision,
          applications: [{ ...collision.applications[0], interview_date: '2027-02-30' }],
        },
        400,
      );
      const unrelated = await other(
        'campuses',
        { code: 'OTHER20', name: 'Other', rows: [row] },
        201,
      );
      const own = await other('campuses/' + unrelated.id + '/placements', {
        ...collision,
        collegeVersion: 1,
      });
      assert.equal(own.college.drives[0].applications[0].slot.time, '10:00');
    },
  );

  await t.test('breaks restrict both algorithms and an unsafe increase rolls back', async () => {
    const rule = { version: await version(), breakMinutes: 30 };
    await other(campus + '/break', rule, 403, 'PUT');
    await owner(campus + '/break', { ...rule, breakMinutes: -1 }, 400, 'PUT');
    await owner(campus + '/break', rule, 200, 'PUT');
    const input = {
      ...auto('Microsoft', '10:30|11:00', [slot('10:30'), slot('11:00')]),
      collegeVersion: await version(),
    };
    const preview = await owner(placements + '/preview', input);
    assert.equal(preview.conflicts[0].reason, 'Break');
    assert.equal(preview.conflicts[0].alternative, day + ' 11:00');
    const result = await owner(placements, input);
    const saved = await owner('drives/' + result.driveId);
    for (const strategy of ['greedy', 'optimized'])
      assert.equal(saved.result[strategy].matches[0].slot, '11:00');
    assert.equal(saved.result.edges, 1);
    assert.equal(saved.students[0].times.length, 2);
    const noChange = await owner('drives/' + result.driveId + '/preview', saved);
    assert.equal(noChange.unchanged, 1);
    const current = await version();
    await owner(campus + '/break', { version: current, breakMinutes: 31 }, 400, 'PUT');
    assert.equal(await version(), current);
    assert.equal((await owner(campus)).breakMinutes, 30);
    const waiting = await owner(placements, {
      ...auto('Other panel', '10:00', [slot('10:00')]),
      collegeVersion: current,
    });
    const waitDrive = await owner('drives/' + waiting.driveId);
    assert.equal(waitDrive.result.optimized.waiting[0].reason, 'Interview conflict');
    const capacity = await owner('drives/' + waiting.driveId + '/capacity');
    assert.equal(capacity.unavailable, 1);
    assert.deepEqual(capacity.suggestions, []);
    await owner('drives/' + waiting.driveId, { version: waitDrive.version }, 200, 'DELETE');
  });

  await t.test(
    'one drive can use the same panel and time on two days, including student sign-in',
    async () => {
      const input = {
        ...auto('Amazon', '10:00', [slot('10:00', day, 'old'), slot('10:00', next, 'new')]),
        collegeVersion: await version(),
      };
      const preview = await owner(placements + '/preview', input);
      assert.equal(preview.conflicts[0].alternative, next + ' 10:00');
      const result = await owner(placements, input);
      const drive = await owner('drives/' + result.driveId);
      assert.equal(drive.result.optimized.matches[0].slot, 'new');
      assert.equal(drive.slots[1].date, next);
      const me = client();
      await me('students/register', { ...identity, college: calendarCollege.code, password }, 201);
      const jobs = (await me('session')).student.placements;
      assert.equal(jobs.find((p) => p.company === 'Amazon').date, next);
      assert.equal(jobs.find((p) => p.company === 'Google').date, day);
      const limited = { ...drive, students: [{ ...drive.students[0], times: [day + ' 10:00'] }] };
      const changed = await owner('drives/' + drive.id + '/preview', limited);
      assert.equal(changed.after, 0);
      assert.equal(changed.conflicts[0].reason, 'Overlap');
      assert.equal((await owner(campus)).conflicts.length, 0);
    },
  );

  await t.test(
    'competing company imports and competing timetable saves cannot double-book',
    async () => {
      const v = await version();
      const results = await Promise.all(
        ['A', 'B'].map((company) =>
          owner(placements, { ...allocation(company, '15:00'), collegeVersion: v }, 0),
        ),
      );
      assert.deepEqual(results.sort(), [200, 409]);
      const ids = [];
      for (const name of ['Race A', 'Race B']) {
        const result = await owner(placements, {
          ...auto(name, '17:00', []),
          collegeVersion: await version(),
        });
        ids.push(result.driveId);
      }
      const edits = await Promise.all(
        ids.map(async (id) => {
          const path = 'drives/' + id;
          const drive = await owner(path);
          const payload = {
            ...drive,
            slots: [
              { id: 'same', topic: 'DSA', date: day, time: '17:00', mentor: 'Panel', active: true },
            ],
          };
          const preview = await owner(path + '/preview', payload);
          assert.equal(preview.after, 1);
          return { path, payload: { ...payload, calendarVersion: preview.calendarVersion } };
        }),
      );
      const writes = await Promise.all(edits.map((e) => owner(e.path, e.payload, 0, 'PUT')));
      assert.deepEqual([...writes].sort(), [200, 409]);
      const winner = edits[writes.indexOf(200)],
        loser = edits[writes.indexOf(409)];
      await owner(loser.path, loser.payload, 409, 'PUT');
      const fresh = { ...loser.payload, calendarVersion: undefined };
      assert.equal((await owner(loser.path + '/preview', fresh)).after, 0);
      const wait = await owner(loser.path, fresh, 200, 'PUT');
      assert.equal(wait.result.optimized.matches.length, 0);
      assert.equal((await owner(campus)).conflicts.length, 0);
      const booked = await owner(winner.path);
      const beforeDelete = await owner(loser.path + '/capacity');
      assert.equal(beforeDelete.unavailable, 1);
      await owner(winner.path, { version: booked.version }, 200, 'DELETE');
      await owner(
        loser.path + '/preview',
        { ...wait, calendarVersion: beforeDelete.calendarVersion },
        409,
      );
      const afterDelete = await owner(loser.path + '/capacity');
      assert.equal(afterDelete.baseline, 1);
      assert.deepEqual(afterDelete.suggestions, []);
      assert.equal((await owner(loser.path + '/preview', wait)).after, 1);
    },
  );
  await t.test(
    'the planner chooses a safe day and rejects a stale simulation after another booking',
    async () => {
      const request = {
        ...auto('Planning', '10:00', [
          slot('10:00', day, 'first'),
          { ...slot('10:00', next, 'second'), active: 'no' },
        ]),
        collegeVersion: await version(),
      };
      // Both days are already busy at 10. A third day has no available interviewer.
      const freeDay = '2027-03-14';
      request.slots.push({ ...slot('10:00', freeDay, 'third'), active: 'no' });
      const { driveId } = await owner(placements, request);
      const path = 'drives/' + driveId;
      const before = await owner(path);
      const capacity = await owner(path + '/capacity');
      assert.deepEqual(capacity.suggestions, [{ topic: 'DSA', time: '10:00', date: freeDay }]);
      const extra = {
        ...capacity.suggestions[0],
        mentor: 'Extra panel',
        id: 'extra',
        active: true,
      };
      const edit = {
        ...before,
        slots: [...before.slots, extra],
        calendarVersion: capacity.calendarVersion,
      };
      const preview = await owner(path + '/preview', edit);
      assert.equal(preview.after, 1);
      assert.equal(preview.changes[0].to.date, freeDay);
      await owner(placements, {
        ...allocation('New booking', '10:00'),
        date: freeDay,
        collegeVersion: await version(),
      });
      await owner(path, edit, 409, 'PUT');
      assert.deepEqual((await owner(path + '/capacity')).suggestions, []);
      assert.equal((await owner(path)).version, before.version);
    },
  );
});
