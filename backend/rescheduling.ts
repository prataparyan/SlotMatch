import type { Prisma } from '@prisma/client';
import type { Interview, Schedule, SchedulePreview, Timetable } from '../shared.ts';
import { sameInterview, type PriorRoster } from '../schedule.ts';

// Only the saved optimized plan is published to students. A preview must never
// use a browser-provided plan, even when an organizer is viewing Greedy.
export async function savedSchedule(tx: Prisma.TransactionClient, where: Prisma.DriveWhereInput) {
  const drive = await tx.drive.findFirst({
    where,
    relationLoadStrategy: 'join',
    select: {
      version: true,
      fixed: true,
      companyId: true,
      interviewDate: true,
      students: {
        orderBy: { position: 'asc' },
        select: {
          id: true,
          name: true,
          assignments: {
            where: { strategy: 'optimized' },
            select: { slot: { select: { mentor: true, time: true, topic: true } } },
          },
        },
      },
    },
  });
  if (!drive) return null;
  const { students, ...info } = drive;
  const roster: PriorRoster = new Map(
    students.map(({ id, name, assignments }) => [id, { name, slot: assignments[0]?.slot ?? null }]),
  );
  return { ...info, roster };
}

export function compareSchedules(
  previous: { roster: PriorRoster; interviewDate: string | null },
  proposed: Timetable & { result: Schedule },
  date = previous.interviewDate,
): SchedulePreview {
  const { roster, interviewDate: previousDate } = previous;
  const { matches, waiting } = proposed.result.optimized;
  const slots = new Map(
    proposed.slots.map(({ id, mentor, time, topic }) => [id, { mentor, time, topic }]),
  );
  const assigned = new Map<string, Interview>(
    matches.map(({ student, slot }) => [student, slots.get(slot)!]),
  );
  const changes: SchedulePreview['changes'] = [];
  const names = new Map(proposed.students.map((s) => [s.id, s.name]));
  let before = 0,
    unchanged = 0;
  for (const [id, { name, slot }] of roster) {
    if (slot) before++;
    if (names.get(id) !== name)
      changes.push({ id, name, from: slot ?? 'waitlisted', to: 'absent' });
  }
  for (const { id, name } of proposed.students) {
    const old = roster.get(id);
    const from = old?.name === name ? (old.slot ?? 'waitlisted') : 'absent';
    const to = assigned.get(id) ?? 'waitlisted';
    if (from === 'waitlisted' && to === 'waitlisted') continue;
    if (
      typeof from !== 'string' &&
      typeof to !== 'string' &&
      date === previousDate &&
      sameInterview(from, to)
    )
      unchanged++;
    else changes.push({ id, name, from, to });
  }
  return {
    before,
    after: matches.length,
    waiting: waiting.length,
    unchanged,
    previousDate,
    date,
    changes,
  };
}
