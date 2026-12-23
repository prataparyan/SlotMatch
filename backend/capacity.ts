import { MAX_EDGES, MAX_SLOTS, schedule, type PriorRoster } from '../schedule.ts';
import {
  slotStart,
  type CapacityPlan,
  type Drive,
  type ExtraSlot,
  type MatchingPlan,
  type Student,
} from '../shared.ts';
import type { Calendar } from './calendar.ts';

const topicKey = (topic: string) => topic.trim().toLowerCase();
const protectedStudents = (drive: Drive) =>
  new Set(drive.live?.filter((s) => s.phase !== 'scheduled').map((s) => s.studentId));

// Follow alternating paths from the waitlist through eligible occupied slots
// and back to their assigned students. A free slot here would be an augmenting
// path, impossible in the current maximum matching. The reached students and
// slots therefore give a concrete shortage for each topic.
function shortages(
  drive: Drive,
  matches: MatchingPlan['matches'],
  roots: Student[],
  calendar?: Calendar,
) {
  const people = new Map(drive.students.map((s) => [s.id, s]));
  const slots = new Map(drive.slots.map((s) => [s.id, s]));
  const byStart = new Map<string, { student: Student; slot: Drive['slots'][number] }[]>();
  const locked = protectedStudents(drive);
  for (const match of matches) {
    if (locked.has(match.student)) continue;
    const slot = slots.get(match.slot)!;
    for (const start of new Set([slot.time, slotStart(slot)])) {
      const key = topicKey(slot.topic) + '/' + start;
      if (!byStart.has(key)) byStart.set(key, []);
      byStart.get(key)!.push({ student: people.get(match.student)!, slot });
    }
  }
  const groups = new Map<
    string,
    { topic: string; students: number; slots: number; starts: Set<string> }
  >();
  const queue = [...roots];
  const seen = new Set<string>();
  for (let i = 0; i < queue.length; i++) {
    const student = queue[i];
    const topic = topicKey(student.topic);
    if (!groups.has(topic))
      groups.set(topic, { topic: student.topic, students: 0, slots: 0, starts: new Set() });
    const group = groups.get(topic)!;
    group.students++;
    for (const time of new Set(student.times)) {
      for (const next of byStart.get(topic + '/' + time) ?? []) {
        if (seen.has(next.slot.id) || calendar?.conflict(student.id, next.slot)) continue;
        seen.add(next.slot.id);
        group.slots++;
        group.starts.add(slotStart(next.slot));
        queue.push(next.student);
      }
    }
  }
  return [...groups.values()].map((group) => ({ ...group, starts: [...group.starts].sort() }));
}

// A different company may have released a slot since this drive was saved.
// Count those matches before attributing any improvement to extra staffing.
async function currentMatches(drive: Drive, calendar?: Calendar) {
  if (!calendar) return drive.result;
  const slots = new Map(drive.slots.map((s) => [s.id, s]));
  const assigned = new Map(
    drive.result.optimized.matches.map((m) => [m.student, slots.get(m.slot)]),
  );
  const locked = protectedStudents(drive);
  const prior: PriorRoster = new Map(
    drive.students.map(({ id, name }) => [
      id,
      { name, slot: assigned.get(id) ?? null, locked: locked.has(id) },
    ]),
  );
  return schedule(drive, false, prior, (id, s) => !!calendar.conflict(id, s));
}

// Examine drive days lazily. Daily and date-specific times can overlap.
function* openings(student: Student, days: string[], calendar?: Calendar) {
  const daily = new Set<string>();
  const specific = new Map<string, Set<string>>();
  for (const t of student.times) {
    if (t.length === 5) daily.add(t);
    else {
      const date = t.slice(0, 10);
      if (!specific.has(date)) specific.set(date, new Set());
      specific.get(date)!.add(t.slice(-5));
    }
  }
  for (const date of days.length ? days : ['']) {
    const times = new Set([...daily, ...(specific.get(date) ?? [])]);
    for (const time of [...times].sort()) {
      const slot = { topic: student.topic, time, ...(date && { date }) };
      if (!calendar?.conflict(student.id, slot)) yield slot;
    }
  }
}

export async function recommendCapacity(
  drive: Drive,
  calendar?: Calendar,
  calendarVersion?: number,
): Promise<CapacityPlan> {
  const result = await currentMatches(drive, calendar);
  const days = [...new Set(drive.slots.flatMap((s) => (s.date ? [s.date] : [])))].sort();
  if (!days.length && drive.interviewDate) days.push(drive.interviewDate);
  const waiting = new Set(result.optimized.waiting.map((w) => w.student));
  const suggestions: ExtraSlot[] = [];
  const roots: Student[] = [];
  const parallel = new Map<string, number>();
  let edges = result.edges,
    unavailable = 0,
    limited = 0;
  const addedEdges = new Map<string, number>();
  const roster = drive.students.map((s) => ({
    id: s.id,
    topic: topicKey(s.topic),
    times: new Set(s.times),
  }));

  // A new slot can have many eligible students even though it adds one seat.
  // Cache its edge count so every recommended bundle fits the native solver.
  function cost(key: string, slot: ExtraSlot) {
    if (!addedEdges.has(key)) {
      const start = slotStart(slot),
        topic = topicKey(slot.topic);
      const count = roster.filter(
        (s) =>
          s.topic === topic &&
          (s.times.has(slot.time) || s.times.has(start)) &&
          !calendar?.conflict(s.id, slot),
      ).length;
      addedEdges.set(key, count);
    }
    return addedEdges.get(key)!;
  }

  // Starting from a maximum matching, one more slot can add at most one match.
  // Pair each suggestion with a distinct unmatched student who can use it
  // directly. This witnesses the full gain for ANY subset of these additions.
  const pending = drive.students
    .filter((s) => waiting.has(s.id))
    .sort((a, b) => a.times.length - b.times.length);
  for (const student of pending) {
    if (drive.slots.length + suggestions.length >= MAX_SLOTS || edges >= MAX_EDGES) {
      limited++;
      continue;
    }
    let best: { slot: ExtraSlot; key: string; load: number; edges: number } | undefined;
    let hasOpening = false;
    for (const slot of openings(student, days, calendar)) {
      hasOpening = true;
      const key = topicKey(slot.topic) + '/' + slotStart(slot);
      const load = parallel.get(key) ?? 0;
      if (best && best.load <= load) continue;
      const extra = cost(key, slot);
      if (edges + extra > MAX_EDGES) continue;
      best = { slot, key, load, edges: extra };
      // Prefer spreading demand so one interviewer can cover consecutive starts.
      if (!load) break;
    }
    if (!best) {
      if (hasOpening) limited++;
      else unavailable++;
      continue;
    }
    edges += best.edges;
    parallel.set(best.key, best.load + 1);
    suggestions.push(best.slot);
    roots.push(student);
  }
  suggestions.sort(
    (a, b) => slotStart(a).localeCompare(slotStart(b)) || a.topic.localeCompare(b.topic),
  );
  return {
    version: drive.version,
    calendarVersion,
    days,
    baseline: result.optimized.matches.length,
    suggestions,
    bottlenecks: shortages(drive, result.optimized.matches, roots, calendar),
    unavailable,
    limited,
  };
}
