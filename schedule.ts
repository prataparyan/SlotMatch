import {
  validDate,
  slotStart,
  type Timetable,
  type Schedule,
  type MatchingPlan,
  type Interview,
  type Slot,
} from './shared.ts';
import { solve, requireInput as check } from './runtime.ts';
const text = (x: unknown, n = 60) =>
  typeof x === 'string' && x.trim().length > 0 && x.length <= n && !/[\r\n\0]/.test(x);
const validTime = (x: unknown) => typeof x === 'string' && /^([01]\d|2[0-3]):(00|30)$/.test(x);
const topic = (x: string) => x.trim().toLowerCase();
export const MAX_SLOTS = 2000;
export const MAX_EDGES = 500000;
function validAvailability(t: unknown) {
  return (
    validTime(t) ||
    (typeof t === 'string' &&
      t.length === 16 &&
      t[10] === ' ' &&
      validDate(t.slice(0, 10)) &&
      validTime(t.slice(11)))
  );
}
export type PriorRoster = ReadonlyMap<string, { name: string; slot: Interview | null }>;
export function sameInterview(a: Interview, b: Interview) {
  return (
    slotStart(a) === slotStart(b) &&
    topic(a.mentor) === topic(b.mentor) &&
    topic(a.topic) === topic(b.topic)
  );
}
export async function schedule(
  { students, slots }: Timetable,
  fixed = false,
  prior?: PriorRoster,
  excludes?: (id: string, slot: Slot) => boolean,
): Promise<Schedule> {
  check(Array.isArray(students) && students.length <= 2000, 'Use up to 2,000 students.');
  check(Array.isArray(slots) && slots.length <= MAX_SLOTS, 'Use up to 2,000 slots.');
  const ids = new Set<string>(),
    used = new Set<string>(),
    free = new Map<string, number[]>();
  slots.forEach((s, i) => {
    check(
      s &&
        text(s.id) &&
        text(s.mentor) &&
        text(s.topic, 35) &&
        validTime(s.time) &&
        (s.date === undefined || s.date === '' || validDate(s.date)) &&
        typeof s.active === 'boolean',
      'Each slot needs an ID, mentor, topic, active flag and time at :00 or :30.',
    );
    check(!ids.has(s.id), 'Duplicate slot ID ' + s.id);
    ids.add(s.id);
    const key = topic(s.mentor) + '/' + slotStart(s);
    check(!used.has(key), 'Overlapping slots for ' + s.mentor + ' at ' + s.time + '.');
    used.add(key);
    if (s.active) {
      for (const start of new Set([s.time, slotStart(s)])) {
        const slot = topic(s.topic) + '/' + start;
        if (!free.has(slot)) free.set(slot, []);
        free.get(slot)!.push(i);
      }
    }
  });
  ids.clear();
  const edges: string[] = [],
    eligible: number[] = [];
  const blocked = new Set<string>();
  const reschedule = !fixed && prior && [...prior.values()].some((p) => p.slot);
  students.forEach((s, i) => {
    check(
      s &&
        text(s.id) &&
        text(s.name) &&
        text(s.topic, 35) &&
        Array.isArray(s.times) &&
        s.times.length > 0 &&
        s.times.length <= 2000 &&
        s.times.every(validAvailability),
      'Each student needs an ID, name, topic and one or more half-hour start times.',
    );
    check(!ids.has(s.id), 'Duplicate student ID ' + s.id);
    ids.add(s.id);
    const candidates = [...new Set(s.times)]
      .flatMap((time) => free.get(topic(s.topic) + '/' + time) || [])
      // Pre-allocated company sheets pair each student with the corresponding slot.
      .filter((slotIndex) => !fixed || slotIndex === i);
    const options = [...new Set(candidates)]
      .filter((v) => !excludes?.(s.id, slots[v]))
      .sort((a, b) => a - b);
    if (candidates.length && !options.length) blocked.add(s.id);
    check(
      edges.length + options.length <= MAX_EDGES,
      'Too many eligible pairs. Split your drive into smaller groups.',
    );
    eligible.push(options.length);
    const record = prior?.get(s.id);
    const old = record?.name === s.name ? record.slot : null;
    for (const v of options) {
      const pair = i + 1 + ' ' + (v + 1);
      if (!reschedule) edges.push(pair);
      else {
        // With flow size fixed, one preserved appointment outweighs every
        // time-only tie-break combined. Slot IDs may change on re-import.
        const slot = slots[v];
        const cost =
          old && sameInterview(old, slot)
            ? 0
            : students.length + 1 + Number(old?.time !== slot.time);
        edges.push(pair + ' ' + cost);
      }
    }
  });
  const input =
    [students.length, slots.length, edges.length].join(' ') + '\n' + edges.join('\n') + '\n';
  const output = (await solve(input, [reschedule ? '--reschedule' : '--compare']))
    .split(/\s+/)
    .map(Number);
  let index = 0;
  function read(): MatchingPlan {
    const n = output[index++];
    const matches = Array.from({ length: n }, () => ({
      student: students[output[index++] - 1].id,
      slot: slots[output[index++] - 1].id,
    }));
    const assigned = new Set(matches.map((x) => x.student));
    const waiting = students.flatMap<MatchingPlan['waiting'][number]>((s, i) =>
      assigned.has(s.id)
        ? []
        : [
            {
              student: s.id,
              reason: eligible[i]
                ? 'Slots full'
                : blocked.has(s.id)
                  ? 'Interview conflict'
                  : 'No compatible slot',
            },
          ],
    );
    return { matches, waiting };
  }
  return { greedy: read(), optimized: read(), edges: edges.length };
}
