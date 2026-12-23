import type { DriveAnalytics, SlotCounts } from '../shared.ts';

export type DriveRow = Pick<
  DriveAnalytics,
  'id' | 'company' | 'name' | 'fixed' | 'version' | 'applications' | 'shortlisted'
> & {
  interviewDate: string | null;
};
export type SlotGroup = SlotCounts & {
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

export function summarize(row: DriveRow, groups: SlotGroup[]): DriveAnalytics {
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
