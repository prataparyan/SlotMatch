import type { PrismaClient, User } from '@prisma/client';
import type { StudentLogin } from '../shared.ts';
import { placementSession } from './enrollment.ts';
import { randomBytes } from 'node:crypto';
import { requireInput as check } from '../runtime.ts';
import { hashPassword } from './auth.ts';
import { httpError } from './drives.ts';
import { auditDrive } from './audit.ts';
import { liveFields, progress } from './interviews.ts';

// Resolve the roster row from the authenticated user, never from a client-supplied student ID.
export async function studentSession(db: PrismaClient, user: Pick<User, 'id' | 'username'>) {
  const college = await placementSession(db, user);
  if (college) return college;
  const record = await db.student.findUnique({
    where: { loginId: user.id },
    select: {
      id: true,
      name: true,
      topic: true,
      drive: { select: { name: true } },
      assignments: {
        where: { strategy: 'optimized' },
        select: { ...liveFields, slot: { select: { time: true, mentor: true } } },
      },
    },
  });
  if (!record) throw httpError(401, 'This student login is no longer active.');
  const { id, name, topic, drive, assignments } = record;
  return {
    username: user.username,
    role: 'STUDENT' as const,
    student: {
      id,
      name,
      topic,
      drive: drive.name,
      slot: assignments[0]?.slot ?? null,
      live: assignments[0] && progress(assignments[0]),
    },
  };
}

export async function changeStudentLogin(
  db: PrismaClient,
  driveId: string,
  ownerId: string,
  { studentId, version, action }: { studentId: string; version: number; action: string },
): Promise<StudentLogin> {
  check(
    typeof studentId === 'string' && studentId.length > 0 && studentId.length <= 60,
    'Choose a student.',
  );
  check(Number.isSafeInteger(version) && version > 0, 'Drive version required.');
  check(['create', 'revoke'].includes(action), 'Choose a valid login action.');
  const allowed = await db.drive.findFirst({
    where: { id: driveId, ownerId, companyId: null },
    select: { id: true },
  });
  if (!allowed) throw httpError(403, 'Only the drive owner can manage student logins.');
  const create = action === 'create';
  const password = create ? randomBytes(15).toString('base64url') : null;
  const passwordHash = password ? await hashPassword(password) : null;
  return db.$transaction(async (tx) => {
    const change = await tx.drive.updateMany({
      where: { id: driveId, ownerId, version },
      data: { version: { increment: 1 } },
    });
    if (!change.count) throw httpError(409, 'Drive changed. Reload the latest version and retry.');
    const where = { driveId_id: { driveId, id: studentId } };
    const student = await tx.student.findUnique({ where, select: { loginId: true } });
    check(student, 'Student unavailable.');
    if (!create) {
      check(student.loginId, 'This student has no active login.');
      // Only generated student accounts are eligible. Session deletion cascades.
      await tx.user.delete({ where: { id: student.loginId, studentOnly: true } });
      await auditDrive(tx, driveId, ownerId, 'Student login revoked');
      return { version: version + 1, username: null };
    }
    check(!student.loginId, 'This student already has a login.');
    const username = 'student_' + randomBytes(5).toString('hex');
    const user = await tx.user.create({
      data: { username, passwordHash: passwordHash!, studentOnly: true },
      select: { id: true },
    });
    await tx.student.update({ where, data: { loginId: user.id } });
    await auditDrive(tx, driveId, ownerId, 'Student login issued');
    return { version: version + 1, username, password: password! };
  });
}
