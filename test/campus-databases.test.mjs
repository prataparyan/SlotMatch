import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { database } from '../backend/database.mjs';
import { setupColleges } from '../backend/collegeSetup.mjs';
import { campusDatabases, dbNames } from '../backend/campusDatabases.mjs';
import { splitColleges } from '../backend/splitColleges.mjs';
import { api } from '../backend/api.mjs';
import { campusOwner } from '../src/campusOwner.js';

test(
  'Separate college databases retain logins and cannot access one another',
  { timeout: 120000 },
  async (t) => {
    const home = await mkdtemp(join(tmpdir(), 'slotmatch-split-'));
    const folder = join(home, 'db'),
      out = join(home, 'private');
    let service, server;
    const stop = async () => {
      if (server) await new Promise((r) => server.close(r));
      server = null;
      if (service) await service.close();
      service = null;
    };
    t.after(async () => {
      await stop();
      await rm(home, { recursive: true, force: true });
    });
    const start = async (db) => {
      service = db;
      server = api(db.prisma).listen(0, '127.0.0.1');
      await once(server, 'listening');
    };
    const fetchApi = async (
      path,
      body,
      cookie = '',
      status = 200,
      method = body ? 'POST' : 'GET',
    ) => {
      const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/' + path, {
        method,
        headers: { cookie, 'Content-Type': 'application/json' },
        body: body && JSON.stringify(body),
      });
      const result = await response.json();
      assert.equal(response.status, status, path + ' ' + (result.error || ''));
      return { data: result, cookie: response.headers.get('set-cookie')?.split(';')[0] };
    };
    const oldPassword = randomUUID(),
      studentPassword = randomUUID();
    await start(await database({ folder }));
    const owner = { username: 'first_admin', password: oldPassword };
    const old = await fetchApi('register', owner, '', 201);
    await setupColleges(service.prisma, owner.username);
    const student = {
      college: 'JUIT-SOLAN',
      name: 'Aditi Verma',
      enrollmentId: '120',
      password: studentPassword,
    };
    const registered = await fetchApi('students/register', student, '', 201);
    const oldStudent = (await fetchApi('session', undefined, registered.cookie)).data.student;
    await stop();
    const totals = await splitColleges(folder, owner.username, out);
    assert.equal(totals.enrollment, 15);
    assert.equal(totals.drive, 4);
    await assert.rejects(splitColleges(folder, owner.username, out), /already exist/);
    const root = join(folder, 'campuses');
    await start(await campusDatabases(root));
    assert.equal((await fetchApi('session', undefined, old.cookie)).data.username, null);
    assert.equal((await fetchApi('colleges')).data.length, 3);
    const loggedIn = [];
    for (const [code, name] of dbNames) {
      const db = service.prisma.get(code);
      const [role] = await db.$queryRaw`SELECT current_database() AS db, current_user AS role`;
      assert.deepEqual(role, { db: name, role: name });
      for (const other of dbNames.values())
        if (other !== name) {
          const [row] =
            await db.$queryRaw`SELECT has_database_privilege(current_user,${other},'CONNECT') AS allowed`;
          assert.equal(row.allowed, false);
        }
      assert.equal(await db.college.count(), 1);
      assert.equal(await db.enrollment.count(), 5);
      const username = campusOwner(code);
      let password = oldPassword;
      if (code !== 'JIIT-NOIDA') {
        const file = join(out, username + '.txt');
        assert.equal((await stat(file)).mode & 0o077, 0);
        password = (await readFile(file, 'utf8')).match(/^Password  (.+)$/m)[1];
        assert.notEqual(password, oldPassword);
      }
      const { cookie } = await fetchApi('login', { username, password, college: code });
      const account = (await fetchApi('session', undefined, cookie)).data;
      assert.equal(account.username, username);
      const colleges = (await fetchApi('campuses', undefined, cookie)).data;
      assert.deepEqual(
        colleges.map((c) => c.code),
        [code],
      );
      const drives = account.drives.filter((d) => d.company);
      assert.deepEqual(
        drives.map((d) => [d.company.college.code, d.role]),
        [[code, 'OWNER']],
      );
      assert.equal(account.drives.length, code === 'JIIT-NOIDA' ? 2 : 1);
      loggedIn.push({ cookie, code, id: colleges[0].id, drive: drives[0].id });
    }
    for (const a of loggedIn)
      for (const b of loggedIn)
        if (a !== b) {
          await fetchApi('campuses/' + b.id, undefined, a.cookie, 403);
          await fetchApi('drives/' + b.drive, undefined, a.cookie, 404);
          await fetchApi('drives/' + b.drive, { version: 1 }, a.cookie, 403, 'DELETE');
          const spoof = a.cookie.replace(a.code, b.code);
          assert.equal((await fetchApi('session', undefined, spoof)).data.username, null);
          await fetchApi('campuses', undefined, spoof, 401);
        }
    await fetchApi(
      'login',
      { username: 'noida_owner', password: oldPassword, college: 'JUIT-GUNA' },
      '',
      400,
    );
    await fetchApi(
      'register',
      { username: 'guna_owner', password: oldPassword, college: 'JIIT-NOIDA' },
      '',
      400,
    );
    await fetchApi('campuses', { demo: true }, loggedIn[0].cookie, 403);
    await fetchApi('students/verify', { ...student, college: 'JUIT-GUNA' }, '', 400);
    await stop();
    await start(await campusDatabases(root));
    const session = await fetchApi('students/login', {
      college: student.college,
      identifier: student.name,
      password: studentPassword,
    });
    assert.deepEqual(
      (await fetchApi('session', undefined, session.cookie)).data.student,
      oldStudent,
    );
    await fetchApi('campuses', undefined, session.cookie, 403);
    await t.test(
      'Password changes require a valid session, a correct password and a new value',
      async () => {
        const change = { currentPassword: oldPassword, newPassword: randomUUID() };
        const owner = loggedIn.find((x) => x.code === 'JIIT-NOIDA');
        await fetchApi('change-password', change, '', 401);
        await fetchApi(
          'change-password',
          { ...change, currentPassword: randomUUID() },
          owner.cookie,
          400,
        );
        for (const value of [oldPassword, 'too short', ' '.repeat(12), 'a'.repeat(129), null])
          await fetchApi('change-password', { ...change, newPassword: value }, owner.cookie, 400);
        assert.equal(
          (await fetchApi('session', undefined, owner.cookie)).data.username,
          'noida_owner',
        );
      },
    );
    await t.test(
      'An owner keeps this browser and revokes other sessions only for their account',
      async () => {
        const owner = loggedIn.find((x) => x.code === 'JIIT-NOIDA');
        const first = owner.cookie;
        const credentials = { username: 'noida_owner', password: oldPassword };
        const other = await fetchApi('login', credentials);
        const newPassword = randomUUID();
        const result = await fetchApi(
          'change-password',
          {
            currentPassword: oldPassword,
            newPassword,
            username: 'solan_owner',
            college: 'JUIT-SOLAN',
          },
          first,
        );
        assert.deepEqual(result.data, { ok: true });
        assert.notEqual(result.cookie, first);
        for (const previous of [first, other.cookie])
          assert.equal((await fetchApi('session', undefined, previous)).data.username, null);
        owner.cookie = result.cookie;
        const current = (await fetchApi('session', undefined, owner.cookie)).data;
        assert.equal(current.username, 'noida_owner');
        assert.equal(current.campusCode, 'JIIT-NOIDA');
        await fetchApi('login', credentials, '', 401);
        await fetchApi('login', { ...credentials, password: newPassword });
      },
    );
    await t.test(
      'A college student can change their own password and keep their placements',
      async () => {
        const newPassword = randomUUID();
        const changed = await fetchApi(
          'change-password',
          {
            currentPassword: studentPassword,
            newPassword,
            username: 'solan_owner',
          },
          session.cookie,
        );
        assert.deepEqual(
          (await fetchApi('session', undefined, changed.cookie)).data.student,
          oldStudent,
        );
        await fetchApi('campuses', undefined, changed.cookie, 403);
        const login = { college: student.college, identifier: student.name };
        await fetchApi('students/login', { ...login, password: studentPassword }, '', 401);
        const signedIn = await fetchApi('students/login', { ...login, password: newPassword });
        assert.deepEqual(
          (await fetchApi('session', undefined, signedIn.cookie)).data.student,
          oldStudent,
        );
      },
    );
    await t.test(
      'deleting the only Guna drive leaves the other campus databases intact',
      async () => {
        const guna = loggedIn.find((x) => x.code === 'JUIT-GUNA');
        const version = (await fetchApi('drives/' + guna.drive, undefined, guna.cookie)).data
          .version;
        await fetchApi('drives/' + guna.drive, { version }, guna.cookie, 200, 'DELETE');
        for (const campus of loggedIn) {
          const result = (await fetchApi('campuses/' + campus.id, undefined, campus.cookie)).data;
          assert.equal(result.students.length, 5);
          assert.deepEqual(
            result.drives.map((d) => d.id),
            campus === guna ? [] : [campus.drive],
          );
        }
      },
    );
    for (const { code, cookie } of loggedIn) {
      assert.equal((await fetchApi('session', undefined, cookie)).data.campusCode, code);
      await fetchApi('logout', {}, cookie);
      assert.equal((await fetchApi('session', undefined, cookie)).data.username, null);
    }
  },
);
