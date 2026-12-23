import type { Prisma, PrismaClient } from '@prisma/client';
import type { Drive, DriveSummary, DriveInput, MemberRole, Schedule } from '../shared.ts';
import { schedule, type PriorRoster } from '../schedule.ts';
import { compareSchedules, savedSchedule } from './rescheduling.ts';
import { requireInput as check } from '../runtime.ts';
import { slotStart } from '../shared.ts';
import { bookings, Calendar } from './calendar.ts';
import { recommendCapacity } from './capacity.ts';
import { liveFields, progress, retainProgress } from './interviews.ts';
import { auditDrive, coverage } from './audit.ts';

type Tx = Prisma.TransactionClient;
type Prepared = Awaited<ReturnType<typeof prepareDrive>>;

const username = { select: { username: true } } as const;
const readable = (userId: string): Prisma.DriveWhereInput => ({
  OR: [{ ownerId: userId }, { members: { some: { userId } } }],
});
const writable = (userId: string): Prisma.DriveWhereInput => ({
  OR: [{ ownerId: userId }, { members: { some: { userId, role: 'COORDINATOR' } } }],
});
const identity = {
  id: true,
  name: true,
  ownerId: true,
  version: true,
  sample: true,
  updatedAt: true,
  owner: username,
  company: {
    select: {
      name: true,
      collegeId: true,
      college: { select: { name: true, code: true, breakMinutes: true } },
    },
  },
  fixed: true,
  interviewDate: true,
  members: { select: { userId: true, role: true, user: username } },
} as const satisfies Prisma.DriveSelect;
type DriveRow = Prisma.DriveGetPayload<{ select: typeof identity }>;
function summary(row: DriveRow, userId: string): DriveSummary {
  const owner = row.ownerId === userId;
  return {
    id: row.id,
    name: row.name,
    ...(row.company && {
      company: row.company,
      fixed: row.fixed,
      interviewDate: row.interviewDate,
    }),
    owner: row.owner.username,
    version: row.version,
    sample: row.sample,
    updatedAt: row.updatedAt.toISOString(),
    role: owner ? 'OWNER' : row.members.find((m) => m.userId === userId)!.role,
    ...(owner && {
      members: row.members.map((m) => ({ username: m.user.username, role: m.role })),
    }),
  };
}
export function httpError(status: number, message: string) {
  return Object.assign(new Error(message), { status });
}
export async function listDrives(db: PrismaClient, userId: string) {
  const rows = await db.drive.findMany({
    where: readable(userId),
    select: identity,
    orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
  });
  return rows.map((row) => summary(row, userId));
}

const key = (topic: string, time: string) => topic.trim().toLowerCase() + '/' + time;
async function snapshot(tx: Tx, id: string, userId: string, ownerOnly = false) {
  const row = await tx.drive.findFirst({
    where: { id, ...(ownerOnly ? { ownerId: userId } : readable(userId)) },
    select: {
      ...identity,
      edges: true,
      students: {
        orderBy: { position: 'asc' },
        select: {
          id: true,
          name: true,
          topic: true,
          times: true,
          login: username,
          assignments: { select: { strategy: true, slotId: true, ...liveFields } },
        },
      },
      slots: {
        orderBy: { position: 'asc' },
        select: { id: true, mentor: true, time: true, date: true, topic: true, active: true },
      },
    },
  });
  if (!row) throw httpError(404, 'Drive unavailable. Check your access.');
  const slots = row.slots.map(({ date, ...s }) => (date ? { ...s, date } : s));
  const result: Schedule = {
    edges: row.edges,
    greedy: { matches: [], waiting: [] },
    optimized: { matches: [], waiting: [] },
  };
  const calendar =
    row.company &&
    new Calendar(
      await bookings(tx, row.company.collegeId, id, userId),
      row.company.college.breakMinutes,
    );
  const available = new Map<string, typeof slots>();
  for (const slot of slots)
    if (slot.active) {
      for (const time of new Set([slot.time, slotStart(slot)])) {
        const k = key(slot.topic, time);
        if (!available.has(k)) available.set(k, []);
        available.get(k)!.push(slot);
      }
    }
  const live: Drive['live'] = [];
  const students = row.students.map(({ assignments, login, ...student }) => {
    for (const strategy of ['greedy', 'optimized'] as const) {
      const match = assignments.find((a) => a.strategy === strategy);
      if (match) {
        result[strategy].matches.push({ student: student.id, slot: match.slotId });
        if (strategy === 'optimized') live.push({ studentId: student.id, ...progress(match) });
      } else {
        const options = student.times.flatMap((t) => available.get(key(student.topic, t)) ?? []);
        result[strategy].waiting.push({
          student: student.id,
          reason: !options.length
            ? 'No compatible slot'
            : calendar && options.every((s) => calendar.conflict(student.id, s))
              ? 'Interview conflict'
              : 'Slots full',
        });
      }
    }
    return login && row.ownerId === userId ? { ...student, login: login.username } : student;
  });
  return { drive: { ...summary(row, userId), students, slots, result, live }, calendar };
}
async function read(tx: Tx, id: string, userId: string): Promise<Drive> {
  return (await snapshot(tx, id, userId)).drive;
}
export const getDrive = (db: PrismaClient, id: string, userId: string) =>
  db.$transaction((tx) => read(tx, id, userId), { isolationLevel: 'RepeatableRead' });

export async function liveInterviews(db: PrismaClient, id: string, userId: string) {
  // Read the version, permissions and optimized assignments in one snapshot.
  // The left join keeps a readable empty drive distinct from an inaccessible one.
  type Status = Pick<import('@prisma/client').Assignment, 'studentId' | keyof typeof liveFields>;
  const rows = await db.$queryRaw<({ version: number } & (Status | { studentId: null }))[]>`
    SELECT d.version, a."studentId", a."liveId", a.phase, a."checkedIn", a.delay
    FROM "Drive" d
    LEFT JOIN "Assignment" a ON a."driveId" = d.id AND a.strategy = 'optimized'
    WHERE d.id = ${id}::uuid AND (
      d."ownerId" = ${userId}::uuid OR EXISTS (
        SELECT 1 FROM "Membership" m WHERE m."driveId" = d.id AND m."userId" = ${userId}::uuid
      )
    )
    ORDER BY a."studentId"`;
  if (!rows.length) throw httpError(404, 'Drive unavailable.');
  return {
    version: rows[0].version,
    live: rows.flatMap((row) =>
      row.studentId === null ? [] : [{ studentId: row.studentId, ...progress(row) }],
    ),
  };
}

export async function getCapacity(db: PrismaClient, id: string, userId: string) {
  const { drive, calendar, calendarVersion } = await db.$transaction(
    async (tx) => {
      const { drive, calendar } = await snapshot(tx, id, userId, true);
      check(!drive.fixed, 'Use the company sheet to change fixed allocations.');
      const college =
        drive.company &&
        (await tx.college.findUniqueOrThrow({
          where: { id: drive.company.collegeId },
          select: { version: true },
        }));
      return { drive, calendar, calendarVersion: college?.version };
    },
    { isolationLevel: 'RepeatableRead' },
  );
  return recommendCapacity(drive, calendar ?? undefined, calendarVersion);
}

export async function prepareDrive(
  data: DriveInput,
  fixed = false,
  prior?: PriorRoster,
  calendar?: Calendar,
) {
  check(
    typeof data?.name === 'string' &&
      data.name.trim() &&
      data.name.length <= 60 &&
      !/[\r\n\0]/.test(data.name),
    'Enter a drive name up to 60 characters.',
  );
  // Clients submit the roster only. Never trust a supplied matching or owner.
  const result = await schedule(data, fixed, prior, calendar?.excludes);
  const conflicts = calendar?.report(data, result);
  return {
    calendar: calendar && {
      conflicts,
      breakMinutes: calendar.breakMinutes,
      blocked: fixed && !!conflicts?.length,
    },
    name: data.name.trim(),
    sample: data.sample === true,
    students: data.students,
    slots: data.slots,
    result,
  };
}

// The version check, roster changes and both matching strategies commit together.
export async function insertRoster(
  tx: Tx,
  driveId: string,
  { students, slots, result }: Prepared,
  logins = new Map<string, { name: string; loginId: string | null }>(),
  retained?: Awaited<ReturnType<typeof retainProgress>>,
) {
  const mentors = [...new Set(slots.map((s) => s.mentor))];
  if (students.length)
    await tx.student.createMany({
      data: students.map(({ id, name, topic, times }, position) => ({
        driveId,
        loginId: logins.get(id)?.name === name ? logins.get(id)!.loginId : null,
        position,
        id,
        name,
        topic,
        times,
      })),
    });
  if (mentors.length)
    await tx.mentor.createMany({ data: mentors.map((name) => ({ driveId, name })) });
  if (slots.length)
    await tx.slot.createMany({
      data: slots.map(({ id, mentor, topic, time, date, active }, position) => ({
        driveId,
        id,
        mentor,
        topic,
        time,
        date: date ?? '',
        active,
        position,
      })),
    });
  const rows = (['greedy', 'optimized'] as const).flatMap((strategy) =>
    result[strategy].matches.map(({ student, slot }) => ({
      ...(strategy === 'optimized' && retained?.get(student)),
      driveId,
      strategy,
      studentId: student,
      slotId: slot,
    })),
  );
  if (rows.length) await tx.assignment.createMany({ data: rows });
}
export async function createDrive(tx: Tx, ownerId: string, prepared: Prepared) {
  const { name, sample, result } = prepared;
  const { id } = await tx.drive.create({ data: { name, sample, ownerId, edges: result.edges } });
  await insertRoster(tx, id, prepared);
  await auditDrive(tx, id, ownerId, 'Drive created', coverage(prepared));
  return read(tx, id, ownerId);
}

const stale = () =>
  httpError(409, 'Someone updated this drive. Reload the latest version before editing.');
type Edit = DriveInput & { version: number; calendarVersion?: number; lockedIds?: string[] };
const calendarStale = () =>
  httpError(409, 'Another drive or break rule changed. Reload and preview the schedule again.');
async function planEdit(db: Tx, id: string, userId: string, data: Edit) {
  check(Number.isSafeInteger(data?.version) && data.version > 0, 'Drive version required.');
  const previous = await savedSchedule(db, { id, ...writable(userId) });
  if (!previous) throw httpError(403, 'You do not have permission to edit this drive.');
  if (previous.version !== data.version) throw stale();
  check(!previous.fixed, 'Update this pre-allocated schedule from College placements.');
  const college = previous.company?.college;
  let calendar: Calendar | undefined;
  if (college) {
    if (data.calendarVersion !== undefined && data.calendarVersion !== college.version)
      throw calendarStale();
    check(Array.isArray(data.students) && Array.isArray(data.slots), 'Provide students and slots.');
    check(
      previous.roster.size === data.students.length &&
        data.students.every((s) => !!s && previous.roster.get(s.id)?.name === s.name),
      'Update shortlisted students from College placements.',
    );
    if (previous.interviewDate)
      data = {
        ...data,
        slots: data.slots.map((s) => ({ ...s, date: s?.date || previous.interviewDate! })),
      };
    calendar = new Calendar(await bookings(db, college.id, id, userId), college.breakMinutes);
  }
  const prepared = await prepareDrive(data, false, previous.roster, calendar);
  return { previous, prepared, college };
}

export async function previewDrive(db: PrismaClient, id: string, userId: string, data: Edit) {
  const { previous, prepared, college } = await db.$transaction(
    (tx) => planEdit(tx, id, userId, data),
    { isolationLevel: 'RepeatableRead', timeout: 20000 },
  );
  return { ...compareSchedules(previous, prepared), calendarVersion: college?.version };
}

export async function updateDrive(db: PrismaClient, id: string, userId: string, data: Edit) {
  const { prepared, college, previous } = await planEdit(db, id, userId, data);
  const drive = await db.$transaction(
    async (tx) => {
      // All calendar writers acquire the college row before the drive row.
      // Reject the plan if another drive changed after we read the calendar.
      if (college) {
        const lock = await tx.college.updateMany({
          where: { id: college.id, version: college.version },
          data: { version: { increment: 1 } },
        });
        if (!lock.count) throw calendarStale();
      }
      const change = await tx.drive.updateMany({
        where: { id, version: data.version, ...writable(userId) },
        data: {
          name: prepared.name,
          sample: prepared.sample,
          edges: prepared.result.edges,
          version: { increment: 1 },
        },
      });
      if (!change.count) throw stale();
      // Only a matching student ID and name retain an account. Ignore client-supplied logins.
      const linked = await tx.student.findMany({
        where: { driveId: id, loginId: { not: null } },
        select: { id: true, name: true, loginId: true },
      });
      const logins = new Map(linked.map((student) => [student.id, student]));
      const retained = new Set(
        prepared.students.filter((s) => logins.get(s.id)?.name === s.name).map((s) => s.id),
      );
      const removed = linked.filter((s) => !retained.has(s.id)).map((s) => s.loginId!);
      if (removed.length)
        await tx.user.deleteMany({ where: { id: { in: removed }, studentOnly: true } });
      // Cascades remove the old assignments and slots. Preserve drive and membership IDs.
      const progress = await retainProgress(tx, id, prepared, data.lockedIds);
      await tx.student.deleteMany({ where: { driveId: id } });
      await tx.mentor.deleteMany({ where: { driveId: id } });
      await insertRoster(tx, id, prepared, logins, progress);
      await auditDrive(tx, id, userId, 'Schedule saved', coverage(prepared));
      return read(tx, id, userId);
    },
    { timeout: 20000 },
  );
  const students =
    previous.name === drive.name
      ? [
          ...compareSchedules(previous, prepared).changes.map((c) => c.id),
          ...drive.students
            .filter((s) => previous.roster.get(s.id)?.topic !== s.topic)
            .map((s) => s.id),
        ]
      : undefined;
  return { drive, students };
}

export async function deleteDrive(db: PrismaClient, id: string, ownerId: string, version: number) {
  check(Number.isSafeInteger(version) && version > 0, 'Drive version required.');
  const denied = () => httpError(403, 'Only the drive owner can delete this drive.');
  const conflict = () =>
    httpError(409, 'This drive changed. Reopen My drives and review it before deleting.');
  return db.$transaction(async (tx) => {
    const drive = await tx.drive.findFirst({
      where: { id, ownerId },
      select: {
        version: true,
        members: { select: { userId: true } },
        company: { select: { collegeId: true } },
        students: { where: { loginId: { not: null } }, select: { loginId: true } },
      },
    });
    if (!drive) throw denied();
    if (drive.version !== version) throw conflict();

    if (drive.company) {
      // Match the college import lock order and invalidate any open placement forms.
      const college = await tx.college.updateMany({
        where: { id: drive.company.collegeId, ownerId },
        data: { version: { increment: 1 } },
      });
      if (!college.count) throw denied();
    }
    // Foreign keys cascade to applications, memberships, students, mentors, slots and assignments.
    await auditDrive(tx, id, ownerId, 'Drive deleted');
    const deleted = await tx.drive.deleteMany({ where: { id, ownerId, version } });
    if (!deleted.count) throw conflict();
    if (!drive.company && drive.students.length) {
      // Only revoke standalone logins that lost their sole link to a student.
      await tx.user.deleteMany({
        where: {
          id: { in: drive.students.map((student) => student.loginId!) },
          studentOnly: true,
          studentRecord: null,
          enrollment: null,
        },
      });
    }
    return {
      driveId: id,
      collegeId: drive.company?.collegeId,
      staff: [ownerId, ...drive.members.map((m) => m.userId)],
    };
  });
}

export async function shareDrive(
  db: PrismaClient,
  id: string,
  userId: string,
  { username, role, version }: { username: string; role: MemberRole | 'REMOVE'; version: number },
) {
  check(['COORDINATOR', 'VIEWER', 'REMOVE'].includes(role), 'Invalid access level.');
  check(Number.isSafeInteger(version) && version > 0, 'Drive version required.');
  return db.$transaction(async (tx) => {
    const drive = await tx.drive.findFirst({
      where: { id, ownerId: userId },
      select: { id: true },
    });
    if (!drive) throw httpError(403, 'Only the drive owner can manage access.');
    const target = await tx.user.findUnique({
      where: { username, studentOnly: false },
      select: { id: true },
    });
    check(target && target.id !== userId, 'Enter another organizer’s username.');
    const change = await tx.drive.updateMany({
      where: { id, version, ownerId: userId },
      data: { version: { increment: 1 } },
    });
    if (!change.count) throw stale();
    const pair = { driveId: id, userId: target.id };
    if (role === 'REMOVE') await tx.membership.deleteMany({ where: pair });
    else
      await tx.membership.upsert({
        where: { driveId_userId: pair },
        create: { ...pair, role },
        update: { role },
      });
    await auditDrive(
      tx,
      id,
      userId,
      'Access changed',
      '@' + username + ' · ' + (role === 'REMOVE' ? 'Removed' : role.toLowerCase()),
    );
    return read(tx, id, userId);
  });
}
