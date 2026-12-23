import type { Prisma, PrismaClient } from '@prisma/client';
import { auditCollege, auditDrive, coverage } from './audit.ts';
import { placementAnalytics } from './analytics.ts';
import type { Router } from 'express';
import type { Campus, CollegeDetails, Student, Slot, SheetRow } from '../shared.ts';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { campuses, namedCampus } from '../src/collegeDirectory.ts';
import { requireInput as check } from '../runtime.ts';
import { httpError, prepareDrive, insertRoster } from './drives.ts';
import { compareSchedules, savedSchedule } from './rescheduling.ts';
import { auditCalendar, bookings, Calendar } from './calendar.ts';
import { retainProgress } from './interviews.ts';
import type { LiveChannel } from './realtime.ts';
import { validDate } from '../shared.ts';
import { clean, enrollmentId, nameKey } from './enrollment.ts';
import { applicationStatus, eligibility, slotTime } from '../src/placementFields.ts';
import {
  exampleRoster,
  exampleApplications,
  exampleSlots,
  exampleAllocations,
} from '../src/campusExample.ts';

type Tx = Prisma.TransactionClient;
interface PlacementInput {
  lockedIds?: string[];
  company: string;
  driveId?: string;
  name?: string;
  date?: string;
  version?: number;
  fixed?: boolean;
  applications: SheetRow[];
  slots?: SheetRow[];
}

const options = { timeout: 30000 };
const basics = { id: true, code: true, name: true, version: true } as const;
const stale = () => httpError(409, 'This record has changed. Reopen College and retry.');
const unavailable = () => httpError(403, 'Only this college’s owner can manage its records.');

function field(value: unknown, label: string, limit = 60) {
  const result = clean(value);
  check(
    result && result.length <= limit && !result.includes('\0'),
    'Enter ' + label + ' up to ' + limit + ' characters.',
  );
  return result;
}

function rows<T>(input: SheetRow[], convert: (row: SheetRow, id: string, line: string) => T) {
  check(
    Array.isArray(input) && input.length > 0 && input.length <= 2000,
    'Use a sheet with 1 to 2,000 rows.',
  );
  const seen = new Set();
  return input.map((row, index) => {
    const line = 'Row ' + (index + 2);
    const id = enrollmentId(row?.enrollment_id);
    check(id && id.length <= 60 && !id.includes('\0'), line + ' needs a valid enrollment ID.');
    check(!seen.has(id), line + ' repeats enrollment ID ' + id + '.');
    seen.add(id);
    return convert(row, id, line);
  });
}
function checkSheet(input: SheetRow[], code: string) {
  check(Array.isArray(input) && input.length <= 2000, 'Use a sheet with up to 2,000 rows.');
  if (!namedCampus(code) && !input.some((r) => r?.college_code !== undefined)) return;
  for (const [i, row] of input.entries()) {
    check(
      enrollmentId(row?.college_code) === code,
      'Row ' + (i + 2) + ' needs college_code ' + code + '. Use a separate file for each college.',
    );
  }
}

function roster(input: SheetRow[], code: string) {
  checkSheet(input, code);
  return rows(input, (row, id, line) => {
    const name = field(row.name, 'a student name in ' + line);
    const email = row.email === undefined ? undefined : clean(row.email) || null;
    check(
      !email || (email.length <= 254 && !email.includes('\0')),
      line + ' has an invalid email.',
    );
    const eligible = eligibility(nameKey(row.eligible));
    check(eligible !== undefined, line + ' needs Yes or No for eligible.');
    return {
      id,
      name,
      nameKey: nameKey(name),
      email,
      eligible,
    };
  });
}

async function getCollege(tx: Tx, ownerId: string, id: string): Promise<CollegeDetails> {
  const college = await tx.college.findFirst({
    where: { id, ownerId },
    select: {
      ...basics,
      breakMinutes: true,
      enrollments: { select: { id: true, name: true, email: true, eligible: true, loginId: true } },
      companies: {
        select: {
          name: true,
          drives: {
            select: {
              id: true,
              name: true,
              interviewDate: true,
              fixed: true,
              version: true,
              updatedAt: true,
              slots: { select: { date: true } },
              applications: { select: { enrollmentId: true, status: true } },
              students: {
                select: {
                  id: true,
                  assignments: {
                    where: { strategy: 'optimized' },
                    select: { slot: { select: { time: true, mentor: true, date: true } } },
                  },
                },
              },
            },
          },
        },
      },
    },
  });
  if (!college) throw unavailable();
  const { enrollments, companies, ...info } = college;
  const students = enrollments
    .map(({ loginId, ...row }) => ({ ...row, registered: !!loginId }))
    .sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
  const drives = companies
    .flatMap((c) =>
      c.drives.map(({ students, applications, slots: sessions, ...d }) => {
        const slots = new Map(students.map((s) => [s.id, s.assignments[0]?.slot]));
        return {
          ...d,
          company: c.name,
          dates: [...new Set(sessions.map((s) => s.date).filter(Boolean))].sort(),
          applications: applications.map((a) => ({
            ...a,
            slot: slots.get(a.enrollmentId) || null,
          })),
        };
      }),
    )
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  const events = drives.flatMap((d) =>
    d.applications.flatMap((a) =>
      a.slot
        ? [
            {
              id: a.enrollmentId,
              driveId: d.id,
              company: d.company,
              time: a.slot.time,
              date: a.slot.date,
            },
          ]
        : [],
    ),
  );
  const conflicts = auditCalendar(
    events,
    info.breakMinutes,
    new Map(students.map((s) => [s.id, s.name])),
  );
  return { ...info, students, drives, conflicts };
}

type CampusRef = { id: string; code: string; breakMinutes: number };
type Candidate = { id: string; name: string; eligible: boolean };
async function planPlacement(
  tx: Tx,
  ownerId: string,
  { id: collegeId, code, breakMinutes }: CampusRef,
  input: PlacementInput,
  records: Candidate[],
) {
  checkSheet(input.applications, code);
  if (input.slots !== undefined) checkSheet(input.slots, code);
  const company = field(input.company, 'a company name');
  const nameKeyValue = nameKey(company);
  const name = field(input.name || company, 'a drive name');
  const defaultDate = clean(input.date);
  check(!defaultDate || validDate(defaultDate), 'Choose a valid interview date.');
  const rowDate = (row: SheetRow) => {
    const date = clean(row.interview_date || row.date);
    check(!date || validDate(date), 'Use YYYY-MM-DD for interview_date.');
    return date || defaultDate;
  };
  const fixed = input.fixed === true;
  const students: Student[] = [],
    slots: Slot[] = [];
  const people = new Map(records.map((r) => [r.id, r]));
  const apps = rows(input.applications, (r, id, line) => {
    const person = people.get(id);
    check(person, line + ' has an unknown enrollment ID (' + id + ').');
    check(person.eligible, 'Enrollment ' + id + ' is not eligible for placements.');
    check(
      !clean(r.name) || nameKey(r.name) === nameKey(person.name),
      line + ' does not match the roster name for ' + id + '.',
    );
    const status = applicationStatus(nameKey(r.status));
    check(status, line + ' needs Applied, Shortlisted or Not shortlisted.');
    if (status === 'SHORTLISTED') {
      const topic = field(r.topic, 'an interview topic in ' + line, 35);
      if (fixed) {
        const time = slotTime(r.start_time);
        slots.push({
          id: 'fixed-' + students.length,
          date: rowDate(r),
          mentor: field(r.mentor_id, 'a mentor in ' + line),
          time,
          topic,
          active: true,
        });
        students.push({ id, name: person.name, topic, times: [time] });
      } else {
        check(
          !clean(r.mentor_id) && !clean(r.start_time),
          'Select Already allocated to preserve mentor and time assignments.',
        );
        const times = clean(r.available_times).split('|').map(slotTime).filter(Boolean);
        check(times.length, line + ' needs available_times for a shortlisted student.');
        students.push({ id, name: person.name, topic, times });
      }
    } else
      check(
        !clean(r.mentor_id) && !clean(r.start_time),
        line + ' has an allocation without a shortlist.',
      );
    return { collegeId, enrollmentId: id, status };
  });
  if (!fixed) {
    check(Array.isArray(input.slots) && input.slots.length <= 2000, 'Provide up to 2,000 slots.');
    for (const r of input.slots)
      slots.push({
        id: clean(r?.slot_id),
        date: rowDate(r),
        mentor: clean(r?.mentor_id),
        time: slotTime(r?.start_time),
        topic: clean(r?.topic),
        active: !['0', 'false', 'no'].includes(nameKey(r?.active)),
      });
  }
  let previous = null;
  if (input.driveId !== undefined) {
    check(
      typeof input.driveId === 'string' &&
        /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.driveId) &&
        Number.isSafeInteger(input.version),
      'Choose an existing drive.',
    );
    previous = await savedSchedule(tx, {
      id: input.driveId,
      ownerId,
      version: input.version,
      company: { collegeId, nameKey: nameKeyValue },
    });
    if (!previous) throw stale();
  }
  const interviewDate =
    defaultDate ||
    (input.date === undefined && previous?.interviewDate) ||
    slots
      .map((s) => s.date)
      .filter(Boolean)
      .sort()[0] ||
    null;
  for (const slot of slots) {
    if (!slot.date && input.date === undefined && previous?.interviewDate)
      slot.date = previous.interviewDate;
    check(
      slot.date || (previous && !previous.interviewDate && !interviewDate),
      'Choose an interview date or include interview_date on every slot or fixed allocation.',
    );
  }
  const calendar = new Calendar(await bookings(tx, collegeId, input.driveId), breakMinutes);
  const prepared = await prepareDrive({ name, students, slots }, fixed, previous?.roster, calendar);
  const data = { name, interviewDate, fixed, edges: prepared.result.edges };
  return { company, nameKeyValue, apps, previous, prepared, data };
}

async function placement(
  tx: Tx,
  ownerId: string,
  college: CampusRef,
  input: PlacementInput,
  records: Candidate[],
) {
  const collegeId = college.id;
  const { company, nameKeyValue, apps, prepared, data } = await planPlacement(
    tx,
    ownerId,
    college,
    input,
    records,
  );
  if (prepared.calendar?.blocked) {
    const first = prepared.calendar.conflicts![0];
    throw httpError(
      409,
      'Interview conflict for enrollment ' +
        first.id +
        ' with ' +
        first.company +
        ' at ' +
        first.booked +
        '. Correct the fixed allocation before saving.',
    );
  }
  let id: string;
  let progress;
  if (input.driveId !== undefined) {
    id = input.driveId;
    const changed = await tx.drive.updateMany({
      where: { id, ownerId, version: input.version, company: { collegeId, nameKey: nameKeyValue } },
      data: { ...data, version: { increment: 1 } },
    });
    if (!changed.count) throw stale();
    progress = await retainProgress(tx, id, prepared, input.lockedIds);
    await tx.application.deleteMany({ where: { driveId: id } });
    await tx.student.deleteMany({ where: { driveId: id } });
    await tx.mentor.deleteMany({ where: { driveId: id } });
  } else {
    const employer = await tx.company.upsert({
      where: { collegeId_nameKey: { collegeId, nameKey: nameKeyValue } },
      create: { collegeId, name: company, nameKey: nameKeyValue },
      update: {},
    });
    const drive = await tx.drive.create({ data: { ...data, companyId: employer.id, ownerId } });
    id = drive.id;
  }
  await tx.application.createMany({ data: apps.map((a) => ({ ...a, driveId: id })) });
  await insertRoster(tx, id, prepared, undefined, progress);
  await auditDrive(
    tx,
    id,
    ownerId,
    input.driveId ? 'Company sheet updated' : 'Company drive created',
    company + ' · ' + coverage(prepared),
  );
  return id;
}

// Serialize edits to a college's sheets. Concurrent claims update only the login field.
async function lockCollege(tx: Tx, id: string, ownerId: string, version: number) {
  check(Number.isSafeInteger(version) && version > 0, 'College version required.');
  const [college] = await tx.college.updateManyAndReturn({
    where: { id, ownerId, version },
    data: { version: { increment: 1 } },
    select: { id: true, code: true, breakMinutes: true },
  });
  if (!college) {
    if (!(await tx.college.count({ where: { id, ownerId } }))) throw unavailable();
    throw stale();
  }
  return college;
}

async function importRoster(
  tx: Tx,
  id: string,
  ownerId: string,
  input: { version: number; rows: SheetRow[] },
) {
  const college = await lockCollege(tx, id, ownerId, input.version);
  const incoming = roster(input.rows, college.code);
  const existing = await tx.enrollment.findMany({
    where: { collegeId: id },
    select: {
      id: true,
      nameKey: true,
      email: true,
      eligible: true,
      _count: { select: { applications: true } },
    },
  });
  const people = new Map(existing.map((row) => [row.id, row]));
  const additions = [];
  for (const row of incoming) {
    const old = people.get(row.id);
    if (!old) {
      additions.push({ ...row, collegeId: id });
      continue;
    }
    check(
      old.nameKey === row.nameKey,
      'Name mismatch for enrollment ' + row.id + '. Existing identities cannot be replaced.',
    );
    check(
      row.eligible || !old._count.applications,
      'Remove existing applications before marking ' + row.id + ' ineligible.',
    );
    if ((row.email !== undefined && old.email !== row.email) || old.eligible !== row.eligible)
      await tx.enrollment.update({
        where: { collegeId_id: { collegeId: id, id: row.id } },
        data: { email: row.email, eligible: row.eligible },
      });
  }
  if (additions.length) await tx.enrollment.createMany({ data: additions });
  await auditCollege(
    tx,
    id,
    'Roster imported',
    incoming.length + ' rows · ' + additions.length + ' added',
  );
}

export async function insertCollege(
  tx: Tx,
  ownerId: string,
  { code, name, rows }: Campus & { rows: SheetRow[] },
  drives: PlacementInput[],
) {
  const records = roster(rows, code);
  const college = await tx.college.create({ data: { ownerId, name, code } });
  await tx.enrollment.createMany({ data: records.map((r) => ({ ...r, collegeId: college.id })) });
  await auditCollege(tx, college.id, 'College created', records.length + ' students');
  for (const input of drives) await placement(tx, ownerId, college, input, records);
  return college.id;
}

export function installColleges(app: Router, db: PrismaClient, live: LiveChannel) {
  app.get('/api/campuses', async (req, res) =>
    res.json(
      await db.college.findMany({
        where: { ownerId: req.user.id },
        select: basics,
        orderBy: { name: 'asc' },
      }),
    ),
  );
  app.get('/api/campuses/:id', async (req, res) =>
    res.json(await getCollege(db, req.user.id, req.params.id)),
  );
  app.get('/api/campuses/:id/analytics', async (req, res) =>
    res.json(await placementAnalytics(db, req.user.id, req.params.id)),
  );
  app.get('/api/campuses/:id/examples/:kind', async (req, res) => {
    const college = await db.college.findFirst({
      where: { id: req.params.id, ownerId: req.user.id },
      select: { code: true },
    });
    const campus = namedCampus(college?.code);
    if (!campus) throw unavailable();
    const file =
      req.params.kind === 'students'
        ? 'Students.xlsx'
        : req.params.kind === 'slots'
          ? 'Slots.csv'
          : null;
    check(file, 'Choose students or slots.');
    res.download(
      fileURLToPath(new URL('../examples/colleges/' + campus.code + '-' + file, import.meta.url)),
    );
  });
  app.post('/api/campuses', async (req, res) => {
    const input = req.body || {},
      ownerId = req.user.id,
      demo = input.demo === true;
    const code = demo
      ? 'DEMO-' + randomBytes(3).toString('hex').toUpperCase()
      : enrollmentId(input.code);
    check(
      /^[A-Z0-9_-]{2,24}$/.test(code),
      'Choose a college code with 2–24 letters, numbers, underscores or hyphens.',
    );
    const name = demo ? 'Demo College' : field(input.name, 'a college name', 80);
    check(
      !namedCampus(code) && !campuses.some((c) => nameKey(c.name) === nameKey(name)),
      'This college is managed separately. Select it from the college list.',
    );
    const drives = demo
      ? [
          {
            company: 'Company A',
            date: '2027-01-12',
            applications: exampleApplications,
            slots: exampleSlots,
          },
          {
            company: 'Company B',
            date: '2027-01-12',
            fixed: true,
            applications: exampleAllocations,
          },
        ]
      : [];
    try {
      const college = await db.$transaction(async (tx) => {
        const id = await insertCollege(
          tx,
          ownerId,
          { name, code, rows: demo ? exampleRoster : input.rows },
          drives,
        );
        return getCollege(tx, ownerId, id);
      }, options);
      res.status(201).json(college);
    } catch (e) {
      if (e instanceof Error && 'code' in e && e.code === 'P2002')
        throw httpError(409, 'This college code is already in use.');
      throw e;
    }
  });
  app.put('/api/campuses/:id/roster', async (req, res) => {
    const { id } = req.params,
      owner = req.user.id;
    res.json(
      await db.$transaction(async (tx) => {
        await importRoster(tx, id, owner, req.body || {});
        return getCollege(tx, owner, id);
      }, options),
    );
    live.publish({ collegeId: id, staff: [owner] });
  });
  app.put('/api/campuses/:id/break', async (req, res) => {
    const { id } = req.params,
      owner = req.user.id;
    const { version, breakMinutes } = req.body ?? {};
    check(
      Number.isInteger(breakMinutes) && breakMinutes >= 0 && breakMinutes <= 180,
      'Set a break of 0 to 180 minutes.',
    );
    const result = await db.$transaction(async (tx) => {
      const previous = await lockCollege(tx, id, owner, version);
      if (breakMinutes > previous.breakMinutes) {
        const events = await bookings(tx, id);
        const conflicts = auditCalendar(events, breakMinutes, new Map());
        if (conflicts.length) {
          const hit = conflicts[0];
          throw httpError(
            400,
            'Break not saved. Enrollment ' +
              hit.id +
              ' has ' +
              hit.company +
              ' at ' +
              hit.booked +
              ' and ' +
              hit.drive +
              ' at ' +
              hit.requested +
              '. Adjust the schedule first.',
          );
        }
      }
      await tx.college.update({ where: { id }, data: { breakMinutes } });
      await auditCollege(
        tx,
        id,
        'Minimum break changed',
        previous.breakMinutes + ' → ' + breakMinutes + ' min',
      );
      return getCollege(tx, owner, id);
    }, options);
    res.json(result);
  });
  app.post('/api/campuses/:id/placements/preview', async (req, res) => {
    const { id } = req.params,
      ownerId = req.user.id,
      input = req.body || {};
    const college = await db.college.findFirst({
      where: { id, ownerId },
      select: {
        id: true,
        code: true,
        version: true,
        breakMinutes: true,
        enrollments: { select: { id: true, name: true, eligible: true } },
      },
    });
    if (!college) throw unavailable();
    if (college.version !== input.collegeVersion) throw stale();
    const { previous, prepared, data } = await planPlacement(
      db,
      ownerId,
      college,
      input,
      college.enrollments,
    );
    res.json(
      compareSchedules(
        previous ?? { roster: new Map(), interviewDate: data.interviewDate },
        prepared,
        data.interviewDate,
      ),
    );
  });
  app.post('/api/campuses/:id/placements', async (req, res) => {
    const { id } = req.params,
      owner = req.user.id,
      input = req.body || {};
    const saved = await db.$transaction(async (tx) => {
      const college = await lockCollege(tx, id, owner, input.collegeVersion);
      const people = await tx.enrollment.findMany({
        where: { collegeId: id },
        select: { id: true, name: true, eligible: true },
      });
      const driveId = await placement(tx, owner, college, input, people);
      return { driveId, college: await getCollege(tx, owner, id) };
    }, options);
    live.publish({ collegeId: id, driveId: saved.driveId });
    res.json(saved);
  });
}
