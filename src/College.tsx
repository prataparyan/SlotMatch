import {
  errorMessage,
  slotStart,
  type CollegeDetails,
  type CollegeSummary,
  type CompanyDrive,
  type Drive,
  type PlacementStatus,
  type SchedulePreview,
  type SheetRow,
} from '../shared.ts';
import type { WorkspaceActions, Action } from './workspaceTypes.ts';

import React, { useEffect, useState } from 'react';
import {
  GraduationCap,
  ChartColumnIncreasing,
  Plus,
  Upload,
  Download,
  ArrowLeft,
  CalendarDays,
  Search,
  ArrowUpRight,
  Building2,
  RefreshCw,
  ChevronRight,
  Table2,
  Users,
} from 'lucide-react';
import { readSheet } from './sheets.ts';
import { namedCampus } from './collegeDirectory.ts';
import { csv } from './utils.ts';
import { Status, dayLabel } from './CampusStudent.tsx';
import { clock } from './data.ts';
import { RescheduleDialog, type Review } from './RescheduleDialog.tsx';
import { CollegeCalendar } from './CalendarCheck.tsx';
import { PlacementAnalytics } from './PlacementAnalytics.tsx';
import {
  exampleRoster,
  exampleApplications,
  exampleSlots,
  exampleAllocations,
} from './campusExample.ts';

type ImportMode = 'new' | 'company' | 'roster';
interface ImportProps {
  college: CollegeDetails | null;
  mode: ImportMode;
  drive?: CompanyDrive;
  save: (form: FormData, fixed: boolean) => void;
  busy: boolean;
  back: () => void;
  error: string;
  demo: () => void;
}

export function FileInput({
  name,
  label,
  example = [],
  info,
  children,
}: {
  name: string;
  label: string;
  example?: object[];
  info: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="sheetInput">
      <div className="sheetLabel">
        <label htmlFor={name}>{label}</label>
        {children ?? (
          <button type="button" className="textAction" onClick={() => csv(name + '.csv', example)}>
            <Download />
            Sample CSV
          </button>
        )}
      </div>
      <input id={name} name={name} type="file" required accept=".csv,.xlsx" />
      <small>{info}</small>
    </div>
  );
}

function ImportForm({ college, mode, drive, save, busy, back, error, demo }: ImportProps) {
  const create = mode === 'new',
    company = mode === 'company';
  const [fixed, setFixed] = useState(drive?.fixed || false);
  const [reuse, setReuse] = useState(false);
  const campus = !create && namedCampus(college?.code);
  function sample(kind: 'fixed' | 'students' | 'slots') {
    if (!campus || !college) return;
    if (kind === 'fixed')
      return (
        <button
          className="textAction"
          type="button"
          onClick={() =>
            csv(campus.code + '-allocations.csv', [
              {
                college_code: campus.code,
                enrollment_id: '',
                name: '',
                status: 'Shortlisted',
                mentor_id: '',
                topic: '',
                start_time: '',
              },
            ])
          }
        >
          <Download />
          CSV template
        </button>
      );
    return (
      <a href={'/api/campuses/' + college.id + '/examples/' + kind} download>
        {kind === 'students' ? 'Sample Excel' : 'Sample CSV'}
      </a>
    );
  }
  return (
    <section className="importBox">
      {!!college && (
        <button className="textAction" onClick={back} disabled={busy}>
          <ArrowLeft />
          Back to college
        </button>
      )}
      <div className="row campusEyebrow">
        <GraduationCap />
        {create ? 'College setup' : college?.name}
      </div>
      <h1>
        {create
          ? 'Add a college'
          : company
            ? drive
              ? 'Update company drive'
              : 'Add company drive'
            : 'Update student roster'}
      </h1>
      <p>
        {company
          ? 'Link applications to the college roster by enrollment ID. Only shortlisted students enter the timetable.'
          : 'Students can register with their enrollment ID and name. Import your college roster before adding companies.'}
      </p>
      {create && (
        <button className="demoSetup" onClick={demo} disabled={busy}>
          <span className="companyIcon">
            <Users />
          </span>
          <div>
            Try 100 students
            <small>90 eligible · 50 applicants · 45 shortlisted for Company A</small>
          </div>
          <ChevronRight />
        </button>
      )}
      <form
        className="panel campusForm"
        onSubmit={(e) => {
          e.preventDefault();
          save(new FormData(e.currentTarget), fixed);
        }}
      >
        {create && (
          <div className="panelHeading">
            <h2>Import a roster</h2>
            <span className="demo">CSV or XLSX</span>
          </div>
        )}
        {create && (
          <div className="pairFields">
            <label>
              College name
              <input name="name" required maxLength={80} placeholder="e.g. Central College" />
            </label>
            <label>
              College code
              <input name="code" required minLength={2} maxLength={24} placeholder="e.g. CC2027" />
            </label>
          </div>
        )}
        {campus && !reuse && (
          <div className="campusFileNote">
            Use one worksheet per file. Every row must have <strong>college_code</strong> set to{' '}
            <strong>{campus.code}</strong>.
          </div>
        )}
        {company ? (
          <>
            <div className="pairFields">
              <label>
                Company
                <input
                  name="company"
                  required
                  readOnly={!!drive}
                  defaultValue={drive?.company}
                  maxLength={60}
                  placeholder="e.g. Company A"
                />
              </label>
              <label>
                Default interview date
                <input
                  name="date"
                  required={reuse}
                  defaultValue={drive?.interviewDate || ''}
                  type="date"
                />
              </label>
            </div>
            <label>
              Drive name (optional)
              <input
                name="name"
                defaultValue={drive?.name}
                maxLength={60}
                placeholder="Defaults to the company name"
              />
            </label>
            {drive && drive.dates.length <= 1 && (
              <label className="replaceCheck">
                <input
                  name="reuse"
                  type="checkbox"
                  checked={reuse}
                  onChange={(e) => {
                    setReuse(e.target.checked);
                    setFixed(drive.fixed);
                  }}
                />
                Use the saved applications and slots on this date. No upload needed.
              </label>
            )}
            {!reuse && (
              <>
                <div className="tabs scheduleChoice">
                  <button
                    className={!fixed ? 'selected' : ''}
                    type="button"
                    onClick={() => setFixed(false)}
                  >
                    Auto-match
                  </button>
                  <button
                    className={fixed ? 'selected' : ''}
                    type="button"
                    onClick={() => setFixed(true)}
                  >
                    Already allocated
                  </button>
                </div>
                <FileInput
                  key={String(fixed)}
                  name="applications"
                  label={fixed ? 'Applications and allocations' : 'Applications and shortlist'}
                  example={fixed ? exampleAllocations : exampleApplications}
                  children={sample(fixed ? 'fixed' : 'students')}
                  info={
                    fixed
                      ? 'Include enrollment_id, status, topic, mentor_id and start_time. Each assigned pair stays together.'
                      : 'Include enrollment_id, status, topic and available_times. Separate times with |.'
                  }
                />
                {!fixed && (
                  <FileInput
                    name="slots"
                    label="Interview slots"
                    example={exampleSlots}
                    children={sample('slots')}
                    info="Include slot_id, mentor_id, topic and start_time. Use half-hour slots like 09:30."
                  />
                )}
                <p>
                  Pick a default date or set <strong>interview_date</strong> (YYYY-MM-DD) on each
                  {fixed ? ' allocation' : ' interview slot'}. Row dates override the default.
                  {!fixed &&
                    ' A time like 09:00 applies every day. Use 2027-01-15 09:00 for a specific day.'}
                </p>
                <p>
                  Use Applied, Shortlisted or Not shortlisted. Leave status blank for a
                  shortlist-only file. Upload CSV or XLSX, up to 1 MB per sheet.
                </p>
              </>
            )}
            {drive && (
              <label className="replaceCheck">
                <input type="checkbox" required />{' '}
                {reuse
                  ? 'Apply the new date to this drive.'
                  : 'Replace this drive’s applications and timetable.'}{' '}
                Students will see the changes after confirmation.
              </label>
            )}
          </>
        ) : (
          <>
            <FileInput
              name="roster"
              label="Student roster"
              example={exampleRoster}
              children={sample('students')}
              info="Include enrollment_id, name, eligible (Yes or No) and optional email. Store IDs as text to keep leading zeroes."
            />
            {create ? (
              <p>Use demo data only. Students can claim accounts without email verification.</p>
            ) : (
              <p>
                New IDs are added. Existing IDs must match the name on file. Uploads update email
                and eligibility. Omitted students keep their records.
              </p>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="alert">
            {error}
          </p>
        )}
        <button disabled={busy} className="primary">
          <Upload />
          {busy
            ? company
              ? 'Checking…'
              : 'Saving…'
            : company
              ? drive
                ? 'Preview replacement'
                : 'Preview company drive'
              : create
                ? 'Create college'
                : 'Import roster'}
        </button>
      </form>
    </section>
  );
}

export function College({
  workspace,
  initial,
}: {
  workspace: WorkspaceActions;
  initial: Drive | null;
}) {
  const [list, setList] = useState<CollegeSummary[]>([]),
    [college, setCollege] = useState<CollegeDetails | null>(null);
  const [busy, setBusy] = useState(true),
    [review, setReview] = useState<Review | null>(null),
    [error, setError] = useState('');
  const [mode, setMode] = useState<ImportMode | 'dashboard' | 'analytics' | 'loading'>('loading'),
    [driveId, select] = useState('');
  const [search, changeSearch] = useState(''),
    [filter, changeFilter] = useState('ALL');
  const drive = college?.drives.find((d) => d.id === driveId);
  function choose(id: string) {
    select(id);
    changeFilter('ALL');
    changeSearch('');
  }
  function show(data: CollegeDetails, id?: string) {
    setList((old) =>
      old.some((c) => c.id === data.id)
        ? old
        : [...old, { id: data.id, name: data.name, code: data.code }],
    );
    setCollege(data);
    choose(id ?? data.drives[0]?.id ?? '');
    setMode('dashboard');
  }
  async function run(fn: Action) {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  function load() {
    return run(async () => {
      const options = await workspace.campus<CollegeSummary[]>('campuses');
      setList(options);
      const id =
        options.find((c) => c.id === (college?.id || initial?.company?.collegeId))?.id ||
        options[0]?.id;
      if (id) show(await workspace.campus('campuses/' + id), college ? driveId : initial?.id);
      else setMode('new');
    });
  }
  useEffect(() => {
    load();
  }, []);
  function save(form: FormData, fixed: boolean) {
    run(async () => {
      const get = (k: string) => String(form.get(k) || '').trim();
      const scoped = mode !== 'new' && !!namedCampus(college?.code);
      const read = (key: string, headers: string[]) =>
        readSheet(form.get(key), scoped ? ['college_code', ...headers] : headers, scoped);
      if (mode === 'new' || mode === 'roster') {
        const rows = await read('roster', ['enrollment_id', 'name', 'eligible']);
        if (mode === 'new')
          show(
            await workspace.campus('campuses', 'POST', {
              name: get('name'),
              code: get('code'),
              rows,
            }),
          );
        else if (college)
          show(
            await workspace.campus('campuses/' + college.id + '/roster', 'PUT', {
              version: college.version,
              rows,
            }),
            driveId,
          );
      } else if (college) {
        const reuse = form.has('reuse');
        let applications: SheetRow[], slots: SheetRow[];
        if (reuse && drive) {
          const current = await workspace.campus<Drive>('drives/' + drive.id);
          if (drive.version !== current.version)
            throw Error('Drive changed. Refresh College before assigning a date.');
          const people = new Map(current.students.map((s) => [s.id, s]));
          applications = drive.applications.map((a) => {
            const info: SheetRow = {
              college_code: college.code,
              enrollment_id: a.enrollmentId,
              status: a.status,
            };
            const person = people.get(a.enrollmentId);
            if (person) {
              info.topic = person.topic;
              if (fixed && a.slot) {
                info.mentor_id = a.slot.mentor;
                info.start_time = a.slot.time;
              } else info.available_times = person.times.join('|');
            }
            return info;
          });
          slots = fixed
            ? []
            : current.slots.map((s) => ({
                college_code: college.code,
                slot_id: s.id,
                mentor_id: s.mentor,
                topic: s.topic,
                start_time: s.time,
                active: String(s.active),
              }));
        } else {
          applications = await read('applications', ['enrollment_id']);
          slots = fixed ? [] : await read('slots', ['slot_id', 'mentor_id', 'topic', 'start_time']);
        }
        const path = 'campuses/' + college.id + '/placements';
        const payload = {
          company: get('company'),
          name: get('name'),
          date: get('date'),
          collegeVersion: college.version,
          driveId: drive?.id,
          version: drive?.version,
          applications,
          slots,
          fixed,
        };
        const preview = await workspace.campus<SchedulePreview>(path + '/preview', 'POST', payload);
        const confirm = async () => {
          const data = await workspace.campus<{ college: CollegeDetails; driveId: string }>(
            path,
            'POST',
            { ...payload, lockedIds: preview.lockedIds },
          );
          show(data.college, data.driveId);
        };
        setReview({
          action: reuse
            ? 'Apply the new interview date for ' + payload.company
            : drive
              ? 'Replace applications and timetable for ' + drive.company
              : 'Create timetable for ' + payload.company,
          preview,
          confirm,
        });
      }
    });
  }
  if (mode === 'loading')
    return (
      <div className="empty">
        {error || 'Loading colleges…'}
        {error && <button onClick={load}>Retry</button>}
      </div>
    );
  if (workspace.isolated && !college)
    return <div className="empty">Only your college owner can manage rosters and companies.</div>;
  if (mode === 'analytics') {
    if (!college) return <div className="empty">Choose a college to view analytics.</div>;
    return (
      <PlacementAnalytics
        key={college.id}
        college={college}
        workspace={workspace}
        back={() => {
          setMode('dashboard');
          void load();
        }}
      />
    );
  }
  if (mode !== 'dashboard')
    return (
      <>
        <ImportForm
          {...{ college, mode, drive, save, error, busy }}
          back={() => {
            setMode('dashboard');
            setError('');
          }}
          demo={() =>
            run(async () => {
              const sample = await workspace.campus<CollegeDetails>('campuses', 'POST', {
                demo: true,
              });
              show(sample, sample.drives.find((d) => d.company === 'Company A')?.id);
            })
          }
        />
        {review && <RescheduleDialog review={review} back={() => setReview(null)} />}
      </>
    );
  if (!college) return <div className="empty">Choose a college to view placements.</div>;
  const { students, drives } = college;
  const applied = new Map(drive?.applications.map((r) => [r.enrollmentId, r]));
  const counts: [string, number, string][] = [
    ['All students', students.length, 'ALL'],
    ['Eligible', students.filter((s) => s.eligible).length, 'ELIGIBLE'],
    ['Applied', applied.size, 'APPLICANTS'],
    [
      'Shortlisted',
      drive?.applications.filter((a) => a.status === 'SHORTLISTED').length || 0,
      'SHORTLISTED',
    ],
    ['Scheduled', drive?.applications.filter((a) => a.slot).length || 0, 'SCHEDULED'],
  ];
  const matches = students
    .map((s) => {
      const app = applied.get(s.id);
      const status: PlacementStatus =
        app?.status === 'SHORTLISTED'
          ? app.slot
            ? 'SCHEDULED'
            : 'WAITLISTED'
          : app?.status || (s.eligible ? 'NOT_APPLIED' : 'INELIGIBLE');
      return { ...s, app, status };
    })
    .filter(
      (s) =>
        (filter === 'ALL' ||
          (filter === 'ELIGIBLE' && s.eligible) ||
          (filter === 'APPLICANTS' && s.app) ||
          (filter === 'SHORTLISTED' && s.app?.status === 'SHORTLISTED') ||
          s.status === filter) &&
        (s.id + ' ' + s.name).toLowerCase().includes(search.trim().toLowerCase()),
    );
  return (
    <div className="collegePage">
      <div className="campusHeading">
        <div>
          <div className="row campusEyebrow">
            <GraduationCap />
            College placements
          </div>
          <h1>{college.name}</h1>
          {!workspace.isolated && (
            <div className="row campusSelect">
              <select
                aria-label="Switch college"
                value={college.id}
                disabled={busy}
                onChange={(e) =>
                  run(async () => show(await workspace.campus('campuses/' + e.target.value)))
                }
              >
                {list.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code}
                  </option>
                ))}
              </select>
              <button className="textAction" disabled={busy} onClick={() => setMode('new')}>
                <Plus />
                Add college
              </button>
            </div>
          )}
        </div>
        <div className="actions">
          <button aria-label="Refresh college" disabled={busy} onClick={load}>
            <RefreshCw />
          </button>
          <button className="compare" disabled={busy} onClick={() => setMode('analytics')}>
            <ChartColumnIncreasing /> Analytics
          </button>
          <button disabled={busy} onClick={() => setMode('roster')}>
            <Upload />
            Update roster
          </button>
          <button
            disabled={busy}
            className="primary"
            onClick={() => {
              choose('');
              setMode('company');
            }}
          >
            <Plus />
            Add company
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="alert">
          {error}
        </p>
      )}
      <CollegeCalendar
        key={college.id + '-' + college.version}
        college={college}
        busy={busy}
        selectDrive={choose}
        save={(breakMinutes) =>
          run(async () => {
            show(
              await workspace.campus<CollegeDetails>('campuses/' + college.id + '/break', 'PUT', {
                version: college.version,
                breakMinutes,
              }),
              driveId,
            );
          })
        }
      />
      {drives.length ? (
        <section className="panel employer">
          <div className="companyTitle">
            <span className="companyIcon">
              <Building2 />
            </span>
            <div>
              <label htmlFor="chooseDrive">Company drive</label>
              <select id="chooseDrive" value={driveId} onChange={(e) => choose(e.target.value)}>
                <option value="">Roster only</option>
                {drives.map((d) => (
                  <option value={d.id} key={d.id}>
                    {d.company}
                    {d.company === d.name ? '' : ' · ' + d.name}
                    {d.dates.length > 1
                      ? ' · ' + d.dates.length + ' interview days'
                      : d.dates[0] || d.interviewDate
                        ? ' · ' + dayLabel(d.dates[0] || d.interviewDate)
                        : ' · Date pending'}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {drive && (
            <div className="actions">
              <span className="demo">{drive.fixed ? 'Already allocated' : 'Auto-match'}</span>
              <button onClick={() => setMode('company')}>
                <Table2 />
                Update sheet
              </button>
              <button onClick={() => run(() => workspace.open(drive.id))}>
                Open timetable
                <ArrowUpRight />
              </button>
            </div>
          )}
        </section>
      ) : (
        <div className="notice">
          <CalendarDays /> Add a company to link applications and interviews to this roster.
        </div>
      )}
      <div className="funnel">
        {counts
          .filter((_item, i) => drive || i < 2)
          .map(([name, value, key]) => (
            <button
              key={key}
              className={filter === key ? 'isActive' : ''}
              onClick={() => {
                changeFilter(key);
                changeSearch('');
              }}
            >
              {name}
              <b>{value}</b>
            </button>
          ))}
      </div>
      <section className="panel">
        <header className="tools">
          <h2>
            College roster <em>{matches.length}</em>
          </h2>
          <div className="actions">
            <label className="search">
              <Search />
              <input
                type="search"
                value={search}
                onChange={(e) => changeSearch(e.target.value)}
                placeholder="Search by name or ID"
              />
            </label>
            <button
              disabled={!matches.length}
              onClick={() =>
                csv(
                  college.code + '-roster.csv',
                  matches.map((s) => ({
                    college_code: college.code,
                    enrollment_id: s.id,
                    name: s.name,
                    email: s.email || '',
                    eligible: s.eligible ? 'Yes' : 'No',
                    registered: s.registered ? 'Yes' : 'No',
                    company: drive?.company || '',
                    status: drive ? s.status : '',
                    mentor_id: s.app?.slot?.mentor || '',
                    interview_date: s.app?.slot?.date || '',
                    start_time: s.app?.slot?.time || '',
                  })),
                )
              }
            >
              <Download />
              Export
            </button>
          </div>
        </header>
        <div className="hscroll">
          <table className="roster">
            <thead>
              <tr>
                <th>Enrollment ID</th>
                <th>Student</th>
                <th>Account</th>
                <th>Eligibility</th>
                {drive && (
                  <>
                    <th>Application</th>
                    <th>Interview</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {matches.map((s) => (
                <tr key={s.id}>
                  <td>{s.id}</td>
                  <td>
                    <strong>{s.name}</strong>
                    <small>{s.email}</small>
                  </td>
                  <td>{s.registered ? 'Registered' : 'Unclaimed'}</td>
                  <td>{s.eligible ? 'Eligible' : 'Ineligible'}</td>
                  {drive && (
                    <>
                      <td>
                        <Status value={s.status} />
                      </td>
                      <td>
                        {s.app?.slot
                          ? s.app.slot.mentor + ' · ' + clock(slotStart(s.app.slot))
                          : '—'}
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {!matches.length && <div className="empty">No students match this filter.</div>}
        </div>
      </section>
    </div>
  );
}
