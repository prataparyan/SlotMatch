import {
  errorMessage,
  slotStart,
  type Drive,
  type DriveInput,
  type Strategy,
  type Student,
  type Slot,
} from '../shared.ts';
import type { WorkspaceActions, Submit } from './workspaceTypes.ts';
import type { LucideIcon } from 'lucide-react';
import React, { useState } from 'react';
import {
  CalendarDays,
  GraduationCap,
  FlaskConical,
  KeyRound,
  Users,
  UserRoundCheck,
  FolderOpen,
  UsersRound,
  RefreshCw,
  RotateCcw,
  CloudCheck,
  Upload,
  Download,
  Plus,
  Pencil,
  ArrowUpRight,
  ArrowLeftRight,
  Search,
  Clock3,
  X,
  Trash2,
  Check,
  ChevronRight,
  CalendarOff,
  ChartNoAxesColumn,
  ArrowRight,
  Undo2,
} from 'lucide-react';
import '@fontsource-variable/dm-sans';
import '@fontsource-variable/space-grotesk';
import { useDialog, csv } from './utils.ts';
import { StudentLoginPanel } from './Student.tsx';
import { RescheduleDialog, type Review } from './RescheduleDialog.tsx';
import { DrivePanel, SharePanel } from './Workspace.tsx';
import { PlacementAnalytics } from './PlacementAnalytics.tsx';
import { times, clock, initials, topics, loadDriveSheets } from './data.ts';
import { ThemeToggle } from './ThemeToggle.tsx';
import './style.css';
import './workspace.css';
import './campus.css';
import { College, FileInput } from './College.tsx';
import { dayLabel } from './CampusStudent.tsx';
import { CapacityPanel } from './CapacityPanel.tsx';
import { Connection, InterviewPanel, LiveBadge } from './LiveInterview.tsx';
import { AlgorithmLab } from './AlgorithmLab.tsx';
const group = (a: string[]) => [...new Set(a)];
const newId = () => crypto.randomUUID().slice(0, 8);
type Page = 'Schedule' | 'Students' | 'Mentors' | 'College' | 'Algorithm Lab' | 'My drives';
type NavItem = [Page, LucideIcon];
const pages: NavItem[] = [
  ['Schedule', CalendarDays],
  ['Students', Users],
  ['Mentors', UserRoundCheck],
  ['College', GraduationCap],
  ['Algorithm Lab', FlaskConical],
];
const titles = {
  student: 'Student availability',
  login: 'Student login',
  mentor: 'Add mentor slots',
  slot: 'Interview slot',
  compare: 'Matching comparison',
  import: 'Import students and slots',
  drives: 'My drives',
  share: 'Manage access',
  name: 'Rename drive',
  export: 'Export CSV',
};
type DialogState =
  | [kind: 'student', item?: Student]
  | [kind: 'login', item: Student]
  | [kind: 'slot', item: Slot]
  | [kind: 'confirmMentor', item: Slot[]]
  | [kind: Exclude<keyof typeof titles, 'student' | 'login' | 'slot'>, item?: undefined];
function Dialog({
  close,
  title,
  children,
}: {
  close: () => void;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <dialog {...useDialog(close)} aria-label={title}>
      <div className="dialog">
        <header>
          <h2>{title}</h2>
          <button className="icon" aria-label="Close" onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
export function App({ data, workspace }: { data: Drive | null; workspace: WorkspaceActions }) {
  const demo = workspace.demoCollege;
  const editable = !!data && data.role !== 'VIEWER' && !data.fixed;
  const [page, go] = useState<Page>(data ? 'Schedule' : 'My drives'),
    [q, search] = useState(''),
    [mode, choose] = useState<Strategy>('optimized'),
    [waiting, wait] = useState(false);
  const [dialog, show] = useState<DialogState | null>(null),
    [review, setReview] = useState<Review | null>(null),
    [problem, fail] = useState(''),
    [busy, working] = useState(false),
    [prev, undo] = useState<Drive | null>(null);
  const open = (...state: DialogState) => {
    fail('');
    show(state);
  };
  const close = () => {
    show(null);
    fail('');
  };
  const changePage = (p: Page) => {
    go(p);
    search('');
    wait(false);
  };
  const { students = [], slots = [], result } = data || {};
  const navigation: NavItem[] = data
    ? pages
    : [
        ['My drives', FolderOpen],
        ['College', GraduationCap],
        ['Algorithm Lab', FlaskConical],
      ];
  const plan = result?.[mode],
    count = plan?.matches.length ?? 0;
  const hours = group(slots.map(slotStart)).sort(),
    mentors = group(slots.map((s) => s.mentor));
  const slotById = new Map(slots.map((s) => [s.id, s])),
    byId = new Map(students.map((s) => [s.id, s]));
  const bySlot = new Map(plan?.matches.map((m) => [m.slot, byId.get(m.student)]));
  const live = new Map(mode === 'optimized' ? data?.live.map((s) => [s.studentId, s]) : []);
  const byStudent = new Map(plan?.matches.map((m) => [m.student, slotById.get(m.slot)]));
  const reasons = new Map(plan?.waiting.map((w) => [w.student, w.reason]));
  const gain = (result?.optimized.matches.length || 0) - (result?.greedy.matches.length || 0);
  const columns = new Map(slots.map((s) => [s.mentor + '|' + slotStart(s), s]));
  const days = group(slots.flatMap((s) => (s.date ? [s.date] : []))).sort();
  const pct = students.length ? Math.round((count * 100) / students.length) : 0;
  const matches = (...str: (string | undefined)[]) =>
    str.join(' ').toLowerCase().includes(q.trim().toLowerCase());
  const filtered = students.filter(
    (s) =>
      (!waiting || reasons.has(s.id)) &&
      matches(s.name, s.id, s.topic, byStudent.get(s.id)?.mentor),
  );
  const visible = mentors.filter((m) =>
    slots.some(
      (s) => s.mentor === m && matches(m, s.topic, bySlot.get(s.id)?.name, bySlot.get(s.id)?.id),
    ),
  );
  const [kind, item] = dialog ?? ([undefined, undefined] as const);
  const currentInterview = kind === 'slot' ? live.get(bySlot.get(item.id)?.id ?? '') : undefined;
  const save = async (
    next: DriveInput | Promise<DriveInput>,
    action: string,
    reset = false,
    isUndo = false,
  ) => {
    if (busy || !editable) return;
    working(true);
    fail('');
    try {
      const changes = await next;
      const confirm = async (review?: Review['preview']) => {
        await workspace.save(changes, review);
        undo(isUndo ? null : data);
        close();
        search('');
        if (kind !== 'name') choose('optimized');
        if (reset) changePage('Schedule');
      };
      if (kind === 'name' && !data?.company) await confirm();
      else {
        const preview = await workspace.preview(changes);
        setReview({ action, preview, confirm: () => confirm(preview) });
      }
    } catch (e) {
      fail(errorMessage(e));
    } finally {
      working(false);
    }
  };
  const update = (patch: Partial<DriveInput>, action: string) =>
    data && save({ ...data, sample: false, ...patch }, action);
  const toggle = (target: Slot[]) => {
    const picked = new Set(target);
    const active = !target.some((t) => t.active);
    const label = target.length === 1 ? clock(slotStart(target[0])) : 'all slots';
    return update(
      { slots: slots.map((s) => (picked.has(s) ? { ...s, active } : s)) },
      (active ? 'Restore ' : 'Cancel ') + label + ' for ' + target[0].mentor,
    );
  };
  async function submit(e: Submit) {
    e.preventDefault();
    if (busy || !data) return;
    fail('');
    const f = new FormData(e.currentTarget);
    const get = (k: string) => String(f.get(k) || '').trim();
    try {
      if (kind === 'name') {
        if (!get('name')) throw Error('Enter a name.');
        return update({ name: get('name') }, 'Rename drive');
      }
      if (kind === 'import')
        return save(
          loadDriveSheets(f, data.name),
          'Replace students and slots in ' + data.name,
          true,
        );
      const hours = f.getAll('time').map(String),
        topic = get('topic');
      if (kind === 'student' && get('datedTimes')) {
        hours.push(
          ...get('datedTimes')
            .split('|')
            .map((t) => t.trim())
            .filter(Boolean),
        );
      }
      if (!hours.length) throw Error('Choose at least one available time.');
      if (kind === 'student') {
        const student = { name: get('name'), times: hours, topic, id: item?.id || 'ST-' + newId() };
        return update(
          {
            students: item
              ? students.map((s) => (s === item ? student : s))
              : [...students, student],
          },
          (item ? 'Edit availability for ' : 'Add student ') + student.name,
        );
      }
      return update(
        {
          slots: [
            ...slots,
            ...hours.map((time) => ({
              id: newId(),
              mentor: get('name'),
              ...(get('slotDate') && { date: get('slotDate') }),
              topic,
              time,
              active: true,
            })),
          ],
        },
        'Add interview slots for ' + get('name'),
      );
    } catch (e) {
      fail(errorMessage(e));
    }
  }
  const scheduleRows = students.map((s) => {
    const a = byStudent.get(s.id);
    return {
      student_id: s.id,
      name: s.name,
      topic: s.topic,
      mentor_id: a?.mentor || '',
      ...(data?.company && { interview_date: a?.date || '' }),
      start_time: a?.time || '',
      status: a ? 'Scheduled' : reasons.get(s.id),
    };
  });
  const exportCSV = (file: string, rows: object[]) => {
    const code = data?.company?.college.code;
    if (code)
      csv(
        code + '-' + file + '.csv',
        rows.map((row) => ({ college_code: code, ...row })),
      );
    else csv(file + '.csv', rows);
    close();
  };
  const toolbar = (
    <div className="actions">
      <label className="search">
        <Search />
        <input
          type="search"
          placeholder={page === 'Mentors' ? 'Find mentor' : 'Search by name'}
          value={q}
          onChange={(e) => search(e.target.value)}
        />
      </label>
      {editable && page !== 'Schedule' && !(data.company && page === 'Students') && (
        <button
          className="primary"
          onClick={() => open(page === 'Students' ? 'student' : 'mentor')}
        >
          <Plus />
          {page === 'Students' ? 'Add student' : 'Add slots'}
        </button>
      )}
    </div>
  );
  const list = (
    <div className="hscroll">
      <table className="roster driveRoster">
        <thead>
          <tr>
            <th>Student</th>
            <th>Topic</th>
            <th>Availability</th>
            <th>Assignment</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {filtered.map((s) => {
            const a = byStudent.get(s.id);
            return (
              <tr key={s.id}>
                <td>
                  <strong>{s.name}</strong>
                  <small>{s.id}</small>
                </td>
                <td>{s.topic}</td>
                <td>{s.times.map(clock).join(', ')}</td>
                <td>
                  {a ? (
                    a.mentor + ' · ' + clock(slotStart(a))
                  ) : (
                    <span className="reason">{reasons.get(s.id)}</span>
                  )}
                </td>
                <td>
                  <div className="row">
                    {!demo && !data?.company && data?.role === 'OWNER' && (
                      <button
                        className={s.login ? 'icon hasLogin' : 'icon'}
                        aria-label={'Student login for ' + s.name}
                        title={s.login ? 'Manage student login' : 'Create student login'}
                        onClick={() => open('login', s)}
                      >
                        <KeyRound />
                      </button>
                    )}
                    <button
                      hidden={!editable}
                      aria-label={'Edit ' + s.name}
                      className="icon"
                      onClick={() => open('student', s)}
                    >
                      <Pencil />
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
          {!filtered.length && (
            <tr>
              <td colSpan={5} className="empty">
                {waiting ? 'No students waiting here.' : 'No students found.'}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
  return (
    <>
      <nav>
        <div className="wrap">
          <div className="brand">
            <img src="/mark.svg" alt="" />
            SlotMatch
          </div>
          <div className="pages withLab">
            {navigation.map(([p, Icon]) => (
              <button key={p} className={page === p ? 'current' : ''} onClick={() => changePage(p)}>
                <Icon />
                {demo && p === 'College' ? 'Analytics' : p}
              </button>
            ))}
          </div>
          <div
            hidden={!data || !!demo}
            className="status"
            title={'Signed in as @' + workspace.username}
          >
            <CloudCheck />
            {busy
              ? kind === 'name'
                ? 'Saving…'
                : 'Checking…'
              : workspace.changed
                ? 'New version'
                : editable
                  ? 'Saved'
                  : 'View only'}
          </div>
          {prev && editable && page !== 'Algorithm Lab' && (
            <button
              className="icon"
              disabled={busy}
              aria-label="Undo last edit"
              title="Undo last edit"
              onClick={() => save(prev, 'Undo the last edit', true, true)}
            >
              <Undo2 />
            </button>
          )}
          {demo && (
            <button
              className="picker demoReset"
              aria-label="Reset demo"
              onClick={() => window.location.reload()}
            >
              <RotateCcw /> Reset demo
            </button>
          )}
          <button
            hidden={!data || !!demo}
            className="picker"
            aria-label="My drives"
            onClick={() => open('drives')}
          >
            <FolderOpen />
            My drives
          </button>
          <ThemeToggle />
        </div>
      </nav>
      <main className="wrap">
        {demo && (
          <div className="demoBanner">
            <span>
              <strong>Interactive demo</strong> Synthetic data · Changes stay in this tab.
            </span>
            <a href="https://github.com/prataparyan/SlotMatch" target="_blank" rel="noreferrer">
              View on GitHub
            </a>
          </div>
        )}
        {page === 'Algorithm Lab' ? (
          <AlgorithmLab request={workspace.campus} />
        ) : page === 'College' && demo ? (
          <PlacementAnalytics
            college={demo}
            workspace={{ ...workspace, open: async () => changePage('Schedule') }}
            back={() => changePage('Schedule')}
          />
        ) : page === 'College' ? (
          <College
            workspace={workspace}
            initial={data?.company && data.role === 'OWNER' ? data : null}
          />
        ) : !data ? (
          <section className="panel emptyDrives">
            <h1>No drives yet</h1>
            <p>Create a drive below or open College to manage placements.</p>
            <DrivePanel workspace={workspace} drive={null} />
          </section>
        ) : (
          <>
            {workspace.changed && (
              <div className="notice" role="status">
                This drive has changed. Reload before editing.{' '}
                <button onClick={workspace.refresh}>
                  <RefreshCw />
                  Reload latest
                </button>
              </div>
            )}
            {workspace.old && (
              <div className="notice">
                A schedule from the previous version is still in this browser.
                <button onClick={() => open('drives')}>Review import</button>
              </div>
            )}
            {!dialog && problem && <p className="alert">{problem}</p>}
            <section className="title">
              <div>
                <div className="row">
                  <h1>{data.name}</h1>
                  <button
                    className="icon"
                    hidden={!editable}
                    aria-label="Rename drive"
                    onClick={() => open('name')}
                  >
                    <Pencil />
                  </button>
                </div>
                <div className="meta">
                  {data.company && (
                    <span className="demo">
                      {data.company.name} · {data.company.college.code}
                      {days.length > 1
                        ? ' · ' + days.length + ' days'
                        : ' · ' + (days[0] || data.interviewDate || 'Date pending')}
                    </span>
                  )}
                  {data.sample && <span className="demo">Sample drive</span>}
                  <Clock3 />
                  30 min sessions <span>·</span> {students.length}{' '}
                  {students.length === 1 ? 'student' : 'students'}
                </div>
              </div>
              <div className="actions">
                {data.company && editable && (
                  <button
                    disabled={busy}
                    onClick={() => save(data, 'Check availability across company drives')}
                  >
                    <RefreshCw /> Review matches
                  </button>
                )}
                {!demo && data.role === 'OWNER' && (
                  <button onClick={() => open('share')}>
                    <UsersRound />
                    Share
                  </button>
                )}
                {data.company && data.role === 'OWNER' && (
                  <button onClick={() => changePage('College')}>
                    <GraduationCap />
                    Manage shortlist
                  </button>
                )}
                <button
                  hidden={!!demo || !editable || !!data.company}
                  onClick={() => open('import')}
                >
                  <Upload />
                  Import Excel or CSV
                </button>
                <button className="primary" onClick={() => open('export')} disabled={!plan}>
                  <Download />
                  Export
                </button>
              </div>
            </section>
            {data.fixed && (
              <div className="notice">
                Interview times and mentors come from the company sheet. The college owner can
                replace it from College.
              </div>
            )}
            {plan && (
              <>
                <section className="summary">
                  <div className="coverage">
                    <div>
                      <span>Scheduled students</span>
                      <b>
                        {count} <i>/ {students.length}</i>
                      </b>
                    </div>
                    <div className="ring" style={{ '--percent': pct + '%' } as React.CSSProperties}>
                      <strong>{pct}%</strong>
                    </div>
                  </div>
                  <button
                    className="stat"
                    onClick={() => {
                      changePage('Schedule');
                      wait(true);
                    }}
                  >
                    <span className="tile amber">
                      <Clock3 />
                    </span>
                    <span>
                      Waitlisted<b>{plan.waiting.length}</b>
                    </span>
                  </button>
                  <button className="stat" onClick={() => changePage('Mentors')}>
                    <span className="tile blue">
                      <UserRoundCheck />
                    </span>
                    <span>
                      Active mentors
                      <b>{group(slots.filter((s) => s.active).map((s) => s.mentor)).length}</b>
                    </span>
                  </button>
                  <button
                    className="stat match"
                    hidden={data.fixed}
                    onClick={() => open('compare')}
                  >
                    <span className="tile green">
                      <ChartNoAxesColumn />
                    </span>
                    <span>
                      Gain over greedy
                      <b>
                        +{gain} <i>students</i>
                      </b>
                    </span>
                    <ArrowUpRight />
                  </button>
                </section>
                {page === 'Schedule' &&
                  mode === 'optimized' &&
                  data.role === 'OWNER' &&
                  !data.fixed &&
                  plan.waiting.length > 0 && (
                    <CapacityPanel
                      key={data.id + '-' + data.version}
                      drive={data}
                      workspace={workspace}
                      disabled={busy || workspace.changed}
                      applied={() => {
                        undo(data);
                        changePage('Schedule');
                      }}
                    />
                  )}
                <section className="panel">
                  {page === 'Schedule' && mode === 'optimized' && live.size > 0 && (
                    <div className="liveBar">
                      {!demo && <Connection online={workspace.online} />}
                      <span hidden={!!demo}>
                        {data.live.filter((s) => s.checkedIn && s.phase === 'scheduled').length}{' '}
                        checked in
                      </span>
                      <span>
                        {data.live.filter((s) => s.phase === 'running').length} in progress
                      </span>
                      <span>
                        {data.live.filter((s) => s.phase === 'completed').length} completed
                      </span>
                      {data.role !== 'VIEWER' && (
                        <small>Open a booked slot to update its status.</small>
                      )}
                    </div>
                  )}
                  <header className="tools">
                    {page === 'Schedule' ? (
                      <div className="tabs">
                        <button className={!waiting ? 'selected' : ''} onClick={() => wait(false)}>
                          <CalendarDays />
                          Timetable
                        </button>
                        <button className={waiting ? 'selected' : ''} onClick={() => wait(true)}>
                          Waitlist <em>{plan.waiting.length}</em>
                        </button>
                      </div>
                    ) : (
                      <h2>
                        {page} <em>{page === 'Mentors' ? mentors.length : students.length}</em>
                      </h2>
                    )}
                    {toolbar}
                    {page === 'Schedule' && (
                      <button
                        className="compare"
                        hidden={data.fixed}
                        onClick={() => open('compare')}
                      >
                        <ArrowLeftRight />
                        {mode === 'optimized' ? 'Optimized' : 'Greedy'}
                      </button>
                    )}
                  </header>
                  {page === 'Schedule' && !waiting ? (
                    visible.length ? (
                      <div className="hscroll">
                        <table className="grid">
                          <thead>
                            <tr>
                              <th>
                                <div className="row">
                                  <Clock3 />
                                  Time
                                </div>
                              </th>
                              {visible.map((m) => {
                                const i = mentors.indexOf(m);
                                return (
                                  <th key={m}>
                                    <button
                                      className={'mentor color' + (i % 5)}
                                      onClick={() => {
                                        changePage('Mentors');
                                        search(m);
                                      }}
                                    >
                                      <span className="avatar">{initials(m)}</span>
                                      <div>
                                        {m}
                                        <small>
                                          {group(
                                            slots.filter((s) => s.mentor === m).map((s) => s.topic),
                                          ).join(' · ')}
                                        </small>
                                      </div>
                                    </button>
                                  </th>
                                );
                              })}
                            </tr>
                          </thead>
                          <tbody>
                            {hours.map((t) => (
                              <tr key={t}>
                                <td>
                                  {t.length > 5 && <small>{dayLabel(t.slice(0, 10))}</small>}
                                  {clock(t.slice(-5))}
                                </td>
                                {visible.map((m) => {
                                  const s = columns.get(m + '|' + t),
                                    student = s && bySlot.get(s.id);
                                  return (
                                    <td key={m}>
                                      {s ? (
                                        <button
                                          disabled={
                                            !editable &&
                                            !(
                                              data.role !== 'VIEWER' &&
                                              student &&
                                              mode === 'optimized'
                                            )
                                          }
                                          onClick={() => open('slot', s)}
                                          className={
                                            'card color' +
                                            (mentors.indexOf(m) % 5) +
                                            (!s.active ? ' off' : !student ? ' free' : '')
                                          }
                                        >
                                          {student ? (
                                            <>
                                              <strong>{student.name}</strong>
                                              <small>{student.id}</small>
                                              {live.has(student.id) &&
                                                (live.get(student.id)!.checkedIn ||
                                                  live.get(student.id)!.delay > 0 ||
                                                  live.get(student.id)!.phase !== 'scheduled') && (
                                                  <LiveBadge state={live.get(student.id)!} />
                                                )}
                                            </>
                                          ) : s.active ? (
                                            <>
                                              <Plus />
                                              Open slot
                                            </>
                                          ) : (
                                            <>
                                              <CalendarOff />
                                              Cancelled
                                            </>
                                          )}
                                        </button>
                                      ) : (
                                        <span className="dash">—</span>
                                      )}
                                    </td>
                                  );
                                })}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className="empty">
                        {q ? 'No matching sessions.' : 'Add mentor slots and students to start.'}{' '}
                        <button hidden={!editable} onClick={() => open('mentor')}>
                          Add slots
                        </button>
                      </div>
                    )
                  ) : page === 'Mentors' ? (
                    <div className="mentors">
                      {visible.map((m) => {
                        const ms = slots.filter((s) => s.mentor === m);
                        return (
                          <section key={m}>
                            <h3>{m}</h3>
                            <div className="chips">
                              {ms.map((s) => (
                                <button
                                  className={!s.active ? 'off' : ''}
                                  key={s.id}
                                  disabled={!editable}
                                  onClick={() => open('slot', s)}
                                >
                                  {s.topic} · {clock(slotStart(s))}
                                  {!s.active ? ' (off)' : ''}
                                </button>
                              ))}
                            </div>
                            <button hidden={!editable} onClick={() => open('confirmMentor', ms)}>
                              {ms.some((s) => s.active) ? 'Cancel all' : 'Restore all'}
                            </button>
                          </section>
                        );
                      })}
                      {!visible.length && <div className="empty">No mentors here yet.</div>}
                    </div>
                  ) : (
                    list
                  )}
                </section>
                <footer hidden={data.fixed}>
                  {mode === 'optimized' ? 'Maximum matching' : 'First-fit greedy'} ·{' '}
                  {data.result.edges} eligible pairs{' '}
                  <button onClick={() => open('compare')}>
                    Compare algorithms <ArrowRight />
                  </button>
                </footer>
              </>
            )}
          </>
        )}
      </main>
      {kind && data && (
        <Dialog
          title={kind === 'confirmMentor' ? item[0].mentor : titles[kind]}
          close={() => {
            if (!busy) close();
          }}
        >
          {kind === 'login' && data.role === 'OWNER' && (
            <StudentLoginPanel student={item} workspace={workspace} close={close} />
          )}
          {kind === 'compare' && result && (
            <>
              <p>
                Same availability, two strategies. Greedy takes the first available slot. The
                optimized plan uses Hopcroft–Karp for a new timetable and min-cost max-flow to keep
                existing appointments when rescheduling.
              </p>
              {(['greedy', 'optimized'] as const).map((k) => (
                <button
                  key={k}
                  onClick={() => {
                    choose(k);
                    close();
                  }}
                  className={'bar ' + (k === mode ? 'chosen' : '')}
                >
                  <span>
                    {k === 'greedy' ? 'Greedy' : 'Optimized'}{' '}
                    <b>
                      {result[k].matches.length} / {students.length}
                    </b>
                  </span>
                  <div>
                    <i
                      style={{
                        width:
                          (100 * result[k].matches.length) / Math.max(1, students.length) + '%',
                      }}
                    />
                  </div>
                  <small>{mode === k ? 'Currently displayed' : 'Show this schedule'}</small>
                </button>
              ))}
              <p>
                SlotMatch schedules as many students as possible, then keeps as many original
                interviews as it can. Students see only the optimized plan.
              </p>
              <button
                className="full"
                onClick={() => {
                  close();
                  changePage('Algorithm Lab');
                }}
              >
                Open Algorithm Lab <FlaskConical />
              </button>
            </>
          )}
          {(kind === 'student' || kind === 'mentor' || kind === 'name' || kind === 'import') && (
            <form onSubmit={submit} onChange={kind === 'import' ? () => fail('') : undefined}>
              {kind === 'import' ? (
                <>
                  <p>
                    Choose two Excel (.xlsx) or CSV files, up to 1 MB each. Importing replaces this
                    drive’s students and interview slots for everyone.
                  </p>
                  <FileInput
                    name="students"
                    label="Students"
                    info="Include student_id or enrollment_id, topic and available_times (e.g. 09:00|09:30)."
                  >
                    <span className="row">
                      Samples
                      <a href="/Students.xlsx" download>
                        Excel
                      </a>
                      <a href="/students.csv" download>
                        CSV
                      </a>
                    </span>
                  </FileInput>
                  <FileInput
                    name="slots"
                    label="Interview slots"
                    info="Include slot_id, mentor_id, topic and start_time. Use one row per slot."
                  >
                    <span className="row">
                      Samples
                      <a href="/Interviewers.xlsx" download>
                        Excel
                      </a>
                      <a href="/slots.csv" download>
                        CSV
                      </a>
                    </span>
                  </FileInput>
                  <p>
                    Only eligible, shortlisted students are scheduled. Use <strong>College</strong>{' '}
                    to save email addresses and link student accounts.
                  </p>
                </>
              ) : (
                <>
                  <label>
                    {kind === 'name'
                      ? 'Drive name'
                      : kind === 'student'
                        ? 'Student name'
                        : 'Mentor name'}
                    <input
                      name="name"
                      required
                      maxLength={60}
                      readOnly={kind === 'student' && !!data.company}
                      defaultValue={kind === 'name' ? data.name : item?.name}
                      placeholder="Full name"
                    />
                  </label>
                  {kind !== 'name' && (
                    <>
                      <label>
                        Topic
                        <input
                          name="topic"
                          required
                          maxLength={35}
                          list="topics"
                          defaultValue={item?.topic || topics[0]}
                        />
                      </label>
                      <datalist id="topics">
                        {group([...topics, ...slots.map((s) => s.topic)]).map((t) => (
                          <option key={t} value={t} />
                        ))}
                      </datalist>
                      {kind === 'mentor' && data.company && (
                        <label>
                          Interview date
                          <input
                            name="slotDate"
                            type="date"
                            required
                            defaultValue={data.interviewDate || days[0] || ''}
                          />
                        </label>
                      )}
                      <label>
                        Available start times
                        {kind === 'student' && data.company ? ' (every day)' : ''}
                      </label>
                      <div className="checks">
                        {[...times.slice(16), ...times.slice(0, 16)].map((t) => (
                          <label key={t}>
                            <input
                              type="checkbox"
                              name="time"
                              value={t}
                              defaultChecked={item?.times.includes(t)}
                            />
                            {clock(t)}
                          </label>
                        ))}
                      </div>
                      {kind === 'student' && data.company && (
                        <label>
                          Additional times on specific dates
                          <input
                            name="datedTimes"
                            placeholder="2027-01-15 10:00|2027-01-16 11:00"
                            defaultValue={item?.times.filter((t) => t.includes(' ')).join('|')}
                          />
                          <small>Clear daily times above to use only these dates.</small>
                        </label>
                      )}
                    </>
                  )}
                </>
              )}
              <div className="foot">
                {item && !data.company && (
                  <button
                    type="button"
                    className="danger"
                    disabled={busy}
                    onClick={() =>
                      update(
                        { students: students.filter((s) => s !== item) },
                        'Remove ' + item.name,
                      )
                    }
                  >
                    <Trash2 />
                    Remove
                  </button>
                )}
                <button disabled={busy} className="primary">
                  <Check />
                  {kind === 'name' ? 'Save changes' : busy ? 'Checking…' : 'Preview changes'}
                </button>
              </div>
            </form>
          )}
          {kind === 'slot' && (
            <>
              <h3>
                {item.mentor} · {clock(slotStart(item))}
              </h3>
              <p>
                {item.topic} · {bySlot.get(item.id)?.name || (item.active ? 'Open' : 'Cancelled')}
              </p>
              {currentInterview && data.role !== 'VIEWER' && (
                <InterviewPanel
                  key={currentInterview.liveId}
                  state={currentInterview}
                  interview={workspace.interview}
                  demo={!!demo}
                />
              )}
              {editable && (!currentInterview || currentInterview.phase === 'scheduled') && (
                <>
                  {bySlot.has(item.id) && (
                    <button className="full" onClick={() => open('student', bySlot.get(item.id))}>
                      Edit student availability <ChevronRight />
                    </button>
                  )}
                  <button className="full" disabled={busy} onClick={() => toggle([item])}>
                    {item.active ? 'Preview cancellation' : 'Preview restoration'}{' '}
                    <ArrowLeftRight />
                  </button>
                  <button
                    className="full danger"
                    disabled={busy}
                    onClick={() =>
                      update(
                        { slots: slots.filter((s) => s !== item) },
                        'Remove ' + clock(slotStart(item)) + ' for ' + item.mentor,
                      )
                    }
                  >
                    Remove slot <Trash2 />
                  </button>
                </>
              )}
            </>
          )}
          {kind === 'confirmMentor' && (
            <>
              <p>
                This will {item.some((s) => s.active) ? 'cancel' : 'restore'} all slots for this
                mentor and recalculate assignments.
              </p>
              <button className="primary" disabled={busy} onClick={() => toggle(item)}>
                Preview changes
              </button>
            </>
          )}
          {kind === 'export' && (
            <>
              {(
                [
                  ['Schedule', scheduleRows],
                  [
                    'Students',
                    students.map((s) => ({
                      student_id: s.id,
                      name: s.name,
                      topic: s.topic,
                      available_times: s.times.join('|'),
                    })),
                  ],
                  [
                    'Slots',
                    slots.map((s) => ({
                      slot_id: s.id,
                      ...(data.company && { interview_date: s.date || '' }),
                      mentor_id: s.mentor,
                      topic: s.topic,
                      start_time: s.time,
                      active: s.active,
                    })),
                  ],
                ] satisfies [string, object[]][]
              ).map(([name, rows]) => (
                <button
                  key={name}
                  className="full"
                  disabled={!rows.length}
                  onClick={() => exportCSV(name, rows)}
                >
                  {name} <Download />
                </button>
              ))}
            </>
          )}
          {kind === 'drives' && <DrivePanel workspace={workspace} drive={data} />}
          {kind === 'share' && data.role === 'OWNER' && (
            <SharePanel workspace={workspace} drive={data} />
          )}
          {problem && (
            <p role="alert" className="alert">
              {problem}
            </p>
          )}
        </Dialog>
      )}
      {review && <RescheduleDialog review={review} back={() => setReview(null)} demo={!!demo} />}
    </>
  );
}
