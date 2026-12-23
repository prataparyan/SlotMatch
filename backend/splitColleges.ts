import type { Prisma, PrismaClient } from '@prisma/client';
import type { User } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { campuses } from '../src/collegeDirectory.ts';
import { campusOwner } from '../src/campusOwner.ts';
import { database } from './database.ts';
import { campusDatabases, isSplit } from './campusDatabases.ts';
import { hashPassword } from './auth.ts';

const models = [
  'user',
  'college',
  'enrollment',
  'company',
  'drive',
  'application',
  'student',
  'mentor',
  'slot',
  'assignment',
  'auditEvent',
] as const;

async function readTables(db: Prisma.TransactionClient) {
  return {
    user: await db.user.findMany(),
    college: await db.college.findMany(),
    enrollment: await db.enrollment.findMany(),
    company: await db.company.findMany(),
    drive: await db.drive.findMany(),
    application: await db.application.findMany(),
    student: await db.student.findMany(),
    mentor: await db.mentor.findMany(),
    slot: await db.slot.findMany(),
    assignment: await db.assignment.findMany(),
    auditEvent: await db.auditEvent.findMany(),
  };
}
type Tables = Awaited<ReturnType<typeof readTables>>;

// One-time offline migration of the original single-owner setup.
// Keep primary keys and matching results. Sessions intentionally expire at cutover.
async function snapshot(db: PrismaClient, username: string) {
  const data = await readTables(db);
  const staff = data.user.filter((u) => !u.studentOnly);
  if (staff.length !== 1 || staff[0].username !== username || (await db.membership.count()))
    throw Error('Expected one organizer and no shared drives. Review access before migrating.');
  const owner = staff[0];
  if (
    data.college.length !== campuses.length ||
    !campuses.every((c) =>
      data.college.some((row) => row.code === c.code && row.ownerId === owner.id),
    )
  )
    throw Error('Expected the three demo campuses under the selected account.');
  if (data.drive.some((d) => d.ownerId !== owner.id)) throw Error('Unexpected drive owner.');
  return { data, owner };
}

function selectCampus(data: Tables, code: string, owner: User): Tables {
  const college = data.college.find((c) => c.code === code);
  if (!college) throw Error('Missing college ' + code);
  const company = data.company.filter((c) => c.collegeId === college.id);
  const companyIds = new Set(company.map((c) => c.id));
  const drive = data.drive.filter((d) =>
    d.companyId ? companyIds.has(d.companyId) : code === 'JIIT-NOIDA',
  );
  if (!drive.length) throw Error('Expected an existing drive for ' + code);
  const ids = new Set(drive.map((d) => d.id));
  const byDrive = <T extends { driveId: string }>(rows: T[]) =>
    rows.filter((r) => ids.has(r.driveId));
  const student = byDrive(data.student);
  const enrollment = data.enrollment.filter((r) => r.collegeId === college.id);
  const logins = new Set([...student, ...enrollment].map((r) => r.loginId).filter(Boolean));
  return {
    user: [owner, ...data.user.filter((u) => u.studentOnly && logins.has(u.id))],
    college: [{ ...college, ownerId: owner.id }],
    enrollment,
    company,
    drive: drive.map((d) => ({ ...d, ownerId: owner.id })),
    application: byDrive(data.application),
    student,
    mentor: byDrive(data.mentor),
    slot: byDrive(data.slot),
    assignment: byDrive(data.assignment),
    auditEvent: data.auditEvent
      .filter((event) => (event.collegeId ? event.collegeId === college.id : code === 'JIIT-NOIDA'))
      .map((event) => ({
        ...event,
        ownerId: owner.id,
        actorId: event.actorId === event.ownerId ? owner.id : event.actorId,
      })),
  };
}

async function copyAndCheck(client: PrismaClient, rows: Tables) {
  const sort = (items: unknown[]) => items.map((r) => JSON.stringify(r)).sort();
  await client.$transaction(
    async (tx) => {
      if (rows.user.length) await tx.user.createMany({ data: rows.user });
      if (rows.college.length) await tx.college.createMany({ data: rows.college });
      if (rows.enrollment.length) await tx.enrollment.createMany({ data: rows.enrollment });
      if (rows.company.length) await tx.company.createMany({ data: rows.company });
      if (rows.drive.length) await tx.drive.createMany({ data: rows.drive });
      if (rows.application.length) await tx.application.createMany({ data: rows.application });
      if (rows.student.length) await tx.student.createMany({ data: rows.student });
      if (rows.mentor.length) await tx.mentor.createMany({ data: rows.mentor });
      if (rows.slot.length) await tx.slot.createMany({ data: rows.slot });
      if (rows.assignment.length) await tx.assignment.createMany({ data: rows.assignment });
      if (rows.auditEvent.length) await tx.auditEvent.createMany({ data: rows.auditEvent });
      const copied = await readTables(tx);
      for (const model of models) {
        if (!isDeepStrictEqual(sort(copied[model]), sort(rows[model])))
          throw Error('Verification failed for ' + model);
      }
    },
    { timeout: 60000 },
  );
}

export async function splitColleges(folder: string, username: string, output: string) {
  const live = join(folder, 'campuses');
  if (isSplit(folder)) throw Error('Campus databases already exist. No changes made.');
  if (
    !existsSync(join(folder, 'pgdata', 'PG_VERSION')) ||
    existsSync(join(folder, 'pgdata', 'postmaster.pid'))
  )
    throw Error('An existing, stopped project-local database is required.');
  if (existsSync(output)) throw Error('Choose a new private credentials folder.');
  const source = await database({ folder });
  let backup;
  try {
    backup = await snapshot(source.prisma, username);
  } finally {
    await source.close();
  }
  const { data, owner } = backup;
  const stage = mkdtempSync(join(folder, 'staging-'));
  const target = await campusDatabases(stage, { create: true });
  const totals = Object.fromEntries(models.map((k) => [k, 0]));
  const accounts = [];
  try {
    for (const { code } of campuses) {
      const username = campusOwner(code);
      let next;
      if (code === 'JIIT-NOIDA') next = { ...owner, username };
      else {
        const password = randomBytes(18).toString('base64url');
        next = {
          id: crypto.randomUUID(),
          username,
          passwordHash: await hashPassword(password),
          studentOnly: false,
          createdAt: new Date(),
        };
        accounts.push({ code, username, password });
      }
      const rows = selectCampus(data, code, next);
      const client = target.prisma.get(code);
      if (!client) throw Error('No database for ' + code);
      await copyAndCheck(client, rows);
      for (const model of models) totals[model] += rows[model].length;
    }
    for (const model of models)
      if (totals[model] !== data[model].length + (model === 'user' ? 2 : 0))
        throw Error('Record count mismatch for ' + model);
  } finally {
    await target.close();
  }
  mkdirSync(output, { mode: 0o700 });
  for (const { code, username, password } of accounts) {
    writeFileSync(
      join(output, username + '.txt'),
      [
        'SlotMatch · ' + code,
        'http://localhost:4210',
        '',
        'Username  ' + username,
        'Password  ' + password,
        '',
        'Keep this login private. Save it in a password manager and delete this file.',
        '',
      ].join('\n'),
      { mode: 0o600, flag: 'wx' },
    );
  }
  // Activate only after the copy has been checked and both credentials have been saved.
  renameSync(stage, live);
  // Prevent a future missing directory from silently reopening the combined backup.
  writeFileSync(join(folder, 'campuses.enabled'), '1\n', { mode: 0o600, flag: 'wx' });
  return totals;
}
