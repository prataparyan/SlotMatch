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
      await student(companyPath, undefined, 403);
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
      await owner(
        path + '/roster',
        { version: 3, rows: [{ ...row, email: 'dummy@example.invalid' }] },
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
});
