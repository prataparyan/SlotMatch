import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import type { LiveAction, LiveInterview, Schedule, Timetable } from '../shared.ts';
import { sameInterview } from '../schedule.ts';
import { requireInput as check } from '../runtime.ts';
import { httpError } from './drives.ts';
import { auditDrive } from './audit.ts';

export const liveFields = { liveId: true, phase: true, checkedIn: true, delay: true } as const;

export function progress(row: {
  liveId: string;
  phase: string;
  checkedIn: boolean;
  delay: number;
}): LiveInterview {
  return {
    liveId: row.liveId,
    phase: row.phase as LiveInterview['phase'],
    checkedIn: row.checkedIn,
    delay: row.delay,
  };
}

// Roster replacements cascade through the assignment table. Read the latest
// progress under the drive lock and carry it only to the same appointment.
export async function retainProgress(
  tx: Prisma.TransactionClient,
  driveId: string,
  next: Timetable & { result: Schedule },
  lockedIds?: string[],
) {
  const saved = await tx.assignment.findMany({
    where: { driveId, strategy: 'optimized' },
    select: {
      ...liveFields,
      studentId: true,
      student: { select: { name: true } },
      slot: { select: { time: true, date: true, mentor: true, topic: true } },
    },
  });
  // A check-in or delay leaves the preview valid. Starting or resetting an
  // interview changes the matching constraints, independently of drive.version.
  if (lockedIds !== undefined) {
    const current = saved
      .filter((s) => s.phase !== 'scheduled')
      .map((s) => s.studentId)
      .sort();
    if (
      !Array.isArray(lockedIds) ||
      lockedIds.length !== current.length ||
      current.some((id, i) => lockedIds[i] !== id)
    )
      throw httpError(409, 'Interview status changed. Preview the timetable again before saving.');
  }
  const names = new Map(next.students.map((s) => [s.id, s.name]));
  const slots = new Map(next.slots.map((s) => [s.id, s]));
  const assigned = new Map(
    next.result.optimized.matches.map((m) => [m.student, slots.get(m.slot)]),
  );
  const retained = new Map<string, LiveInterview>();
  for (const old of saved) {
    const slot = assigned.get(old.studentId);
    if (slot && names.get(old.studentId) === old.student.name && sameInterview(old.slot, slot))
      retained.set(old.studentId, progress(old));
    else if (old.phase !== 'scheduled')
      throw httpError(
        409,
        'An interview is in progress or completed. Reset its status before moving or removing it.',
      );
  }
  return retained;
}

export async function changeInterview(
  db: PrismaClient,
  user: Express.Request['user'],
  liveId: string,
  { action, minutes }: { action: LiveAction; minutes?: number },
) {
  check(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(liveId), 'Invalid appointment.');
  if (user.studentOnly !== (action === 'check-in'))
    throw httpError(403, 'You cannot perform this action.');
  const stale = () =>
    httpError(409, 'This appointment changed. Check the latest status and try again.');
  return db.$transaction(async (tx) => {
    // Schedule edits lock this same row before replacing any assignments.
    const locks = await tx.$queryRaw<
      { id: string }[]
    >`SELECT d.id FROM "Drive" d JOIN "Assignment" a
      ON d.id = a."driveId" WHERE a."liveId" = ${liveId}::uuid AND a.strategy = 'optimized'
      FOR UPDATE OF d`;
    if (!locks.length) throw stale();
    const current = await tx.assignment.findFirst({
      where: { liveId, strategy: 'optimized' },
      select: {
        ...liveFields,
        driveId: true,
        studentId: true,
        student: {
          select: {
            loginId: true,
            drive: {
              select: {
                ownerId: true,
                company: { select: { collegeId: true } },
                members: {
                  where: { userId: user.id, role: 'COORDINATOR' },
                  select: { userId: true },
                },
              },
            },
          },
        },
      },
    });
    if (!current) throw stale();
    const {
      student: { drive, loginId },
      driveId,
      studentId,
    } = current;
    const collegeId = drive.company?.collegeId;
    const next = progress(current);
    next.liveId = randomUUID();
    if (user.studentOnly) {
      const mine = collegeId
        ? await tx.enrollment.count({ where: { collegeId, id: studentId, loginId: user.id } })
        : loginId === user.id;
      if (!mine) throw httpError(403, 'Check in only for your own interview.');
      check(next.phase === 'scheduled' && !next.checkedIn, 'Check-in is closed.');
      next.checkedIn = true;
    } else {
      if (drive.ownerId !== user.id && !drive.members.length)
        throw httpError(403, 'Only an owner or coordinator can update interviews.');
      switch (action) {
        case 'delay':
          check(next.phase === 'scheduled', 'Only an upcoming interview can be delayed.');
          check(
            typeof minutes === 'number' &&
              Number.isInteger(minutes) &&
              minutes >= 0 &&
              minutes <= 180,
            'Enter a delay of 0 to 180 minutes.',
          );
          next.delay = minutes;
          break;
        case 'start':
          check(next.phase === 'scheduled', 'This interview has already started.');
          next.phase = 'running';
          next.delay = 0;
          break;
        case 'complete':
          check(next.phase === 'running', 'Start the interview before marking it complete.');
          next.phase = 'completed';
          break;
        case 'reset':
          next.phase = 'scheduled';
          next.checkedIn = false;
          next.delay = 0;
          break;
        default:
          throw httpError(400, 'Unknown interview action.');
      }
    }
    const changed = await tx.assignment.updateMany({
      where: { liveId, strategy: 'optimized' },
      data: next,
    });
    if (!changed.count) throw stale();
    const labels = {
      'check-in': 'Student checked in',
      delay: 'Delay updated',
      start: 'Interview started',
      complete: 'Interview completed',
      reset: 'Interview reset',
    } as const;
    await auditDrive(
      tx,
      driveId,
      user.id,
      labels[action],
      action === 'delay' ? next.delay + ' min' : '',
    );
    return { driveId, collegeId, studentId, next };
  });
}
