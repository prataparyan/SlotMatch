import type { Prisma } from '@prisma/client';
import {
  slotStart,
  type Appointment,
  type ExistingConflict,
  type ScheduleConflict,
  type Schedule,
  type Timetable,
  type Slot,
} from '../shared.ts';

type Start = Pick<Appointment, 'date' | 'time'>;
export type Booking = Start & { id: string; driveId: string; company: string };
type Event = Booking & { minute: number };
const DAY = 1440;
const DURATION = 30;
// These are campus wall-clock minutes. UTC date arithmetic keeps server time
// zones out of the calculation, including breaks that cross midnight.
function startMinutes({ date, time }: Start) {
  return (
    (date ? Date.parse(date) / 60000 : 0) + Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
  );
}
function distance(a: Start, b: Start) {
  const diff = Math.abs(startMinutes(a) - startMinutes(b));
  if (a.date && b.date) return diff;
  // Legacy undated bookings could occur on any day.
  return Math.min(diff % DAY, DAY - (diff % DAY));
}

function nearby(events: Event[], start: number, gap: number) {
  let lo = 0,
    hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (events[mid].minute <= start - gap) lo = mid + 1;
    else hi = mid;
  }
  return lo < events.length && events[lo].minute < start + gap ? events[lo] : undefined;
}

export class Calendar {
  private days = new Map<string, Event[]>();
  private floating = new Map<string, Event[]>();
  private blocked = new Map<string, { requested: Slot; busy: Booking }>();
  readonly breakMinutes: number;
  constructor(bookings: Booking[], breakMinutes: number) {
    this.breakMinutes = breakMinutes;
    for (const b of bookings) {
      const index = b.date ? this.days : this.floating;
      if (!index.has(b.id)) index.set(b.id, []);
      index.get(b.id)!.push({ ...b, minute: startMinutes(b) });
    }
    for (const group of this.days.values()) group.sort((a, b) => a.minute - b.minute);
  }

  conflict(id: string, slot: Start) {
    const gap = DURATION + this.breakMinutes;
    const bookings = this.days.get(id);
    const match =
      bookings &&
      (slot.date
        ? nearby(bookings, startMinutes(slot), gap)
        : bookings.find((b) => distance(b, slot) < gap));
    return match ?? this.floating.get(id)?.find((b) => distance(b, slot) < gap);
  }

  // One representative clash per affected student keeps previews bounded.
  excludes = (id: string, slot: Slot) => {
    const busy = this.conflict(id, slot);
    if (!busy) return false;
    if (!this.blocked.has(id)) this.blocked.set(id, { requested: slot, busy });
    return true;
  };

  private suggest(id: string, requested: Start) {
    // A suggestion is a calendar opening, never a confirmed interview.
    const at = Number(requested.time.slice(0, 2)) * 2 + Number(requested.time.slice(3)) / 30;
    for (let delta = 1; delta < 48; delta++) {
      for (const i of [at + delta, at - delta]) {
        if (i < 0 || i >= 48) continue;
        const time = String(i >> 1).padStart(2, '0') + (i % 2 ? ':30' : ':00');
        const start = { date: requested.date, time };
        if (!this.conflict(id, start)) return slotStart(start);
      }
    }
  }

  describe(
    id: string,
    name: string,
    requested: Start,
    busy: Booking,
    alternative?: Start,
  ): ScheduleConflict {
    return {
      id,
      name,
      company: busy.company,
      booked: slotStart(busy),
      requested: slotStart(requested),
      reason: distance(requested, busy) < DURATION ? 'Overlap' : 'Break',
      ...(alternative
        ? { alternative: slotStart(alternative) }
        : { suggested: this.suggest(id, requested) }),
    };
  }

  report({ students, slots }: Timetable, result: Schedule) {
    const bySlot = new Map(slots.map((s) => [s.id, s]));
    const assigned = new Map(result.optimized.matches.map((m) => [m.student, bySlot.get(m.slot)]));
    const conflicts: ScheduleConflict[] = [];
    for (const s of students) {
      const hit = this.blocked.get(s.id);
      if (hit)
        conflicts.push(this.describe(s.id, s.name, hit.requested, hit.busy, assigned.get(s.id)));
    }
    return conflicts;
  }
}

// Only the optimized schedule is published. Ignore the drive being replaced.
export async function bookings(
  tx: Prisma.TransactionClient,
  collegeId: string,
  except?: string,
  viewerId?: string,
): Promise<Booking[]> {
  const rows = await tx.assignment.findMany({
    where: {
      strategy: 'optimized',
      ...(except && { driveId: { not: except } }),
      student: { drive: { company: { collegeId } } },
    },
    select: {
      studentId: true,
      driveId: true,
      slot: { select: { date: true, time: true } },
      student: {
        select: { drive: { select: { ownerId: true, company: { select: { name: true } } } } },
      },
    },
  });
  return rows.map(({ studentId, driveId, slot, student: { drive } }) => ({
    id: studentId,
    driveId,
    ...slot,
    company: viewerId && drive.ownerId !== viewerId ? 'Another interview' : drive.company!.name,
  }));
}

// Sweep adjacent bookings for existing schedules and proposed break rules.
export function auditCalendar(
  rows: Booking[],
  minutes: number,
  names: Map<string, string>,
): ExistingConflict[] {
  const groups = new Map<string, Booking[]>();
  for (const b of rows) {
    if (!groups.has(b.id)) groups.set(b.id, []);
    groups.get(b.id)!.push(b);
  }
  const conflicts: ExistingConflict[] = [];
  const calendar = new Calendar(rows, minutes);
  for (const [id, sessions] of groups) {
    sessions.sort((a, b) => startMinutes(a) - startMinutes(b));
    const dated = sessions.filter((s) => s.date);
    const floating = sessions.filter((s) => !s.date);
    function record(a: Booking, b: Booking) {
      if (distance(a, b) >= DURATION + minutes) return;
      conflicts.push({
        ...calendar.describe(id, names.get(id) ?? id, b, a),
        driveId: b.driveId,
        otherDriveId: a.driveId,
        drive: b.company,
      });
    }
    for (let i = 0; i < dated.length; i++)
      for (
        let j = i + 1;
        j < dated.length && distance(dated[i], dated[j]) < DURATION + minutes;
        j++
      )
        record(dated[i], dated[j]);
    for (let i = 0; i < floating.length; i++) {
      for (let j = i + 1; j < floating.length; j++) record(floating[i], floating[j]);
      for (const b of dated) record(floating[i], b);
    }
  }
  return conflicts;
}
