import type { DriveAnalytics } from '../shared.ts';

type Totals = Pick<
  DriveAnalytics,
  'applications' | 'shortlisted' | 'active' | 'cancelled' | 'scheduled' | 'completed'
>;

export function rate(n: number, d: number) {
  return d ? Math.round((n * 1000) / d) / 10 : null;
}
export function percent(value: number | null) {
  return value === null ? '—' : value + '%';
}

export function rates(d: Totals) {
  return {
    shortlist: rate(d.shortlisted, d.applications),
    completion: rate(d.completed, d.scheduled),
    efficiency: rate(d.scheduled, d.shortlisted),
    utilization: rate(d.scheduled, d.active),
    cancellation: rate(d.cancelled, d.active + d.cancelled),
  };
}

// Count applications per drive. A single student may interview at several
// companies. Combine counts before dividing so small drives get the right weight.
export function aggregate(drives: DriveAnalytics[]) {
  const totals: Totals = {
    applications: 0,
    shortlisted: 0,
    scheduled: 0,
    completed: 0,
    active: 0,
    cancelled: 0,
  };
  const companies = new Map<
    string,
    { company: string; applications: number; shortlisted: number }
  >();
  const hourly = Array<number>(24).fill(0);
  let gain = 0,
    running = 0;
  for (const drive of drives) {
    totals.applications += drive.applications;
    totals.shortlisted += drive.shortlisted;
    totals.scheduled += drive.scheduled;
    totals.completed += drive.completed;
    running += drive.running;
    totals.active += drive.active;
    totals.cancelled += drive.cancelled;
    if (!drive.fixed) gain += drive.scheduled - drive.greedy;
    const company = companies.get(drive.company) ?? {
      company: drive.company,
      applications: 0,
      shortlisted: 0,
    };
    company.applications += drive.applications;
    company.shortlisted += drive.shortlisted;
    companies.set(drive.company, company);
    for (const item of drive.hours) hourly[item.hour] += item.scheduled;
  }
  const peak = Math.max(...hourly);
  const peaks = hourly.flatMap((n, h) => (peak && n === peak ? [h] : []));
  return {
    ...totals,
    ...rates(totals),
    running,
    gain,
    peak,
    peaks,
    hourly,
    waiting: totals.shortlisted - totals.scheduled,
    companies: [...companies.values()].sort(
      (a, b) => b.applications - a.applications || a.company.localeCompare(b.company),
    ),
  };
}

export function driveRows(drives: DriveAnalytics[]) {
  return drives.map((d) => {
    const r = rates(d);
    return {
      company: d.company,
      drive: d.name,
      first_date: d.date,
      last_date: d.lastDate,
      applications: d.applications,
      shortlisted: d.shortlisted,
      shortlist_pct: r.shortlist,
      scheduled: d.scheduled,
      waitlisted: d.shortlisted - d.scheduled,
      efficiency_pct: r.efficiency,
      running: d.running,
      completed: d.completed,
      completion_pct: r.completion,
      active_slots: d.active,
      utilization_pct: r.utilization,
      cancelled_slots: d.cancelled,
      cancellation_pct: r.cancellation,
      gain_over_greedy: d.fixed ? null : d.scheduled - d.greedy,
    };
  });
}
