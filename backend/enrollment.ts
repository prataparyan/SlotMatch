import type { PrismaClient, User } from '@prisma/client';
import type { Placement } from '../shared.ts';
import { requireInput as check } from '../runtime.ts';
import { httpError } from './drives.ts';
import { liveFields, progress } from './interviews.ts';

export function clean(value: unknown) {
  return typeof value === 'string' ? value.normalize('NFKC').trim().replace(/\s+/gu, ' ') : '';
}
export function enrollmentId(value: unknown) {
  return clean(value).toUpperCase();
}
export const nameKey = (name: unknown) => clean(name).toLowerCase();
export const claimed = () =>
  httpError(409, 'This enrollment already has an account. Sign in instead.');

export async function verifyEnrollment(db: PrismaClient, input: Record<string, unknown>) {
  const code = enrollmentId(input.college);
  const id = enrollmentId(input.enrollmentId);
  const key = nameKey(input.name);
  const message = 'Enrollment ID or name not found for this college.';
  check(code && code.length <= 24 && id && id.length <= 60 && key && key.length <= 100, message);
  const row = await db.enrollment.findFirst({
    where: { college: { code }, id, nameKey: key },
    select: { collegeId: true, id: true, loginId: true, nameKey: true },
  });
  check(row, message);
  if (row.loginId) throw claimed();
  return row;
}

export async function studentAccount(db: PrismaClient, input: Record<string, unknown>) {
  const code = enrollmentId(input.college);
  const byId = input.by === 'id';
  const value = byId ? enrollmentId(input.identifier) : nameKey(input.identifier);
  if (!value || !code || code.length > 24 || value.length > 100) return null;
  const matches = await db.enrollment.findMany({
    where: { college: { code }, ...(byId ? { id: value } : { nameKey: value }) },
    select: {
      login: { select: { id: true, username: true, passwordHash: true, studentOnly: true } },
    },
    take: 2,
  });
  if (matches.length > 1)
    throw httpError(400, 'More than one student has this name. Sign in with your enrollment ID.');
  const user = matches[0]?.login;
  return user?.studentOnly ? user : null;
}

// The authenticated login is the only source of the college and enrollment ID.
export async function placementSession(db: PrismaClient, user: Pick<User, 'id' | 'username'>) {
  const row = await db.enrollment.findUnique({
    where: { loginId: user.id },
    select: {
      id: true,
      name: true,
      eligible: true,
      collegeId: true,
      college: { select: { name: true, code: true } },
    },
  });
  if (!row) return null;
  const drives = await db.drive.findMany({
    where: { company: { collegeId: row.collegeId } },
    orderBy: [{ interviewDate: 'asc' }, { name: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      name: true,
      interviewDate: true,
      company: { select: { name: true } },
      applications: {
        where: { collegeId: row.collegeId, enrollmentId: row.id },
        select: { status: true },
      },
      students: {
        where: { id: row.id },
        select: {
          topic: true,
          assignments: {
            where: { strategy: 'optimized' },
            select: { ...liveFields, slot: { select: { time: true, mentor: true, date: true } } },
          },
        },
      },
    },
  });
  const placements = drives.map<Placement>((d) => {
    const status = d.applications[0]?.status ?? (row.eligible ? 'NOT_APPLIED' : 'INELIGIBLE');
    const candidate = status === 'SHORTLISTED' ? d.students[0] : null;
    const slot = candidate?.assignments[0]?.slot ?? null;
    return {
      id: d.id,
      drive: d.name,
      company: d.company!.name,
      date: slot?.date || d.interviewDate,
      topic: candidate?.topic ?? null,
      status: status === 'SHORTLISTED' ? (slot ? 'SCHEDULED' : 'WAITLISTED') : status,
      slot: slot ? { time: slot.time, mentor: slot.mentor } : null,
      live: candidate?.assignments[0] && progress(candidate.assignments[0]),
    };
  });
  return {
    username: user.username,
    role: 'STUDENT' as const,
    student: {
      id: row.id,
      name: row.name,
      college: row.college,
      eligible: row.eligible,
      placements,
    },
  };
}
