import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { api } from '../backend/api.ts';
import { database } from '../backend/database.ts';
import { demo } from '../src/data.ts';
import { auditDrive } from '../backend/audit.ts';

test('PostgreSQL drive lifecycle', { timeout: 90000 }, async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'slotmatch-integration-'));
  let db, server, base;
  async function boot() {
    db = await database({ folder });
    server = api(db.prisma).listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = 'http://127.0.0.1:' + server.address().port + '/api/';
  }
  async function shutdown() {
    await new Promise((resolve) => server.close(resolve));
    await db.close();
  }
  await boot();
  t.after(async () => {
    await shutdown();
    await rm(folder, { recursive: true, force: true });
  });
  const password = randomUUID();
  const client = () => {
    let cookie = '';
    return async (method, path, data, status = 200, origin = base.split('/api')[0]) => {
      const r = await fetch(base + path, {
        method,
        headers: { cookie, origin, 'content-type': 'application/json' },
        body: JSON.stringify(data),
      });
      const json = await r.json();
      assert.equal(r.status, status, path + ' ' + (json.error || ''));
      if (r.headers.has('set-cookie') && path !== 'logout') {
        const value = r.headers.get('set-cookie');
        assert.match(value, /HttpOnly/);
        assert.match(value, /SameSite=Strict/i);
        cookie = value.split(';')[0];
      }
      return json;
    };
  };
  const owner = client(),
    peer = client(),
    visitor = client();
  let url, drive;
  await t.test('session access, credentials and origin checks', async () => {
    await visitor('POST', 'drives', demo, 401);
    await visitor(
      'POST',
      'register',
      { username: 'owner', password },
      403,
      'https://other.example',
    );
    await owner('POST', 'register', { username: 'Owner', password }, 201);
    await peer('POST', 'register', { username: 'peer', password }, 201);
    await visitor('POST', 'register', { username: 'owner', password }, 409);
    await visitor('POST', 'login', { username: 'owner', password: randomUUID() }, 401);
    const account = await db.prisma.user.findUnique({ where: { username: 'owner' } });
    assert(!account.passwordHash.includes(password));
    assert.equal((await owner('GET', 'session')).drives.length, 1);
  });
  await t.test('stores both server-generated plans, students, mentors and slots', async () => {
    drive = await owner(
      'POST',
      'drives',
      { ...demo, result: { greedy: { matches: [] } }, name: 'December drive' },
      201,
    );
    url = 'drives/' + drive.id;
    assert.equal(drive.result.optimized.matches.length, 19);
    assert.equal(drive.result.greedy.matches.length, 15);
    const where = { driveId: drive.id };
    assert.equal(await db.prisma.assignment.count({ where }), 34);
    assert.equal(await db.prisma.mentor.count({ where }), 4);
    assert.equal(await db.prisma.student.count({ where }), 21);
    assert.equal(await db.prisma.slot.count({ where }), 20);
    assert.deepEqual(drive.students, demo.students);
    assert.deepEqual(drive.slots, demo.slots);
  });
  await t.test(
    'audit events roll back with their write and the owner controls the cursor',
    async () => {
      const { events } = await owner('GET', 'audit');
      assert.equal(events[0].driveId, drive.id);
      assert.equal(events[0].action, 'Drive created');
      await visitor('GET', 'audit', undefined, 401);
      await peer('GET', 'audit?cursor=' + events[0].id, undefined, 400);
      await owner('GET', 'audit?cursor=broken', undefined, 400);
      const { ownerId } = await db.prisma.drive.findUniqueOrThrow({ where: { id: drive.id } });
      await assert.rejects(
        db.prisma.$transaction(async (tx) => {
          await tx.drive.update({ where: { id: drive.id }, data: { name: 'Rollback' } });
          await auditDrive(tx, drive.id, ownerId, 'Schedule saved');
          throw Error('abort test');
        }),
        /abort test/,
      );
      assert.deepEqual((await owner('GET', 'audit')).events, events);
      assert.equal((await owner('GET', url)).name, drive.name);
      await peer('GET', url + '/interviews', undefined, 404);
    },
  );
  await t.test(
    'Algorithm Lab requires an organizer session and leaves the drive untouched',
    async () => {
      const graph = { slots: 2, options: [[1, 2], [1]] };
      await visitor('POST', 'lab', graph, 401);
      await owner('POST', 'lab', { ...graph, slots: 7 }, 400);
      const result = await owner('POST', 'lab', graph);
      assert.equal(result.greedy.steps.filter(([kind]) => kind === 'take').length, 1);
      assert.equal(result.optimized.steps.filter(([kind]) => kind === 'flip').length, 2);
      assert.deepEqual(await owner('GET', url), drive);
    },
  );
  await t.test('persists the exact snapshot and session across PostgreSQL restarts', async () => {
    await shutdown();
    await boot();
    assert.deepEqual(await owner('GET', url), drive);
    await peer('GET', url, undefined, 404);
    await peer('PUT', url, drive, 403);
    await peer('POST', url + '/preview', drive, 403);
  });
  async function grant(role) {
    drive = await owner('PUT', url + '/members', {
      username: 'peer',
      role,
      version: drive.version,
    });
  }
  await t.test('owner-controlled sharing and read-only access', async () => {
    await grant('VIEWER');
    await peer('GET', url + '/capacity', undefined, 404);
    await peer('POST', url + '/preview', drive, 403);
    assert.equal((await peer('GET', url)).role, 'VIEWER');
    await peer('DELETE', url, { version: drive.version }, 403);
    await peer('PUT', url, drive, 403);
    await peer(
      'PUT',
      url + '/members',
      { username: 'owner', role: 'VIEWER', version: drive.version },
      403,
    );
    await grant('COORDINATOR');
    await peer('GET', url + '/capacity', undefined, 404);
    await peer('DELETE', url, { version: drive.version }, 403);
  });
  await t.test(
    'owner can simulate capacity without writing, then apply once with actual mentors',
    async () => {
      const copy = await owner('POST', 'drives', demo, 201);
      const path = 'drives/' + copy.id;
      const plan = await owner('GET', path + '/capacity');
      assert.equal(plan.version, copy.version);
      assert.equal(plan.baseline, 19);
      assert.equal(plan.suggestions.length, 2);
      const extras = plan.suggestions.map((s, i) => ({
        ...s,
        mentor: ['Alex Bose', 'Priya Singh'][i],
        id: randomUUID(),
        active: true,
      }));
      const edit = { ...copy, slots: [...copy.slots, ...extras] };
      const preview = await owner('POST', path + '/preview', edit);
      assert.deepEqual([preview.after, preview.unchanged, preview.waiting], [21, 19, 0]);
      assert.deepEqual(await owner('GET', path), copy);
      const saved = await owner('PUT', path, edit);
      assert.deepEqual(saved.slots.slice(-2), extras);
      assert.equal(saved.result.optimized.matches.length, 21);
      assert.equal(saved.version, copy.version + 1);
      await owner('PUT', path, edit, 409);
      assert.deepEqual((await owner('GET', path + '/capacity')).suggestions, []);
      await owner('DELETE', path, { version: saved.version });
    },
  );
  await t.test(
    'preview is read-only, ignores supplied matches and saves the exact cancellation',
    async () => {
      const copy = await owner('POST', 'drives', demo, 201);
      const path = 'drives/' + copy.id;
      const edit = {
        ...copy,
        result: { optimized: { matches: [] } },
        slots: copy.slots.map((s) => (s.id === 'M0S1' ? { ...s, active: false } : s)),
      };
      const preview = await owner('POST', path + '/preview', edit);
      assert.deepEqual(
        [preview.before, preview.after, preview.unchanged, preview.waiting],
        [19, 18, 18, 3],
      );
      assert.deepEqual(preview.changes, [
        {
          id: 'ST-102',
          name: 'Vikram Joshi',
          from: { mentor: 'Kabir Sethi', time: '09:30', topic: 'DSA' },
          to: 'waitlisted',
        },
      ]);
      assert.deepEqual(await owner('GET', path), copy);
      const saved = await owner('PUT', path, edit);
      assert.deepEqual(
        saved.result.optimized.matches,
        copy.result.optimized.matches.filter((m) => m.student !== 'ST-102'),
      );
      assert.equal(saved.version, copy.version + 1);
      await owner('POST', path + '/preview', edit, 409);
      await owner('PUT', path, edit, 409);
      await owner('DELETE', path, { version: saved.version });
    },
  );
  await t.test('cancellation persists and outdated edits cannot overwrite it', async () => {
    const history = await owner('GET', 'audit');
    const change = {
      ...drive,
      slots: drive.slots.map((s) => ({ ...s, active: s.topic !== 'Web' })),
    };
    const preview = await peer('POST', url + '/preview', change);
    assert.equal(preview.unchanged, 14);
    assert.deepEqual(await owner('GET', 'audit'), history);
    assert.deepEqual(await owner('GET', url), drive);
    const saved = await peer('PUT', url, change);
    assert.equal(saved.result.optimized.matches.length, 14);
    await owner('PUT', url, drive, 409);
    const activity = await owner('GET', 'audit');
    assert.equal(activity.events[0].actor, 'peer');
    assert.equal(activity.events[0].action, 'Schedule saved');
    assert.equal(activity.events[0].version, saved.version);
    assert.equal(activity.events[1].id, history.events[0].id);
    assert(!(await peer('GET', 'audit')).events.some((e) => e.driveId === drive.id));
    drive = await owner('GET', url);
    assert.equal(drive.version, saved.version);
    assert.equal(drive.result.optimized.waiting.length, 7);
    await owner('PUT', url, { ...drive, students: [drive.students[0], drive.students[0]] }, 400);
    assert.deepEqual(await owner('GET', url), drive);
  });
  await t.test('one successful write when two editors save concurrently', async () => {
    const response = await Promise.allSettled([
      peer('PUT', url, { ...drive, name: 'A' }),
      owner('PUT', url, { ...drive, name: 'B' }),
    ]);
    assert.equal(response.filter((x) => x.status === 'fulfilled').length, 1);
    assert.equal(response.find((x) => x.status === 'rejected').reason.actual, 409);
    drive = await owner('GET', url);
  });
  await t.test(
    'only an owner can issue a private student login, scoped to one live assignment',
    async () => {
      const student = client();
      const route = url + '/student-login';
      const request = { version: drive.version, studentId: 'ST-101', action: 'create' };
      await peer('POST', route, request, 403);
      await owner('POST', route, { ...request, version: drive.version - 1 }, 409);
      const { username, password } = await owner('POST', route, request);
      const creds = { username, password };
      drive = await owner('GET', url);
      assert.equal(drive.students[0].login, username);
      assert(!JSON.stringify(drive).includes(password));
      assert(!JSON.stringify(await peer('GET', url)).includes(username));
      await owner('POST', route, { ...request, version: drive.version }, 400);
      await owner(
        'PUT',
        url + '/members',
        { username, role: 'VIEWER', version: drive.version },
        400,
      );
      await student('POST', 'login', creds);
      const session = await student('GET', 'session?studentId=ST-102');
      assert.match(session.student.live.liveId, /^[0-9a-f-]{36}$/);
      assert.deepEqual(session, {
        username,
        role: 'STUDENT',
        student: {
          id: 'ST-101',
          name: 'Ananya Roy',
          drive: drive.name,
          topic: 'DSA',
          slot: { time: '11:00', mentor: 'Kabir Sethi' },
          live: {
            liveId: session.student.live.liveId,
            phase: 'scheduled',
            checkedIn: false,
            delay: 0,
          },
        },
      });
      await student('GET', url, undefined, 403);
      await student('GET', 'audit', undefined, 403);
      await student('POST', 'drives', demo, 403);
      await student('POST', 'schedule', demo, 403);
      await student('POST', 'lab', { slots: 1, options: [[1]] }, 403);
      await student('POST', url + '/preview', drive, 403);
      await student('PUT', url, drive, 403);
      await student('DELETE', url, { version: drive.version }, 403);
      await student('POST', route, request, 403);
      await student(
        'PUT',
        url + '/members',
        { username: 'peer', role: 'REMOVE', version: drive.version },
        403,
      );
      const before = drive.slots;
      const students = drive.students.map((s) => ({ ...s, loginId: 'spoof', login: 'spoof' }));
      await peer('PUT', url, {
        ...drive,
        students,
        slots: before.map((s) => ({ ...s, active: false })),
      });
      drive = await owner('GET', url);
      assert.equal((await student('GET', 'session')).student.slot, null);
      drive = await owner('PUT', url, { ...drive, slots: before });
      const restored = await student('GET', 'session');
      assert.notEqual(restored.student.live.liveId, session.student.live.liveId);
      session.student.live.liveId = restored.student.live.liveId;
      assert.deepEqual(restored, session);
      const newPassword = randomUUID();
      await student('POST', 'change-password', { currentPassword: password, newPassword });
      assert.deepEqual(await student('GET', 'session'), session);
      await student('POST', 'logout', {});
      await student('POST', 'login', creds, 401);
      creds.password = newPassword;
      await student('POST', 'login', creds);
      assert.deepEqual(await student('GET', 'session'), session);
      await owner('POST', route, { ...request, action: 'revoke', version: drive.version });
      drive = await owner('GET', url);
      assert(!drive.students[0].login);
      assert.equal((await student('GET', 'session')).username, null);
      await student('POST', 'login', creds, 401);
    },
  );
  await t.test('reusing a roster ID for another person cannot transfer a login', async () => {
    const student = client();
    const creds = await owner('POST', url + '/student-login', {
      version: drive.version,
      studentId: 'ST-103',
      action: 'create',
    });
    await student('POST', 'login', creds);
    drive = await owner('GET', url);
    drive = await owner('PUT', url, {
      ...drive,
      students: drive.students.map((s) =>
        s.id === 'ST-103' ? { ...s, name: 'A different student' } : s,
      ),
    });
    assert.equal((await student('GET', 'session')).username, null);
    assert(!drive.students.some((s) => s.login));
  });
  await t.test('revocation, logout and sign-in from another client', async () => {
    await grant('REMOVE');
    await peer('GET', url, undefined, 404);
    await peer('PUT', url, drive, 403);
    await owner('POST', 'logout', {});
    await owner('GET', url, undefined, 401);
    await visitor('POST', 'login', { username: 'owner', password });
    assert.deepEqual(await visitor('GET', url), drive);
  });
  await t.test(
    'deletion requires the owner and the exact version, and revokes issued logins',
    async () => {
      const student = client();
      const granted = await visitor('PUT', url + '/members', {
        username: 'peer',
        role: 'VIEWER',
        version: drive.version,
      });
      const issued = await visitor('POST', url + '/student-login', {
        version: granted.version,
        studentId: 'ST-101',
        action: 'create',
      });
      await student('POST', 'login', { username: issued.username, password: issued.password });
      const version = issued.version;
      await owner('DELETE', url, { version }, 401);
      await visitor('DELETE', url, {}, 400);
      await visitor('DELETE', url, { version: granted.version }, 409);
      assert.equal((await student('GET', 'session')).student.id, 'ST-101');
      assert.equal((await peer('GET', url)).version, version);

      const keep = (await visitor('GET', 'session')).drives.find((d) => d.id !== drive.id);
      const before = await visitor('GET', 'drives/' + keep.id);
      assert.deepEqual(await visitor('DELETE', url, { version }), { ok: true });
      const history = await visitor('GET', 'audit');
      assert.equal(history.events[0].action, 'Drive deleted');
      assert.equal(history.events[0].driveId, drive.id);
      assert(!JSON.stringify(history).includes(issued.password));
      assert(!JSON.stringify(history).includes(issued.username));
      await visitor('GET', url, undefined, 404);
      await peer('GET', url, undefined, 404);
      assert.equal((await student('GET', 'session')).username, null);
      assert.equal(await db.prisma.user.count({ where: { username: issued.username } }), 0);
      for (const table of ['student', 'mentor', 'slot', 'membership', 'assignment']) {
        assert.equal(await db.prisma[table].count({ where: { driveId: drive.id } }), 0);
      }
      assert.deepEqual(await visitor('GET', 'drives/' + keep.id), before);
      await visitor('DELETE', 'drives/' + keep.id, { version: keep.version });
      assert.deepEqual((await visitor('GET', 'session')).drives, []);
      const empty = await visitor(
        'POST',
        'drives',
        { name: 'Fresh start', students: [], slots: [] },
        201,
      );
      assert.deepEqual(await visitor('GET', 'drives/' + empty.id + '/interviews'), {
        version: 1,
        live: [],
      });
      assert.equal((await visitor('GET', 'session')).drives.length, 1);
    },
  );
  await t.test('audit pages are stable for equal timestamps and intervening writes', async () => {
    const event = await db.prisma.auditEvent.findFirstOrThrow({ where: { driveId: drive.id } });
    await db.prisma.auditEvent.createMany({
      data: Array.from({ length: 25 }, () => ({ ...event, id: randomUUID() })),
    });
    const a = await visitor('GET', 'audit');
    assert.equal(a.events.length, 20);
    assert(a.nextCursor);
    await visitor('POST', 'drives', { name: 'Newer', students: [], slots: [] }, 201);
    const b = await visitor('GET', 'audit?cursor=' + a.nextCursor);
    assert(b.events.length > 0);
    assert(
      !b.events.some((e) => a.events.some((first) => first.id === e.id) || e.target === 'Newer'),
    );
  });
});
