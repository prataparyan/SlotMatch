import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { io } from 'socket.io-client';
import { start } from '../runtime.ts';
import { database } from '../backend/database.ts';
import { api } from '../backend/api.ts';

const event = (socket, name) => once(socket, name, { signal: AbortSignal.timeout(5000) });

test('Live interviews over authenticated WebSockets', { timeout: 90000 }, async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'slotmatch-live-'));
  const db = await database({ folder });
  const server = await start(api(db.prisma), 0, 'Live tests');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const sockets = [];
  t.after(async () => {
    for (const socket of sockets) socket.disconnect();
    await new Promise((resolve) => server.close(resolve));
    await db.close();
    await rm(folder, { recursive: true, force: true });
  });
  function client() {
    let cookie = '';
    const call = async (path, data, expected = 200, method = data ? 'POST' : 'GET') => {
      const response = await fetch(origin + '/api/' + path, {
        method,
        headers: { cookie, origin, 'content-type': 'application/json' },
        body: JSON.stringify(data),
      });
      const json = await response.json();
      if (expected) assert.equal(response.status, expected, path + ' ' + (json.error || ''));
      if (response.headers.has('set-cookie'))
        cookie = response.headers.get('set-cookie').split(';')[0];
      return expected ? json : response.status;
    };
    call.connect = async (allowed = true, from = origin) => {
      const socket = io(origin, {
        path: '/api/live',
        transports: ['websocket'],
        forceNew: true,
        reconnection: false,
        autoConnect: false,
        extraHeaders: { Cookie: cookie, Origin: from },
      });
      sockets.push(socket);
      const result = event(socket, allowed ? 'connect' : 'connect_error');
      socket.connect();
      await result;
      assert.equal(socket.connected, allowed);
      return socket;
    };
    return call;
  }
  const owner = client(),
    peer = client(),
    student = client(),
    neighbor = client();
  await owner('register', { username: 'organizer', password: randomUUID() }, 201);
  await peer('register', { username: 'teammate', password: randomUUID() }, 201);
  const path = 'drives/' + (await owner('session')).drives[0].id;
  const issue = async (call, studentId) => {
    const { version } = await owner(path);
    const login = await owner(path + '/student-login', { studentId, version, action: 'create' });
    await call('login', login);
  };
  const share = async (role) =>
    owner(
      path + '/members',
      { username: 'teammate', role, version: (await owner(path)).version },
      200,
      'PUT',
    );
  const mine = async () => (await student('session')).student.live;
  const route = (live) => 'interviews/' + live.liveId;

  await t.test('requires a same-origin socket and a valid session', async () => {
    await client().connect(false);
    await owner.connect(false, 'https://other.example');
  });
  await issue(student, 'ST-106');
  await issue(neighbor, 'ST-101');
  await share('VIEWER');
  const watch = await student.connect(),
    unrelated = await neighbor.connect(),
    staff = await owner.connect();
  const unexpected = [];
  unrelated.onAny((name) => unexpected.push(name));
  await t.test(
    'only a confirmed slot promotes and notifies the matching waitlisted student',
    async () => {
      assert.equal((await student('session')).student.slot, null);
      const drive = await owner(path);
      const slots = [
        ...drive.slots,
        { id: 'extra', topic: 'DSA', time: '10:00', mentor: 'Alex Bose', active: true },
      ];
      const data = { ...drive, slots };
      const updates = [];
      watch.onAny((name) => updates.push(name));
      const preview = await owner(path + '/preview', data);
      assert.equal(preview.after, 20);
      assert.equal((await student('session')).student.slot, null);
      assert.deepEqual(updates, []);
      const notification = event(watch, 'schedule:changed');
      await owner(path, data, 200, 'PUT');
      assert.deepEqual(await notification, []);
      assert.deepEqual(updates, ['schedule:changed']);
      assert.equal((await student('session')).student.slot.mentor, 'Alex Bose');
      assert.equal((await mine()).phase, 'scheduled');
    },
  );

  await t.test(
    'check-in is private, and staff permissions and delay bounds are enforced',
    async () => {
      const live = await mine();
      await neighbor(route(live), { action: 'check-in' }, 403);
      await student(route(live), { action: 'start' }, 403);
      await owner(route(live), { action: 'check-in' }, 403);
      await peer(route(live), { action: 'delay', minutes: 15 }, 403);
      await student(path + '/interviews', undefined, 403);
      await owner(route(live), { action: 'delay', minutes: 181 }, 400);
      await owner(route(live), { action: 'complete' }, 400);
      const notice = event(staff, 'interview:changed');
      const checked = await student(route(live), { action: 'check-in' });
      const activity = (await owner('audit')).events[0];
      assert.equal(activity.action, 'Student checked in');
      assert.equal(activity.actor, 'Student');
      assert.equal(checked.checkedIn, true);
      assert.deepEqual(await notice, []);
      await owner(route(live), { action: 'start' }, 409);
      const snapshot = await owner(path + '/interviews');
      assert.equal(snapshot.live.find((s) => s.studentId === 'ST-106').liveId, checked.liveId);
      await share('COORDINATOR');
      const changed = event(watch, 'interview:changed');
      await peer(route(checked), { action: 'delay', minutes: 10 });
      assert.deepEqual(await changed, []);
      assert.equal((await mine()).delay, 10);
      assert.equal((await student('session')).student.slot.time, '10:00');
    },
  );

  await t.test(
    'concurrent updates cannot overwrite one another and active interviews stay pinned',
    async () => {
      const live = await mine();
      const before = await owner(path);
      const preview = await owner(path + '/preview', before);
      assert.deepEqual(preview.lockedIds, []);
      const outcomes = await Promise.all(
        [owner, peer].map((c) => c(route(live), { action: 'start' }, 0)),
      );
      assert.deepEqual(outcomes.sort(), [200, 409]);
      const running = await mine();
      assert.equal(running.phase, 'running');
      assert.equal(running.delay, 0);
      await owner(path, { ...before, lockedIds: preview.lockedIds }, 409, 'PUT');
      const drive = await owner(path);
      const slots = drive.slots.map((s) => ({ ...s, id: 'copy-' + s.id }));
      const { lockedIds } = await owner(path + '/preview', { ...drive, slots });
      assert.deepEqual(lockedIds, ['ST-106']);
      const saved = await owner(path, { ...drive, slots, lockedIds }, 200, 'PUT');
      assert.deepEqual(await mine(), running);
      const remove = { ...saved, slots: slots.filter((s) => s.mentor !== 'Alex Bose') };
      await owner(path + '/preview', remove, 400);
      const finished = await owner(route(running), { action: 'complete' });
      assert.equal((await mine()).phase, 'completed');
      await owner(path, remove, 400, 'PUT');
      assert.deepEqual(unexpected, []);
      const reset = await owner(route(finished), { action: 'reset' });
      assert.equal(reset.phase, 'scheduled');
      assert.equal(reset.checkedIn, false);
      const notice = event(watch, 'schedule:changed');
      await owner(path, remove, 200, 'PUT');
      await notice;
      assert.equal((await student('session')).student.slot, null);
      await owner(route(reset), { action: 'start' }, 409);
    },
  );
  await t.test('logout and login revocation close the corresponding sockets', async () => {
    const lost = event(watch, 'disconnect');
    await student('logout', {});
    await lost;
    const disconnected = event(unrelated, 'disconnect');
    await owner(path + '/student-login', {
      version: (await owner(path)).version,
      studentId: 'ST-101',
      action: 'revoke',
    });
    await disconnected;
    assert.ok(staff.connected);
  });

  await t.test('college sign-in receives only its own company appointment changes', async () => {
    const college = await owner('campuses', { demo: true }, 201);
    const campus = client();
    await campus(
      'students/register',
      { college: college.code, enrollmentId: '20', name: 'Aryan Singh', password: randomUUID() },
      201,
    );
    const placements = async () => (await campus('session')).student.placements;
    const [one, two] = await placements();
    assert.ok(one.live && two.live);
    const connection = await campus.connect();
    const notice = event(connection, 'interview:changed');
    await owner(route(one.live), { action: 'delay', minutes: 20 });
    assert.deepEqual(await notice, []);
    const current = await placements();
    assert.equal(current[0].live.delay, 20);
    assert.deepEqual(current[1], two);
    const own = await campus(route(current[0].live), { action: 'check-in' });
    assert.equal(own.checkedIn, true);
    const drive = await owner('drives/' + one.id);
    const another = drive.live.find((s) => s.studentId !== '20');
    await campus(route(another), { action: 'check-in' }, 403);
  });
});
