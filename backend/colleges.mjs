import { randomBytes } from 'node:crypto';
import { requireInput as check } from '../runtime.mjs';
import { httpError, prepareDrive, insertRoster } from './drives.mjs';
import { clean, enrollmentId, nameKey } from './enrollment.mjs';
import {
  exampleRoster,
  exampleApplications,
  exampleSlots,
  exampleAllocations,
} from '../src/campusExample.js';

const options = { timeout: 30000 };
const basics = { id: true, code: true, name: true, version: true };
const stale = () => httpError(409, 'This record has changed. Reopen College and retry.');
const unavailable = () => httpError(403, 'Only this college’s owner can manage its records.');

function field(value, label, limit = 60) {
  const result = clean(value);
  check(
    result && result.length <= limit && !result.includes('\0'),
    'Enter ' + label + ' up to ' + limit + ' characters.',
  );
  return result;
}

function rows(input, convert) {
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
function roster(input) {
  return rows(input, (row, id, line) => {
    const name = field(row.name, 'a student name in ' + line);
    const email = row.email === undefined ? undefined : clean(row.email) || null;
    check(
      !email || (email.length <= 254 && !email.includes('\0')),
      line + ' has an invalid email.',
    );
    const flag = nameKey(row.eligible);
    check(
      ['yes', 'no', '1', '0', 'true', 'false', 'eligible', 'ineligible'].includes(flag),
      line + ' needs Yes or No for eligible.',
    );
    return {
      id,
      name,
      nameKey: nameKey(name),
      email,
      eligible: ['yes', '1', 'true', 'eligible'].includes(flag),
    };
  });
}

async function getCollege(tx, ownerId, id) {
  const college = await tx.college.findFirst({
    where: { id, ownerId },
    select: {
      ...basics,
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
              applications: { select: { enrollmentId: true, status: true } },
              students: {
                select: {
                  id: true,
                  assignments: {
                    where: { strategy: 'optimized' },
                    select: { slot: { select: { time: true, mentor: true } } },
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
      c.drives.map(({ students, applications, ...d }) => {
        const slots = new Map(students.map((s) => [s.id, s.assignments[0]?.slot]));
        return {
          ...d,
          company: c.name,
          applications: applications.map((a) => ({
            ...a,
            slot: slots.get(a.enrollmentId) || null,
          })),
        };
      }),
    )
    .sort((a, b) => b.updatedAt - a.updatedAt);
  return { ...info, students, drives };
}

const statusMap = new Map([
  ['applied', 'APPLIED'],
  ['under review', 'APPLIED'],
  ['shortlisted', 'SHORTLISTED'],
  ['scheduled', 'SHORTLISTED'],
  ['not shortlisted', 'REJECTED'],
  ['rejected', 'REJECTED'],
]);
const slotTime = (value) => {
  const time = clean(value);
  return /^\d:\d\d$/.test(time) ? '0' + time : time;
};

async function placement(tx, ownerId, collegeId, input, records) {
  const company = field(input.company, 'a company name');
  const nameKeyValue = nameKey(company);
  const name = field(input.name || company, 'a drive name');
  const interviewDate = clean(input.date) || null;
  if (interviewDate) {
    const time = Date.parse(interviewDate);
    check(
      /^\d{4}-\d\d-\d\d$/.test(interviewDate) &&
        Number.isFinite(time) &&
        new Date(time).toISOString().slice(0, 10) === interviewDate,
      'Choose a valid interview date.',
    );
  }
  const fixed = input.fixed === true;
  const students = [],
    slots = [];
  const people = new Map(records.map((r) => [r.id, r]));
  const apps = rows(input.applications, (r, id, line) => {
    const person = people.get(id);
    check(person, line + ' has an unknown enrollment ID (' + id + ').');
    check(person.eligible, 'Enrollment ' + id + ' is not eligible for placements.');
    check(
      !clean(r.name) || nameKey(r.name) === nameKey(person.name),
      line + ' does not match the roster name for ' + id + '.',
    );
    const status = statusMap.get(nameKey(r.status).replaceAll('_', ' ') || 'shortlisted');
    check(status, line + ' needs Applied, Shortlisted or Not shortlisted.');
    if (status === 'SHORTLISTED') {
      const topic = field(r.topic, 'an interview topic in ' + line, 35);
      if (fixed) {
        const time = slotTime(r.start_time);
        slots.push({
          id: 'fixed-' + students.length,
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
        mentor: clean(r?.mentor_id),
        time: slotTime(r?.start_time),
        topic: clean(r?.topic),
        active: !['0', 'false', 'no'].includes(nameKey(r?.active)),
      });
  }
  const prepared = await prepareDrive({ name, students, slots }, fixed);
  const data = { name, interviewDate, fixed, edges: prepared.result.edges };
  let id;
  if (input.driveId !== undefined) {
    check(
      typeof input.driveId === 'string' &&
        /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.driveId) &&
        Number.isSafeInteger(input.version),
      'Choose an existing drive.',
    );
    id = input.driveId;
    const changed = await tx.drive.updateMany({
      where: { id, ownerId, version: input.version, company: { collegeId, nameKey: nameKeyValue } },
      data: { ...data, version: { increment: 1 } },
    });
    if (!changed.count) throw stale();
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
  await insertRoster(tx, id, prepared);
  return id;
}

// Serialize edits to a college's sheets. Concurrent claims update only the login field.
async function lockCollege(tx, id, ownerId, version) {
  check(Number.isSafeInteger(version) && version > 0, 'College version required.');
  const change = await tx.college.updateMany({
    where: { id, ownerId, version },
    data: { version: { increment: 1 } },
  });
  if (!change.count) {
    if (!(await tx.college.count({ where: { id, ownerId } }))) throw unavailable();
    throw stale();
  }
}

async function importRoster(tx, id, ownerId, input) {
  await lockCollege(tx, id, ownerId, input.version);
  const incoming = roster(input.rows);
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
}

export function installColleges(app, db) {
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
    const records = roster(demo ? exampleRoster : input.rows);
    try {
      const college = await db.$transaction(async (tx) => {
        const { id } = await tx.college.create({ data: { ownerId, name, code } });
        await tx.enrollment.createMany({ data: records.map((r) => ({ ...r, collegeId: id })) });
        if (demo) {
          await placement(
            tx,
            ownerId,
            id,
            { company: 'Company A', applications: exampleApplications, slots: exampleSlots },
            records,
          );
          await placement(
            tx,
            ownerId,
            id,
            { company: 'Company B', fixed: true, applications: exampleAllocations },
            records,
          );
        }
        return getCollege(tx, ownerId, id);
      }, options);
      res.status(201).json(college);
    } catch (e) {
      if (e.code === 'P2002') throw httpError(409, 'This college code is already in use.');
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
  });
  app.post('/api/campuses/:id/placements', async (req, res) => {
    const { id } = req.params,
      owner = req.user.id,
      input = req.body || {};
    res.json(
      await db.$transaction(async (tx) => {
        await lockCollege(tx, id, owner, input.collegeVersion);
        const people = await tx.enrollment.findMany({
          where: { collegeId: id },
          select: { id: true, name: true, eligible: true },
        });
        const driveId = await placement(tx, owner, id, input, people);
        return { driveId, college: await getCollege(tx, owner, id) };
      }, options),
    );
  });
}
