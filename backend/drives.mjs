import { schedule } from '../schedule.mjs';
import { requireInput as check } from '../runtime.mjs';

const username = { select: { username: true } };
const readable = (userId) => ({ OR: [{ ownerId: userId }, { members: { some: { userId } } }] });
const writable = (userId) => ({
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
    select: { name: true, collegeId: true, college: { select: { name: true, code: true } } },
  },
  fixed: true,
  interviewDate: true,
  members: { select: { userId: true, role: true, user: username } },
};
function summary(row, userId) {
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
    updatedAt: row.updatedAt,
    role: owner ? 'OWNER' : row.members.find((m) => m.userId === userId).role,
    ...(owner && {
      members: row.members.map((m) => ({ username: m.user.username, role: m.role })),
    }),
  };
}
export function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}
export async function listDrives(db, userId) {
  const rows = await db.drive.findMany({
    where: readable(userId),
    select: identity,
    orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
  });
  return rows.map((row) => summary(row, userId));
}

const key = (topic, time) => topic.trim().toLowerCase() + '/' + time;
async function read(tx, id, userId) {
  const row = await tx.drive.findFirst({
    where: { id, ...readable(userId) },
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
          assignments: { select: { strategy: true, slotId: true } },
        },
      },
      slots: {
        orderBy: { position: 'asc' },
        select: { id: true, mentor: true, time: true, topic: true, active: true },
      },
    },
  });
  if (!row) throw httpError(404, 'Drive unavailable. Check your access.');
  const { slots } = row;
  const result = {
    edges: row.edges,
    greedy: { matches: [], waiting: [] },
    optimized: { matches: [], waiting: [] },
  };
  const available = new Set(slots.filter((s) => s.active).map((s) => key(s.topic, s.time)));
  const students = row.students.map(({ assignments, login, ...student }) => {
    for (const strategy of ['greedy', 'optimized']) {
      const match = assignments.find((a) => a.strategy === strategy);
      if (match) result[strategy].matches.push({ student: student.id, slot: match.slotId });
      else
        result[strategy].waiting.push({
          student: student.id,
          reason: student.times.some((t) => available.has(key(student.topic, t)))
            ? 'Slots full'
            : 'No compatible slot',
        });
    }
    return login && row.ownerId === userId ? { ...student, login: login.username } : student;
  });
  return { ...summary(row, userId), students, slots, result };
}
export const getDrive = (db, id, userId) =>
  db.$transaction((tx) => read(tx, id, userId), { isolationLevel: 'RepeatableRead' });

export async function prepareDrive(data, fixed = false) {
  check(
    typeof data?.name === 'string' &&
      data.name.trim() &&
      data.name.length <= 60 &&
      !/[\r\n\0]/.test(data.name),
    'Enter a drive name up to 60 characters.',
  );
  // Clients submit the roster only. Never trust a supplied matching or owner.
  const result = await schedule(data, fixed);
  return {
    name: data.name.trim(),
    sample: data.sample === true,
    students: data.students,
    slots: data.slots,
    result,
  };
}

// The version check, roster changes and both matching strategies commit together.
export async function insertRoster(tx, driveId, { students, slots, result }, logins = new Map()) {
  const mentors = [...new Set(slots.map((s) => s.mentor))];
  if (students.length)
    await tx.student.createMany({
      data: students.map(({ id, name, topic, times }, position) => ({
        driveId,
        loginId: logins.get(id)?.name === name ? logins.get(id).loginId : null,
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
      data: slots.map(({ id, mentor, topic, time, active }, position) => ({
        driveId,
        id,
        mentor,
        topic,
        time,
        active,
        position,
      })),
    });
  const rows = ['greedy', 'optimized'].flatMap((strategy) =>
    result[strategy].matches.map(({ student, slot }) => ({
      driveId,
      strategy,
      studentId: student,
      slotId: slot,
    })),
  );
  if (rows.length) await tx.assignment.createMany({ data: rows });
}
export async function createDrive(tx, ownerId, prepared) {
  const { name, sample, result } = prepared;
  const { id } = await tx.drive.create({ data: { name, sample, ownerId, edges: result.edges } });
  await insertRoster(tx, id, prepared);
  return read(tx, id, ownerId);
}

const stale = () =>
  httpError(409, 'Someone updated this drive. Reload the latest version before editing.');
export async function updateDrive(db, id, userId, data) {
  check(Number.isSafeInteger(data?.version) && data.version > 0, 'Drive version required.');
  const access = await db.drive.findFirst({
    where: { id, ...writable(userId) },
    select: { version: true, companyId: true, fixed: true },
  });
  if (!access) throw httpError(403, 'You do not have permission to edit this drive.');
  if (access.version !== data.version) throw stale();
  check(!access.fixed, 'Update this pre-allocated schedule from College placements.');
  const prepared = await prepareDrive(data);
  if (access.companyId) {
    const students = await db.student.findMany({
      where: { driveId: id },
      select: { id: true, name: true },
    });
    const names = new Map(students.map((s) => [s.id, s.name]));
    check(
      students.length === prepared.students.length &&
        prepared.students.every((s) => names.get(s.id) === s.name),
      'Update shortlisted students from College placements.',
    );
  }
  return db.$transaction(
    async (tx) => {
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
      const removed = linked.filter((s) => !retained.has(s.id)).map((s) => s.loginId);
      if (removed.length)
        await tx.user.deleteMany({ where: { id: { in: removed }, studentOnly: true } });
      // Cascades remove the old assignments and slots. Preserve drive and membership IDs.
      await tx.student.deleteMany({ where: { driveId: id } });
      await tx.mentor.deleteMany({ where: { driveId: id } });
      await insertRoster(tx, id, prepared, logins);
      return read(tx, id, userId);
    },
    { timeout: 20000 },
  );
}

export async function deleteDrive(db, id, ownerId, version) {
  check(Number.isSafeInteger(version) && version > 0, 'Drive version required.');
  const denied = () => httpError(403, 'Only the drive owner can delete this drive.');
  const conflict = () =>
    httpError(409, 'This drive changed. Reopen My drives and review it before deleting.');
  return db.$transaction(async (tx) => {
    const drive = await tx.drive.findFirst({
      where: { id, ownerId },
      select: {
        version: true,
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
    const deleted = await tx.drive.deleteMany({ where: { id, ownerId, version } });
    if (!deleted.count) throw conflict();
    if (!drive.company && drive.students.length) {
      // Only revoke standalone logins that lost their sole link to a student.
      await tx.user.deleteMany({
        where: {
          id: { in: drive.students.map((student) => student.loginId) },
          studentOnly: true,
          studentRecord: null,
          enrollment: null,
        },
      });
    }
    return { ok: true };
  });
}

export async function shareDrive(db, id, userId, { username, role, version }) {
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
    return read(tx, id, userId);
  });
}
