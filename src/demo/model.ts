import { schedule, sameInterview, type PriorRoster } from '../../schedule.ts';
import { compareSchedules } from '../../backend/rescheduling.ts';
import { summarize } from '../../backend/analyticsSummary.ts';
import type { CollegeAnalytics, Drive, DriveInput, LiveAction } from '../../shared.ts';
import { demo } from '../data.ts';

export const college = { id: 'sample', code: 'DEMO', name: 'Sample Institute of Technology' };

export async function propose(input: DriveInput, current?: Drive) {
  const previousSlots = new Map(current?.slots.map((s) => [s.id, s]));
  const assigned = new Map(
    current?.result.optimized.matches.map((m) => [m.student, previousSlots.get(m.slot)!]),
  );
  const status = new Map(current?.live.map((s) => [s.studentId, s]));
  const roster: PriorRoster = new Map(
    current?.students.map(({ id, name }) => [
      id,
      {
        name,
        slot: assigned.get(id) ?? null,
        locked: (status.get(id)?.phase ?? 'scheduled') !== 'scheduled',
      },
    ]),
  );

  const result = await schedule(input, false, roster);
  const slots = new Map(input.slots.map((s) => [s.id, s]));
  const names = new Map(input.students.map((s) => [s.id, s.name]));
  const drive: Drive = {
    name: input.name,
    students: input.students,
    slots: input.slots,
    result,
    id: 'sample',
    role: 'OWNER',
    owner: 'demo',
    sample: true,
    version: (current?.version ?? 0) + 1,
    updatedAt: new Date().toISOString(),
    live: result.optimized.matches.map(({ student, slot }) => {
      const old = roster.get(student);
      const previous = status.get(student);
      if (
        previous &&
        old?.slot &&
        old.name === names.get(student) &&
        sameInterview(old.slot, slots.get(slot)!)
      )
        return previous;
      return {
        studentId: student,
        liveId: crypto.randomUUID(),
        checkedIn: false,
        phase: 'scheduled',
        delay: 0,
      };
    }),
  };
  return { drive, preview: compareSchedules({ roster, interviewDate: null }, drive) };
}

export async function sampleDrive() {
  return (await propose(demo)).drive;
}

export function updateStatus(drive: Drive, id: string, action: LiveAction, minutes = 0): Drive {
  const state = drive.live.find((s) => s.liveId === id);
  if (!state) throw Error('Open the current interview first.');
  const next = { ...state, liveId: crypto.randomUUID(), delay: 0 };
  if (action === 'delay' && state.phase === 'scheduled') next.delay = minutes;
  else if (action === 'start' && state.phase === 'scheduled') next.phase = 'running';
  else if (action === 'complete' && state.phase === 'running') next.phase = 'completed';
  else if (action === 'reset') next.phase = 'scheduled';
  else throw Error('That interview status is unavailable.');
  return {
    ...drive,
    version: drive.version + 1,
    live: drive.live.map((s) => (s === state ? next : s)),
  };
}

// A completed synthetic drive gives visitors a stable comparison as they edit
// the current timetable. The full app obtains these aggregates from SQL.
const previous = summarize(
  {
    id: 'previous',
    name: 'Winter interviews',
    company: 'Cedar Labs',
    version: 1,
    fixed: false,
    interviewDate: '2026-01-12',
    applications: 26,
    shortlisted: 12,
  },
  ['Tara Jain', 'Aman Shah', 'Rohan Patel'].flatMap((mentor) =>
    [9, 10].map((hour) => ({
      driveId: 'previous',
      mentor,
      hour,
      active: 2,
      cancelled: 0,
      scheduled: 2,
      completed: 2,
      running: 0,
      greedy: hour === 9 ? 2 : 1,
      first: null,
      last: null,
    })),
  ),
);

export function report(drive: Drive): CollegeAnalytics {
  const { greedy, optimized } = drive.result;
  const phases = new Map(drive.live.map((s) => [s.studentId, s.phase]));
  const booked = new Map(optimized.matches.map((m) => [m.slot, phases.get(m.student)]));
  const firstFit = new Set(greedy.matches.map((m) => m.slot));
  const applications = drive.students.length + 9;
  const current = summarize(
    {
      id: drive.id,
      name: drive.name,
      company: 'Maple Systems',
      version: drive.version,
      fixed: false,
      interviewDate: '2026-01-19',
      applications,
      shortlisted: drive.students.length,
    },
    drive.slots.map((s) => ({
      driveId: drive.id,
      mentor: s.mentor,
      hour: Number(s.time.slice(0, 2)),
      active: Number(s.active),
      cancelled: Number(!s.active),
      scheduled: Number(booked.has(s.id)),
      completed: Number(booked.get(s.id) === 'completed'),
      running: Number(booked.get(s.id) === 'running'),
      greedy: Number(firstFit.has(s.id)),
      first: null,
      last: null,
    })),
  );
  const eligible = Math.max(36, applications);
  return { version: drive.version, roster: eligible + 4, eligible, drives: [current, previous] };
}
