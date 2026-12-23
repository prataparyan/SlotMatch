import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Building2,
  CalendarCheck2,
  ChartNoAxesColumn,
  CheckCircle2,
  CircleHelp,
  Clock3,
  Download,
  Files,
  GraduationCap,
  ListChecks,
  RefreshCw,
  Users,
  type LucideIcon,
} from 'lucide-react';
import {
  errorMessage,
  type CollegeAnalytics,
  type CollegeSummary,
  type DriveAnalytics,
  type CapacityPlan,
} from '../shared.ts';
import type { WorkspaceActions } from './workspaceTypes.ts';
import { aggregate, driveRows, percent, rate, rates } from './analyticsModel.ts';
import { dayLabel } from './CampusStudent.tsx';
import { clock } from './data.ts';
import { csv } from './utils.ts';
import './analytics.css';

type Summary = ReturnType<typeof aggregate>;
type Props = { college: CollegeSummary; workspace: WorkspaceActions; back: () => void };
const driveName = (d: DriveAnalytics) =>
  d.company === d.name ? d.company : d.company + ' · ' + d.name;
function dates(d: DriveAnalytics) {
  if (!d.date) return 'Date pending';
  return (
    dayLabel(d.date) + (d.lastDate && d.lastDate !== d.date ? ' – ' + dayLabel(d.lastDate) : '')
  );
}
const hourLabel = (hour: number) => (hour % 12 || 12) + (hour < 12 ? ' AM' : ' PM');
const plural = (n: number, word: string) => n + ' ' + word + (n === 1 ? '' : 's');

function DriveOptions({ drives }: { drives: DriveAnalytics[] }) {
  return (
    <>
      {drives.map((d) => (
        <option key={d.id} value={d.id}>
          {driveName(d)} · {dates(d)}
        </option>
      ))}
    </>
  );
}

function Score({
  icon: Icon,
  label,
  value,
  note,
}: {
  icon: LucideIcon;
  label: string;
  value: number | string;
  note: string;
}) {
  return (
    <div className="analyticsScore">
      <span>
        <Icon />
        {label}
      </span>
      <strong>{value}</strong>
      <small>{note}</small>
    </div>
  );
}

function CompanyChart({ data }: { data: Summary }) {
  const max = Math.max(1, data.companies[0]?.applications ?? 0);
  return (
    <section className="panel analyticsChart">
      <h2>
        <Building2 />
        Company applications
      </h2>
      <div className="analyticsKey">
        <span>Applications</span>
        <span>Shortlisted</span>
      </div>
      <div className="companyBars">
        {data.companies.map((c) => (
          <div key={c.company}>
            <div className="barNumbers">
              <strong>{c.company}</strong>
              <span>
                {c.applications} <span>applied</span> · <b>{c.shortlisted} shortlisted</b>
              </span>
            </div>
            <div className="companyTrack" aria-hidden="true">
              <div style={{ width: (c.applications * 100) / max + '%' }} />
              <div style={{ width: (c.shortlisted * 100) / max + '%' }} />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function HourChart({ data }: { data: Summary }) {
  const { peak, peaks, hourly } = data;
  const start = hourly.findIndex((n) => n > 0);
  const end = hourly.findLastIndex((n) => n > 0);
  return (
    <section className="panel analyticsChart">
      <h2>
        <Clock3 />
        Peak interview hours
      </h2>
      {peak ? (
        <>
          <p>
            <strong>{peaks.map(hourLabel).join(', ')}</strong> · {plural(peak, 'start')}
            {peaks.length > 1 ? ' each' : ''} across selected days
          </p>
          <div className="hourScroll">
            <div className="hourBars">
              {hourly.slice(start, end + 1).map((count, i) => (
                <div key={i} className={count === peak ? 'isPeak' : ''}>
                  <div>
                    <strong>{count}</strong>
                    <span style={{ height: (100 * count) / peak + '%' }} />
                  </div>
                  <small>{hourLabel(i + start)}</small>
                </div>
              ))}
            </div>
          </div>
        </>
      ) : (
        <p>No interviews are scheduled yet.</p>
      )}
    </section>
  );
}

function Measures({ data, auto }: { data: Summary; auto: boolean }) {
  const gain = auto ? ' · ' + (data.gain > 0 ? '+' : '') + data.gain + ' vs greedy' : '';
  const rows: [string, number | null, string][] = [
    [
      'Scheduling efficiency',
      data.efficiency,
      data.scheduled + ' of ' + data.shortlisted + ' shortlisted booked' + gain,
    ],
    [
      'Interviewer utilization',
      data.utilization,
      data.scheduled + ' of ' + data.active + ' active slots booked',
    ],
    [
      'Cancellation rate',
      data.cancellation,
      data.cancelled + ' of ' + (data.active + data.cancelled) + ' slots cancelled',
    ],
  ];
  return (
    <section className="panel analyticsMeasures" aria-label="Scheduling performance">
      {rows.map(([label, value, note]) => (
        <div key={label}>
          <div className="barNumbers">
            {label}
            <strong>{percent(value)}</strong>
          </div>
          <div className="analyticsMeter">
            <span style={{ width: (value ?? 0) + '%' }} />
          </div>
          <small>{note}</small>
        </div>
      ))}
    </section>
  );
}

// Request a plan only for the selected waitlist. Avoid running a solver for
// every historical drive or implying that every waitlisted student needs a slot.
function SlotAdvice({
  drive,
  workspace,
  version,
}: {
  drive: DriveAnalytics;
  workspace: WorkspaceActions;
  version: number;
}) {
  const [plan, setPlan] = useState<CapacityPlan>();
  const [error, setError] = useState('');
  const [retry, refresh] = useState(0);
  useEffect(() => {
    let current = true;
    setError('');
    workspace
      .campus<CapacityPlan>('drives/' + drive.id + '/capacity')
      .then((result) => {
        if (!current) return;
        if (result.version !== drive.version || result.calendarVersion !== version)
          throw Error('The timetable changed. Refresh analytics to check the latest schedule.');
        setPlan(result);
      })
      .catch((e) => {
        if (current) setError(errorMessage(e));
      });
    return () => {
      current = false;
    };
  }, [drive.id, drive.version, version, retry]);
  if (error)
    return (
      <div className="row" role="alert">
        {error}
        <button onClick={() => refresh((n) => n + 1)}>Retry</button>
      </div>
    );
  if (!plan) return <p role="status">Checking available times and other company bookings…</p>;
  const extra = plan.suggestions.length;
  const groups = new Map<string, number>();
  for (const slot of plan.suggestions) {
    const key =
      slot.topic + ' · ' + (slot.date ? dayLabel(slot.date) + ' · ' : '') + clock(slot.time);
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  const change = plan.baseline - drive.scheduled;
  return (
    <div className="slotAdvice">
      <div>
        <strong>{extra}</strong> additional {extra === 1 ? 'slot' : 'slots'} recommended ·{' '}
        {plan.baseline + extra} of {drive.shortlisted} projected bookings
      </div>
      {groups.size > 0 && (
        <ul>
          {[...groups].map(([label, count]) => (
            <li key={label}>
              {plural(count, 'slot')} · {label}
            </li>
          ))}
        </ul>
      )}
      {change > 0 && <p>Rematching can cover {change} more without adding slots.</p>}
      {change < 0 && (
        <p>Other company bookings affect the saved schedule. Review the timetable first.</p>
      )}
      {plan.unavailable > 0 && (
        <p>
          {plural(plan.unavailable, 'student')} with no compatible free time. Request more
          availability or another day.
        </p>
      )}
      {plan.limited > 0 && (
        <p>{plan.limited} blocked by scheduling limits. Split the drive or remove unused slots.</p>
      )}
    </div>
  );
}

function Capacity({
  drives,
  workspace,
  version,
}: {
  drives: DriveAnalytics[];
  workspace: WorkspaceActions;
  version: number;
}) {
  const [id, select] = useState('');
  const [error, setError] = useState('');
  const [opening, setOpening] = useState(false);
  const pending = drives.filter((d) => d.shortlisted > d.scheduled);
  const drive = pending.find((d) => d.id === id) ?? pending[0];
  const waiting = pending.reduce((n, d) => n + d.shortlisted - d.scheduled, 0);
  async function open() {
    setOpening(true);
    setError('');
    try {
      await workspace.open(drive.id);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setOpening(false);
    }
  }
  return (
    <section className="panel analyticsCapacity">
      <div className="reportHeading">
        <div>
          <h2>
            <CalendarCheck2 />
            Additional slots required
          </h2>
          <p>
            {!drive
              ? '0 additional slots required. No shortlisted interviews are waiting.'
              : pending.length === 1
                ? waiting + ' waitlisted in this drive.'
                : waiting +
                  ' waitlisted across ' +
                  plural(pending.length, 'drive') +
                  '. Check one drive at a time.'}
          </p>
        </div>
        {drive && (
          <button disabled={opening} onClick={open}>
            Open timetable <ArrowUpRight />
          </button>
        )}
      </div>
      {drive && (
        <>
          <label className="analyticsChoice">
            Waitlisted drive
            <select
              aria-label="Waitlisted drive"
              value={drive.id}
              onChange={(e) => {
                setError('');
                select(e.target.value);
              }}
            >
              <DriveOptions drives={pending} />
            </select>
          </label>
          {error && <p role="alert">{error}</p>}
          {drive.fixed ? (
            <p>Update the fixed allocation sheet to schedule these interviews.</p>
          ) : (
            <SlotAdvice
              key={[drive.id, drive.version, version, drive.running + drive.completed].join('/')}
              drive={drive}
              workspace={workspace}
              version={version}
            />
          )}
        </>
      )}
    </section>
  );
}

function Interviewers({ drives }: { drives: DriveAnalytics[] }) {
  const rows = drives
    .flatMap((d) => d.interviewers.map((m) => ({ ...m, drive: d })))
    .sort((a, b) => b.scheduled - a.scheduled || a.mentor.localeCompare(b.mentor));
  return (
    <section className="panel analyticsTable">
      <h2>
        <Users />
        Interviewer utilization
      </h2>
      {rows.length ? (
        <div className="hscroll">
          <table aria-label="Interviewer utilization">
            <thead>
              <tr>
                <th>Interviewer</th>
                <th>Company drive</th>
                <th>Booked / active</th>
                <th>Completed</th>
                <th>Cancelled</th>
                <th>Utilization</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const value = rate(row.scheduled, row.active);
                return (
                  <tr key={row.drive.id + row.mentor}>
                    <td>
                      <strong>{row.mentor}</strong>
                    </td>
                    <td>
                      {driveName(row.drive)}
                      <small>{dates(row.drive)}</small>
                    </td>
                    <td data-label="Booked / active">
                      {row.scheduled} / {row.active}
                    </td>
                    <td data-label="Completed">{row.completed}</td>
                    <td data-label="Cancelled">{row.cancelled}</td>
                    <td>
                      <div className="utilization">
                        <div className="analyticsMeter">
                          <span style={{ width: (value ?? 0) + '%' }} />
                        </div>
                        {percent(value)}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p>No interviewer slots in this selection.</p>
      )}
    </section>
  );
}

function CompareDrives({ drives }: { drives: DriveAnalytics[] }) {
  const [left, chooseLeft] = useState(drives[1]?.id);
  const [right, chooseRight] = useState(drives[0]?.id);
  if (drives.length < 2)
    return (
      <section className="panel reportEmpty">
        Save a second company drive to compare results.
      </section>
    );
  const b = drives.find((d) => d.id === right) ?? drives[0];
  const a =
    drives.find((d) => d.id === left && d.id !== b.id) ?? drives.find((d) => d.id !== b.id)!;
  const before = rates(a),
    after = rates(b);
  const metrics: [string, number | null, number | null, boolean?][] = [
    ['Applications', a.applications, b.applications],
    ['Shortlisted', a.shortlisted, b.shortlisted],
    ['Shortlisting rate', before.shortlist, after.shortlist, true],
    ['Scheduled interviews', a.scheduled, b.scheduled],
    ['Completed interviews', a.completed, b.completed],
    ['Completion rate', before.completion, after.completion, true],
    ['Waitlisted', a.shortlisted - a.scheduled, b.shortlisted - b.scheduled],
    ['Scheduling efficiency', before.efficiency, after.efficiency, true],
    ['Interviewer utilization', before.utilization, after.utilization, true],
    ['Cancellation rate', before.cancellation, after.cancellation, true],
  ];
  return (
    <section className="panel driveComparison">
      <h2>Drive comparison</h2>
      <p>
        Compare the latest saved results of any two company drives. Rate differences are in
        percentage points.
      </p>
      <div className="comparisonPickers">
        <label className="analyticsChoice">
          Baseline drive
          <select
            aria-label="Baseline drive"
            value={a.id}
            onChange={(e) => {
              if (e.target.value === b.id) chooseRight(a.id);
              chooseLeft(e.target.value);
            }}
          >
            <DriveOptions drives={drives} />
          </select>
        </label>
        <label className="analyticsChoice">
          Comparison drive
          <select
            aria-label="Comparison drive"
            value={b.id}
            onChange={(e) => {
              if (e.target.value === a.id) chooseLeft(b.id);
              chooseRight(e.target.value);
            }}
          >
            <DriveOptions drives={drives} />
          </select>
        </label>
      </div>
      <div className="hscroll">
        <table aria-label="Historical placement drive comparison">
          <thead>
            <tr>
              <th>Metric</th>
              {[a, b].map((d) => (
                <th key={d.id}>
                  {driveName(d)}
                  <small>{dates(d)}</small>
                </th>
              ))}
              <th>Change</th>
            </tr>
          </thead>
          <tbody>
            {metrics.map(([label, x, y, pct]) => {
              const delta = x === null || y === null ? null : Math.round((y - x) * 10) / 10;
              return (
                <tr key={label}>
                  <td>{label}</td>
                  <td>{pct ? percent(x) : x}</td>
                  <td>{pct ? percent(y) : y}</td>
                  <td>
                    <b>
                      {delta === null ? '—' : (delta > 0 ? '+' : '') + delta + (pct ? ' pp' : '')}
                    </b>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Overview({
  report,
  workspace,
  drives,
}: {
  report: CollegeAnalytics;
  workspace: WorkspaceActions;
  drives: DriveAnalytics[];
}) {
  const data = aggregate(drives);
  return (
    <>
      <div className="panel analyticsScores">
        <Score
          icon={GraduationCap}
          label="Eligible students"
          value={report.eligible}
          note={'of ' + report.roster + ' on the college roster'}
        />
        <Score
          icon={Files}
          label="Applications"
          value={data.applications}
          note={
            plural(drives.length, 'drive') +
            ' · ' +
            data.companies.length +
            (data.companies.length === 1 ? ' company' : ' companies')
          }
        />
        <Score
          icon={ListChecks}
          label="Shortlisting rate"
          value={percent(data.shortlist)}
          note={data.shortlisted + ' of ' + data.applications + ' applications'}
        />
        <Score
          icon={CheckCircle2}
          label="Interview completion"
          value={percent(data.completion)}
          note={
            data.completed +
            ' of ' +
            data.scheduled +
            ' scheduled' +
            (data.running ? ' · ' + data.running + ' in progress' : '')
          }
        />
      </div>
      {drives.length ? (
        <>
          <div className="analyticsCharts">
            <CompanyChart data={data} />
            <HourChart data={data} />
          </div>
          <Measures data={data} auto={drives.some((d) => !d.fixed)} />
          <Capacity drives={drives} workspace={workspace} version={report.version} />
          <Interviewers drives={drives} />
        </>
      ) : (
        <div className="panel reportEmpty">
          Add a company from College to see interview and scheduling metrics.
        </div>
      )}
    </>
  );
}

export function PlacementAnalytics({ college, workspace, back }: Props) {
  const [report, setReport] = useState<CollegeAnalytics>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [revision, refresh] = useState(0);
  const [company, chooseCompany] = useState('');
  const [driveId, chooseDrive] = useState('');
  const [compare, setCompare] = useState(false);
  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      setBusy(true);
      try {
        const result = await workspace.campus<CollegeAnalytics>(
          'campuses/' + college.id + '/analytics',
        );
        if (!active) return;
        setReport(result);
        setError('');
        chooseCompany((old) => (result.drives.some((d) => d.company === old) ? old : ''));
        chooseDrive((old) => (result.drives.some((d) => d.id === old) ? old : ''));
      } catch (e) {
        if (active) {
          setReport(undefined);
          setError(errorMessage(e));
        }
      } finally {
        if (active) setBusy(false);
      }
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [college.id, workspace.refreshRevision, revision]);
  const all = report?.drives ?? [];
  const companies = [...new Set(all.map((d) => d.company))].sort();
  const options = all.filter((d) => !company || d.company === company);
  const selected = options.filter((d) => !driveId || d.id === driveId);
  const exported = compare ? all : selected;
  return (
    <div className="collegePage analyticsPage">
      <div className="reportHeading">
        <div>
          <button className="textAction" onClick={back}>
            <ArrowLeft /> {workspace.demoCollege ? 'Schedule' : 'College placements'}
          </button>
          <h1>Placement analytics</h1>
          <p>{college.name}</p>
        </div>
        <div className="actions">
          <button disabled={busy} onClick={() => refresh((n) => n + 1)}>
            <RefreshCw /> Refresh
          </button>
          <button
            className="primary"
            disabled={!exported.length || busy}
            onClick={() => csv(college.code + '-drive-analytics.csv', driveRows(exported))}
          >
            <Download />
            {compare ? 'Export all drives' : 'Export CSV'}
          </button>
        </div>
      </div>
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      {!report && busy && <p role="status">Loading placement analytics…</p>}
      {report && (
        <>
          <div className="analyticsControls">
            <div className="tabs">
              <button
                className={!compare ? 'selected' : ''}
                aria-pressed={!compare}
                onClick={() => setCompare(false)}
              >
                <ChartNoAxesColumn />
                Overview
              </button>
              <button
                className={compare ? 'selected' : ''}
                aria-pressed={compare}
                onClick={() => setCompare(true)}
              >
                Compare drives
              </button>
            </div>
            {!compare && all.length > 0 && (
              <div className="analyticsFilters">
                <select
                  aria-label="Filter by company"
                  value={company}
                  onChange={(e) => {
                    chooseCompany(e.target.value);
                    chooseDrive('');
                  }}
                >
                  <option value="">All companies</option>
                  {companies.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
                <select
                  aria-label="Filter by drive"
                  value={driveId}
                  onChange={(e) => chooseDrive(e.target.value)}
                >
                  <option value="">All drives</option>
                  <DriveOptions drives={options} />
                </select>
              </div>
            )}
          </div>
          {compare ? (
            <CompareDrives drives={all} />
          ) : (
            <Overview report={report} drives={selected} workspace={workspace} />
          )}
          <details className="analyticsHelp">
            <summary>
              <CircleHelp />
              How are these numbers calculated?
            </summary>
            <p>
              Eligibility uses the current college roster. Each application counts once per drive,
              even if the student applied elsewhere. Shortlisting uses all applications. Scheduling
              efficiency measures the share of shortlisted interviews booked. The greedy comparison
              includes only auto-matched drives.
            </p>
            <p>
              Completion uses scheduled interviews. Utilization uses active slots. Cancellation
              counts currently inactive slots out of all saved slots. Restored slots stop counting
              as cancelled. Hours group scheduled starts in local timetable time across all selected
              days.
            </p>
            <p>
              Rates use the combined totals. A dash means there is no denominator. Each saved
              company drive contributes its latest timetable. Deleted drives and previous sheet
              versions are excluded.
            </p>
          </details>
        </>
      )}
    </div>
  );
}
