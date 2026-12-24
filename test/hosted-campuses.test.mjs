import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { database, localPostgres } from '../backend/database.ts';
import { campusUrls, hostedCampuses } from '../backend/hostedCampuses.ts';
import { dbNames } from '../backend/campusDatabases.ts';
import { campusOwner } from '../src/campusOwner.ts';
import { campuses } from '../src/collegeDirectory.ts';

test('campus settings reject partial, mixed or swapped credentials before connecting', () => {
  assert.equal(campusUrls({}), null);
  const env = {};
  for (const city of ['noida', 'solan', 'guna']) {
    const name = 'slotmatch_' + city;
    env[city.toUpperCase() + '_DATABASE_URL'] =
      'postgresql://' + name + ':fake@db.example.invalid/' + name;
  }
  assert.throws(
    () => campusUrls({ NOIDA_DATABASE_URL: env.NOIDA_DATABASE_URL }),
    /SOLAN_DATABASE_URL/,
  );
  assert.throws(() => campusUrls({ ...env, DATABASE_URL: env.GUNA_DATABASE_URL }), /mix/);
  assert.throws(() => campusUrls({ ...env, DATABASE_URL_UNPOOLED: env.GUNA_DATABASE_URL }), /mix/);
  assert.throws(
    () => campusUrls({ ...env, GUNA_DATABASE_URL: env.SOLAN_DATABASE_URL }),
    /dedicated/,
  );
  assert.throws(
    () => campusUrls({ ...env, GUNA_DATABASE_URL: env.GUNA_DATABASE_URL + '?user=admin' }),
    /dedicated/,
  );
  assert.equal(campusUrls(env).get('JIIT-NOIDA').searchParams.get('sslmode'), 'verify-full');
});

test(
  'hosted campus roles can run SlotMatch without DDL privileges and fail closed on a cross-campus grant',
  { timeout: 120000 },
  async (t) => {
    const folder = await mkdtemp(join(tmpdir(), 'slotmatch-hosted-'));
    const local = await localPostgres(folder);
    const admin = new pg.Client({ connectionString: local.url });
    t.after(async () => {
      await admin.end();
      await local.db.stop();
      await rm(folder, { recursive: true, force: true });
    });
    await admin.connect();
    const env = {};
    for (const { code, name } of campuses) {
      const role = dbNames.get(code);
      const secret = randomBytes(32).toString('hex');
      await admin.query('CREATE ROLE ' + role + " LOGIN PASSWORD '" + secret + "'");
      await admin.query('CREATE DATABASE ' + role);
      await admin.query('REVOKE ALL ON DATABASE ' + role + ' FROM PUBLIC');
      await admin.query('GRANT CONNECT ON DATABASE ' + role + ' TO ' + role);
      const u = new URL(local.url);
      u.pathname = '/' + role;
      const setup = await database({ url: u.href });
      try {
        const client = setup.prisma;
        await client.college.create({
          data: {
            code,
            name,
            owner: { create: { username: campusOwner(code), passwordHash: 'unused' } },
          },
        });
        await client.$executeRawUnsafe('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
        await client.$executeRawUnsafe('GRANT USAGE ON SCHEMA public TO ' + role);
        await client.$executeRawUnsafe('GRANT SELECT ON ALL TABLES IN SCHEMA public TO ' + role);
      } finally {
        await setup.close();
      }
      u.username = role;
      u.password = secret;
      env[role.slice(10).toUpperCase() + '_DATABASE_URL'] = u.href;
    }
    const connections = campusUrls(env);
    const service = await hostedCampuses(connections);
    try {
      assert.equal(service.prisma.size, 3);
      for (const [code, client] of service.prisma) {
        assert.equal((await client.college.findFirst()).code, code);
        const [row] =
          await client.$queryRaw`SELECT has_schema_privilege(current_user,'public','CREATE') AS allowed`;
        assert.equal(row.allowed, false);
      }
    } finally {
      await service.close();
    }
    await admin.query('GRANT CONNECT ON DATABASE slotmatch_solan TO slotmatch_noida');
    await assert.rejects(hostedCampuses(connections), /Invalid campus database permissions/);
  },
);
