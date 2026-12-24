import type { PrismaClient } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { campuses } from '../src/collegeDirectory.ts';
import { campusOwner } from '../src/campusOwner.ts';
import { database, localPostgres } from './database.ts';
import { root } from '../runtime.ts';

export const localFolder = join(root, '.slotmatch');
export const campusFolder = join(localFolder, 'campuses');
export const isSplit = (folder = localFolder) =>
  existsSync(join(folder, 'campuses')) || existsSync(join(folder, 'campuses.enabled'));

// The three database identifiers are static, never supplied by a browser.
export const dbNames = new Map([
  ['JIIT-NOIDA', 'slotmatch_noida'],
  ['JUIT-SOLAN', 'slotmatch_solan'],
  ['JUIT-GUNA', 'slotmatch_guna'],
]);

async function provision(url: string, folder: string) {
  const admin = new pg.Client({ connectionString: url });
  await admin.connect();
  try {
    await admin.query('REVOKE CONNECT ON DATABASE postgres FROM PUBLIC');
    await admin.query('REVOKE CONNECT ON DATABASE template1 FROM PUBLIC');
    for (const name of dbNames.values()) {
      const secret = randomBytes(32).toString('hex');
      writeFileSync(join(folder, name + '.secret'), secret, { mode: 0o600, flag: 'wx' });
      await admin.query(
        'CREATE ROLE ' +
          name +
          " LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '" +
          secret +
          "'",
      );
      await admin.query('CREATE DATABASE ' + name + ' OWNER ' + name);
      await admin.query('REVOKE CONNECT ON DATABASE ' + name + ' FROM PUBLIC');
    }
  } finally {
    await admin.end();
  }
}

export async function verifyCampus(prisma: PrismaClient, code: string) {
  const records = await prisma.college.findMany({
    select: { code: true, owner: { select: { username: true, studentOnly: true } } },
  });
  if (
    records.length !== 1 ||
    records[0].code !== code ||
    records[0].owner.studentOnly ||
    records[0].owner.username !== campusOwner(code)
  )
    throw Error('Unexpected owner or college in ' + dbNames.get(code) + '.');
}

export async function campusDatabases(folder = campusFolder, { create = false } = {}) {
  const initialized = existsSync(join(folder, 'pgdata', 'PG_VERSION'));
  if (initialized === create)
    throw Error(
      create
        ? 'Campus database cluster already exists.'
        : 'Missing campus database cluster. Restore the campus backup.',
    );
  const local = await localPostgres(folder);
  const clients = new Map<string, PrismaClient>();
  const close = async () => {
    try {
      await Promise.all([...clients.values()].map((client) => client.$disconnect()));
    } finally {
      await local.db.stop();
    }
  };
  try {
    if (create) await provision(local.url, folder);
    for (const { code } of campuses) {
      const name = dbNames.get(code);
      if (!name) throw Error('Missing campus database for ' + code);
      const url = new URL(local.url);
      url.username = name;
      url.password = readFileSync(join(folder, name + '.secret'), 'utf8').trim();
      url.pathname = '/' + name;
      const { prisma } = await database({ url: url.href });
      clients.set(code, prisma);
      if (!create) await verifyCampus(prisma, code);
    }
    return { prisma: clients, close };
  } catch (error) {
    await close();
    throw error;
  }
}
