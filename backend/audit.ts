import type { Prisma, PrismaClient } from '@prisma/client';
import type { AuditPage } from '../shared.ts';
import { requireInput as check } from '../runtime.ts';

type Tx = Prisma.TransactionClient;
type DriveAction =
  | 'Drive created'
  | 'Schedule saved'
  | 'Drive deleted'
  | 'Access changed'
  | 'Student login issued'
  | 'Student login revoked'
  | 'Company drive created'
  | 'Company sheet updated'
  | 'Student checked in'
  | 'Delay updated'
  | 'Interview started'
  | 'Interview completed'
  | 'Interview reset';

// Resolve ownership and the actor inside the writer's transaction. Only pass
// server-built descriptions, never a submitted sheet, password or session.
export async function auditDrive(
  tx: Tx,
  driveId: string,
  actorId: string,
  action: DriveAction,
  detail = '',
) {
  const drive = await tx.drive.findUnique({
    where: { id: driveId },
    select: {
      ownerId: true,
      version: true,
      name: true,
      company: { select: { collegeId: true } },
    },
  });
  if (!drive)
    throw Object.assign(Error('Drive changed. Reload the latest version.'), { status: 409 });
  const user = await tx.user.findUniqueOrThrow({
    where: { id: actorId },
    select: { username: true, studentOnly: true },
  });
  await tx.auditEvent.create({
    data: {
      ownerId: drive.ownerId,
      actorId,
      actor: user.studentOnly ? 'Student' : user.username,
      driveId,
      collegeId: drive.company?.collegeId,
      target: drive.name,
      action,
      version: drive.version,
      detail,
    },
  });
}

export async function auditCollege(
  tx: Tx,
  collegeId: string,
  action: 'College created' | 'Roster imported' | 'Minimum break changed',
  detail: string,
) {
  const { ownerId, owner, name, version } = await tx.college.findUniqueOrThrow({
    where: { id: collegeId },
    select: { ownerId: true, owner: { select: { username: true } }, name: true, version: true },
  });
  await tx.auditEvent.create({
    data: {
      collegeId,
      ownerId,
      actorId: ownerId,
      actor: owner.username,
      target: name,
      action,
      version,
      detail,
    },
  });
}

export function coverage(plan: {
  students: unknown[];
  result: { optimized: { matches: unknown[] } };
}) {
  return plan.result.optimized.matches.length + ' of ' + plan.students.length + ' scheduled';
}

export async function auditPage(
  db: PrismaClient,
  ownerId: string,
  cursor: unknown,
): Promise<AuditPage> {
  const limit = 20;
  if (cursor !== undefined) {
    check(
      typeof cursor === 'string' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(cursor),
      'Invalid activity cursor.',
    );
    const anchor = await db.auditEvent.findFirst({
      where: { id: cursor, ownerId },
      select: { id: true },
    });
    check(anchor, 'Invalid activity cursor.');
  }
  const rows = await db.auditEvent.findMany({
    where: { ownerId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    ...(typeof cursor === 'string' && { cursor: { id: cursor }, skip: 1 }),
    select: {
      id: true,
      actor: true,
      driveId: true,
      collegeId: true,
      action: true,
      detail: true,
      target: true,
      version: true,
      createdAt: true,
    },
  });
  const events = rows.slice(0, limit).map((e) => ({ ...e, createdAt: e.createdAt.toISOString() }));
  return { events, nextCursor: rows.length > limit ? events.at(-1)!.id : null };
}
