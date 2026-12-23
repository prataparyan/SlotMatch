import type { PrismaClient } from '@prisma/client';
import type { CollegeAnalytics, DriveAnalytics, SlotCounts } from '../shared.ts';
import { httpError } from './drives.ts';

type DriveRow = Pick<
  DriveAnalytics,
  'id' | 'company' | 'name' | 'fixed' | 'version' | 'applications' | 'shortlisted'
> & {
  interviewDate: string | null;
};
type SlotGroup = SlotCounts & {
  driveId: string;
  mentor: string;
  hour: number;
  first: string | null;
  last: string | null;
  running: number;
  greedy: number;
};

const empty = (): SlotCounts => ({ active: 0, cancelled: 0, scheduled: 0, completed: 0 });
function addCounts(total: SlotCounts, group: SlotCounts) {
  total.active += group.active;
  total.cancelled += group.cancelled;
  total.scheduled += group.scheduled;
  total.completed += group.completed;
}

function summarize(row: DriveRow, groups: SlotGroup[]): DriveAnalytics {
  const { interviewDate, ...info } = row;
  const counts = empty();
  const mentors = new Map<string, SlotCounts>();
  const hours = new Map<number, number>();
  let date: string | null = null,
    lastDate: string | null = null,
    running = 0,
    greedy = 0;
  for (const group of groups) {
    if (group.first && (!date || group.first < date)) date = group.first;
    if (group.last && (!lastDate || group.last > lastDate)) lastDate = group.last;
    addCounts(counts, group);
    const interviewer = mentors.get(group.mentor) ?? empty();
    addCounts(interviewer, group);
    mentors.set(group.mentor, interviewer);
    greedy += group.greedy;
    running += group.running;
    if (group.scheduled) hours.set(group.hour, (hours.get(group.hour) ?? 0) + group.scheduled);
  }
  return {
    ...info,
    ...counts,
    running,
    greedy,
    date: date ?? interviewDate,
    lastDate: lastDate ?? interviewDate,
    interviewers: [...mentors].map(([mentor, values]) => ({ mentor, ...values })),
    hours: [...hours]
      .map(([hour, scheduled]) => ({ hour, scheduled }))
      .sort((a, b) => a.hour - b.hour),
  };
}

export async function placementAnalytics(
  db: PrismaClient,
  ownerId: string,
  collegeId: string,
): Promise<CollegeAnalytics> {
  // One snapshot prevents a concurrent sheet replacement or status update from
  // mixing an old shortlist with the new timetable. No student rows leave SQL.
  return db.$transaction(
    async (tx) => {
      const college = await tx.college.findFirst({
        where: { id: collegeId, ownerId },
        select: { version: true, _count: { select: { enrollments: true } } },
      });
      if (!college) throw httpError(403, 'Only this college’s owner can view placement analytics.');
      const eligible = await tx.enrollment.count({ where: { collegeId, eligible: true } });
      // Applications and slots have independent cardinalities. Joining them
      // together multiplies the counts and drops drives with no slots.
      const drives = await tx.$queryRaw<DriveRow[]>`
      SELECT d.id, d.name, c.name AS company, d.version, d.fixed, d."interviewDate",
        count(a."enrollmentId")::int AS applications,
        (count(*) FILTER (WHERE a.status='SHORTLISTED'))::int AS shortlisted
      FROM "Drive" d JOIN "Company" c ON c.id=d."companyId"
      LEFT JOIN "Application" a ON a."driveId"=d.id AND a."collegeId"=c."collegeId"
      WHERE c."collegeId"=${collegeId}::uuid AND d."ownerId"=${ownerId}::uuid
      GROUP BY d.id,c.id ORDER BY d."createdAt" DESC, d.id`;
      // Each strategy has at most one assignment per slot. Only the published
      // plan contributes to utilization, interview phases and the hourly chart.
      const groups = await tx.$queryRaw<SlotGroup[]>`
      SELECT s."driveId", s.mentor, left(s.time,2)::int AS hour,
        min(nullif(s.date,'')) AS first, max(nullif(s.date,'')) AS last,
        (count(*) FILTER (WHERE s.active))::int AS active,
        (count(*) FILTER (WHERE NOT s.active))::int AS cancelled,
        count(a."slotId")::int AS scheduled,
        (count(*) FILTER (WHERE a.phase='running'))::int AS running,
        (count(*) FILTER (WHERE a.phase='completed'))::int AS completed,
        count(g."slotId")::int AS greedy
      FROM "Slot" s JOIN "Drive" d ON d.id=s."driveId"
      JOIN "Company" c ON c.id=d."companyId"
      LEFT JOIN "Assignment" a ON s.active AND a."driveId"=s."driveId" AND a."slotId"=s.id AND a.strategy='optimized'
      LEFT JOIN "Assignment" g ON s.active AND g."driveId"=s."driveId" AND g."slotId"=s.id AND g.strategy='greedy'
      WHERE c."collegeId"=${collegeId}::uuid AND d."ownerId"=${ownerId}::uuid
      GROUP BY s."driveId",s.mentor,left(s.time,2) ORDER BY s.mentor`;
      const byDrive = new Map<string, SlotGroup[]>();
      for (const group of groups) {
        const list = byDrive.get(group.driveId) ?? [];
        list.push(group);
        byDrive.set(group.driveId, list);
      }
      return {
        version: college.version,
        roster: college._count.enrollments,
        eligible,
        drives: drives
          .map((d) => summarize(d, byDrive.get(d.id) ?? []))
          .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')),
      };
    },
    { isolationLevel: 'RepeatableRead' },
  );
}
