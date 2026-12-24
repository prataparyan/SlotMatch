import {
  errorMessage,
  type AuditPage,
  type Drive,
  type DriveInput,
  type DriveSummary,
  type LiveAction,
  type Session,
  type StudentLogin,
  type SchedulePreview,
} from '../shared.ts';
import type { Submit, WorkspaceActions, WorkspaceProps, Action } from './workspaceTypes.ts';
import React, { useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronRight,
  Check,
  ArrowRight,
  LockKeyhole,
  LogOut,
  CalendarPlus,
  History,
  UserRoundPlus,
  Database,
  Upload,
  UsersRound,
  Trash2,
} from 'lucide-react';
import { api, useDialog } from './utils.ts';
import { StudentAccess, Placements } from './CampusStudent.tsx';
import { StudentHome } from './Student.tsx';
import { PasswordButton } from './PasswordButton.tsx';
import { ThemeToggle } from './ThemeToggle.tsx';
import { demo } from './data.ts';
import { campuses, shortCampusName } from './collegeDirectory.ts';
import { campusOwner } from './campusOwner.ts';
import { useLiveUpdates, studentUpdate, liveLabel } from './live.ts';
import './live.css';

const roleName = { OWNER: 'Owner', COORDINATOR: 'Coordinator', VIEWER: 'Viewer' };
export function roster({ students, slots, name, sample }: DriveInput): DriveInput {
  return { students, slots, name, sample };
}
function legacy(): DriveInput | null {
  try {
    const value = JSON.parse(localStorage.getItem('slotmatch-drive-v1') ?? 'null');
    if (
      Array.isArray(value?.students) &&
      Array.isArray(value?.slots) &&
      JSON.stringify(value) !== JSON.stringify(demo)
    )
      return value;
  } catch {}
  return null;
}

function SignIn({
  connect,
  expired,
  isolated,
}: {
  connect: () => Promise<void>;
  expired: boolean;
  isolated: boolean;
}) {
  const [campus, setCampus] = useState<'' | 'login' | 'verify'>('');
  const [code, selectCode] = useState('');
  const [register, setRegister] = useState(false);
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  async function submit(e: Submit) {
    e.preventDefault();
    const input = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      await api(register ? 'register' : 'login', 'POST', Object.fromEntries(input));
      await connect();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="entryPage">
      <ThemeToggle />
      <div className="loginPanel">
        <section className="intro">
          <div className="brand">
            <img src="/mark.svg" alt="" />
            SlotMatch
          </div>
          <h1>One timetable for your interview team.</h1>
          <p>
            Match students with available mentors, handle cancellations and share the updated
            schedule.
          </p>
          <div className="illustration" aria-hidden="true">
            <div className="sampleRow">
              <b>Time</b>
              <b>DSA</b>
              <b>Web</b>
            </div>
            {[
              ['09:00', 'Ananya', 'Neel'],
              ['09:30', 'Aditya', 'Riya'],
              ['10:00', 'Meera', 'Arya'],
            ].map(([time, a, b]) => (
              <div className="sampleRow" key={time}>
                <span>{time}</span>
                <span>{a}</span>
                <span>{b}</span>
              </div>
            ))}
          </div>
        </section>
        {campus ? (
          <StudentAccess connect={connect} initial={campus} back={() => setCampus('')} />
        ) : (
          <section className="loginForm">
            <div className="loginIcon">{register ? <UserRoundPlus /> : <LockKeyhole />}</div>
            <h2>{register ? 'Create your account' : 'Sign in to SlotMatch'}</h2>
            <p>
              {register
                ? 'Your account starts with a sample interview drive.'
                : isolated
                  ? 'Choose your college and use your organizer or issued student login.'
                  : 'Use your organizer or issued student username.'}
            </p>
            {expired && <p className="alert">Your session ended. Please sign in again.</p>}
            <form onSubmit={submit} key={String(register)}>
              {isolated && (
                <label>
                  College
                  <select
                    required
                    name="college"
                    value={code}
                    onChange={(e) => {
                      selectCode(e.target.value);
                      setError('');
                    }}
                  >
                    <option value="">Select your college</option>
                    {campuses.map((c) => (
                      <option key={c.code} value={c.code}>
                        {shortCampusName(c)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Username
                <input
                  required
                  name="username"
                  onChange={(e) => {
                    if (!isolated || register) return;
                    const owner = campuses.find(
                      (c) => campusOwner(c.code) === e.target.value.trim().toLowerCase(),
                    );
                    if (owner) selectCode(owner.code);
                  }}
                  minLength={3}
                  maxLength={32}
                  pattern="[a-zA-Z0-9_]+"
                  title="Letters, numbers or underscores"
                  placeholder="Your username"
                  autoComplete="username"
                />
              </label>
              <label>
                Password
                <input
                  required
                  name="password"
                  type="password"
                  minLength={10}
                  maxLength={128}
                  autoComplete={register ? 'new-password' : 'current-password'}
                  placeholder={register ? 'At least 10 characters' : 'Your password'}
                />
              </label>
              {error && (
                <p className="alert" role="alert">
                  {error}
                </p>
              )}
              <button className="primary" disabled={busy}>
                {busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'}
                <ArrowRight />
              </button>
            </form>
            <button
              className="switchAuth"
              disabled={busy}
              onClick={() => {
                setRegister(!register);
                setError('');
              }}
            >
              {register ? 'Already registered? Sign in' : 'Create an account'}
            </button>
            {!register && (
              <div className="portalChoices">
                <button className="full" onClick={() => setCampus('login')}>
                  Student sign in <ChevronRight />
                </button>
                <button className="textAction" onClick={() => setCampus('verify')}>
                  Register as a student
                </button>
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  );
}

export function Workspace({
  children,
}: {
  children: (drive: Drive | null, workspace: WorkspaceActions) => React.ReactNode;
}) {
  const [isolated, setIsolated] = useState(false);
  const [account, setAccount] = useState<Session | null>(null),
    [drive, setDrive] = useState<Drive | null>(null);
  const [error, setError] = useState(''),
    [expired, setExpired] = useState(false);
  const [changed, setChanged] = useState(false),
    [old, setOld] = useState(legacy);
  const [generation, key] = useState(0);
  const [refreshRevision, refreshReports] = useState(0);
  const [deleted, setDeleted] = useState('');
  const [notice, setNotice] = useState('');
  const requestId = useRef(0);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 6500);
    return () => clearTimeout(timer);
  }, [notice]);
  const epoch = useRef(0);
  useEffect(() => {
    if (!deleted) return;
    const timer = setTimeout(() => setDeleted(''), 4500);
    return () => clearTimeout(timer);
  }, [deleted]);
  function reset(reason: boolean) {
    epoch.current++;
    setNotice('');
    setDeleted('');
    setDrive(null);
    setAccount({ username: null, drives: [] });
    setChanged(false);
    setError('');
    setExpired(reason);
    history.replaceState(null, '', location.pathname);
  }
  function display(record: Drive | null, remount = false) {
    epoch.current++;
    setDrive(record);
    setChanged(false);
    setError('');
    history.replaceState(null, '', record ? '#' + record.id : location.pathname);
    if (remount) key((n) => n + 1);
  }
  async function connect() {
    const token = ++epoch.current;
    setError('');
    try {
      const session = await api<Session>('session');
      if (token !== epoch.current) return;
      setIsolated(!!session.isolated);
      if (!session.username) {
        reset(false);
        return;
      }
      if (session.role === 'STUDENT') {
        history.replaceState(null, '', location.pathname);
        setAccount(session);
        setExpired(false);
        setDrive(null);
        return;
      }
      const active =
        session.drives.find((d) => d.id === location.hash.slice(1)) || session.drives[0];
      const record = active ? await api<Drive>('drives/' + active.id) : null;
      if (token !== epoch.current) return;
      setAccount(session);
      setExpired(false);
      display(record, true);
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  useEffect(() => {
    connect();
  }, []);
  async function refreshLive() {
    if (!account?.username) return;
    const request = ++requestId.current;
    const token = epoch.current;
    const current = () => request === requestId.current && token === epoch.current;
    const session = await api<Session>('session');
    if (!current()) return;
    if (
      session.username !== account.username ||
      session.role !== account.role ||
      session.campusCode !== account.campusCode
    ) {
      reset(true);
      return;
    }
    if (session.role === 'STUDENT') {
      if (account.role === 'STUDENT') {
        const update = studentUpdate(account, session);
        if (update) setNotice(update);
      }
      setAccount(session);
      return;
    }
    // College reports include changes outside the currently open drive.
    refreshReports((n) => n + 1);
    if (!drive) {
      if (session.drives.length) await connect();
      return;
    }
    const summary = session.drives.find((d) => d.id === drive.id);
    if (!summary) {
      await connect();
      return;
    }
    if (summary.version !== drive.version) {
      // Keep open forms on their original version. The editor can explicitly reload.
      setChanged(true);
      return;
    }
    const status = await api<Pick<Drive, 'live' | 'version'>>('drives/' + drive.id + '/interviews');
    if (!current()) return;
    if (status.version !== drive.version) {
      setChanged(true);
      return;
    }
    const previous = new Map(drive.live.map((x) => [x.studentId, x.liveId]));
    const change = status.live.find((x) => previous.get(x.studentId) !== x.liveId);
    if (change) {
      const person = drive.students.find((s) => s.id === change.studentId);
      if (person) setNotice(person.name + ' · ' + liveLabel(change));
      setDrive({ ...drive, live: status.live });
    }
  }
  const online = useLiveUpdates(
    account?.username ? [account.campusCode, account.username, account.role].join('/') : '',
    refreshLive,
  );
  const alert = notice && (
    <div className="liveNotice" role="status">
      {notice}
      <button aria-label="Dismiss notification" onClick={() => setNotice('')}>
        ×
      </button>
    </div>
  );
  async function interview(id: string, action: LiveAction, minutes?: number) {
    try {
      await api('interviews/' + id, 'POST', { action, minutes });
    } finally {
      await refreshLive();
    }
  }

  if (error)
    return (
      <main className="wrap entryError">
        <ThemeToggle />
        <p className="alert">{error}</p>
        <button onClick={connect}>Retry</button>
      </main>
    );
  if (!account)
    return (
      <div className="entryPage">
        <ThemeToggle />
        <span role="status">Opening SlotMatch…</span>
      </div>
    );
  if (!account.username) return <SignIn connect={connect} expired={expired} isolated={isolated} />;
  async function logout() {
    await send('logout', 'POST', {});
    reset(false);
  }
  async function changePassword(currentPassword: string, newPassword: string) {
    await send('change-password', 'POST', { currentPassword, newPassword });
  }
  if (account.role === 'STUDENT') {
    const { student } = account;
    const actions = { logout, changePassword, online, interview };
    return (
      <>
        {'placements' in student ? (
          <Placements student={student} {...actions} />
        ) : (
          <StudentHome student={student} {...actions} />
        )}
        {alert}
      </>
    );
  }
  async function send<T = unknown>(path: string, method?: string, payload?: unknown): Promise<T> {
    try {
      return await api<T>(path, method, payload);
    } catch (e) {
      if (e instanceof Error && 'status' in e) {
        if (e.status === 401) reset(true);
        if (e.status === 403 || e.status === 409 || e.status === 404) setChanged(true);
      }
      throw e;
    }
  }
  async function create(data: DriveInput) {
    const record = await send<Drive>('drives', 'POST', roster(data));
    display(record, true);
    if (data === old) setOld(null);
  }
  function currentDrive() {
    if (!drive) throw Error('Choose a drive first.');
    return drive;
  }
  const controls: WorkspaceActions = {
    online,
    refreshRevision,
    interview,
    isolated,
    username: account.username,
    campus: send,
    old: isolated ? null : old,
    create,
    refresh: connect,
    logout,
    changePassword,
    studentLogin: async (studentId, action) => {
      const drive = currentDrive();
      const result = await send<StudentLogin>('drives/' + drive.id + '/student-login', 'POST', {
        studentId,
        action,
        version: drive.version,
      });
      const students = drive.students.map((s) =>
        s.id === studentId ? { ...s, login: result.username ?? undefined } : s,
      );
      display({ ...drive, version: result.version, students });
      return result;
    },
    list: async () => {
      const session = await send<Session>('session');
      if (!session.username || session.role === 'STUDENT') throw Error('Sign in as an organizer.');
      return session.drives;
    },
    deleteDrive: async ({ id, version, name }) => {
      await send('drives/' + id, 'DELETE', { version });
      await connect();
      setDeleted(name);
    },
    open: async (id) => display(await send<Drive>('drives/' + id), true),
    preview: (data, calendarVersion) => {
      const { id, version } = currentDrive();
      return send<SchedulePreview>('drives/' + id + '/preview', 'POST', {
        ...roster(data),
        version,
        calendarVersion,
      });
    },
    save: async (data, preview) => {
      const { id, version } = currentDrive();
      display(
        await send<Drive>('drives/' + id, 'PUT', {
          ...roster(data),
          version,
          calendarVersion: preview?.calendarVersion,
          lockedIds: preview?.lockedIds,
        }),
      );
    },
    share: async (username, role) => {
      const { id, version } = currentDrive();
      display(await send<Drive>('drives/' + id + '/members', 'PUT', { username, role, version }));
    },
    changed,
  };
  return (
    <React.Fragment key={generation}>
      {children(drive, controls)}
      {alert}
      {deleted && (
        <div className="driveToast" role="status">
          <Check /> Deleted “{deleted}”
        </div>
      )}
    </React.Fragment>
  );
}

function DeleteDriveDialog({
  drive,
  close,
  onDelete,
}: {
  drive: DriveSummary;
  close: () => void;
  onDelete: WorkspaceActions['deleteDrive'];
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dialog = useDialog(() => {
    if (!busy) close();
  });
  async function confirm() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onDelete(drive);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }
  return (
    <dialog {...dialog} aria-labelledby="deleteTitle" aria-describedby="deleteDetails">
      <div className="dialog deleteDialog">
        <header>
          <span>
            <Trash2 />
          </span>
          <h2 id="deleteTitle">Delete “{drive.name}”?</h2>
        </header>
        <div id="deleteDetails">
          {drive.company && (
            <strong>
              {drive.company.name} · {drive.company.college.code}
              {drive.interviewDate && ' · ' + drive.interviewDate}
            </strong>
          )}
          <p>
            {drive.company
              ? 'Everyone will lose access to this drive. Its applications, interview slots and assignments will be permanently deleted.'
              : 'This will permanently delete this drive’s student list, interview slots and assignments. Logins issued for this drive will stop working.'}
          </p>
          <p>College rosters, registered student accounts and other drives will stay intact.</p>
          <strong>This action cannot be undone.</strong>
        </div>
        {error && (
          <p role="alert" className="alert">
            {error}
          </p>
        )}
        <div className="foot">
          <button autoFocus disabled={busy} onClick={close}>
            Cancel
          </button>
          <button className="deleteConfirm" disabled={busy || !!error} onClick={confirm}>
            <Trash2 />
            {busy ? 'Deleting…' : 'Delete permanently'}
          </button>
        </div>
      </div>
    </dialog>
  );
}

function ActivityLog({ workspace }: Pick<WorkspaceProps, 'workspace'>) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState<AuditPage | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function load(cursor?: string) {
    setBusy(true);
    setError('');
    try {
      const result = await workspace.campus<AuditPage>(
        'audit' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''),
      );
      setPage((previous) =>
        cursor && previous ? { ...result, events: [...previous.events, ...result.events] } : result,
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="activityLog">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="activityRecords"
        onClick={() => {
          if (!open && !busy) {
            setPage(null);
            void load();
          }
          setOpen(!open);
        }}
      >
        <History /> Activity log <ChevronRight />
      </button>
      <div id="activityRecords" hidden={!open} aria-busy={busy}>
        <p>Recent changes to drives and colleges you own.</p>
        {page?.events.length === 0 && <p>No changes recorded yet.</p>}
        {page?.events.map((event) => (
          <article key={event.id}>
            <strong>{event.action}</strong> · {event.target}
            {event.detail && <div>{event.detail}</div>}
            <small>
              {event.actor === 'Student' ? 'Student' : '@' + event.actor} ·{' '}
              <time dateTime={event.createdAt}>{new Date(event.createdAt).toLocaleString()}</time> ·
              v{event.version}
            </small>
          </article>
        ))}
        {busy && <p role="status">Loading activity…</p>}
        {error && <p role="alert">{error}</p>}
        {!busy && (error || page?.nextCursor) && (
          <button type="button" onClick={() => load(page?.nextCursor ?? undefined)}>
            {error ? 'Try again' : 'Show older changes'}
          </button>
        )}
      </div>
    </section>
  );
}

export function DrivePanel({ workspace, drive }: WorkspaceProps) {
  const [list, setList] = useState<DriveSummary[]>([]);
  const [selected, setSelected] = useState<DriveSummary | null>(null);
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  async function run(fn: Action) {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    run(async () => setList(await workspace.list()));
  }, []);
  return (
    <div className="drivePanel">
      <div className="userRow">
        <div>
          <b>@{workspace.username}</b>
          <PasswordButton changePassword={workspace.changePassword} disabled={busy} />
        </div>
        <button onClick={() => run(workspace.logout)} disabled={busy}>
          <LogOut />
          Sign out
        </button>
      </div>
      <ActivityLog workspace={workspace} />
      <div className="driveList">
        {list.map((d) => (
          <div key={d.id} className="driveRow">
            <button
              className="full"
              disabled={busy}
              onClick={() => run(() => workspace.open(d.id))}
            >
              <span>
                {d.name}
                <small>
                  {roleName[d.role]} · @{d.owner}
                  {d.company && ' · ' + d.company.college.code}
                  {d.interviewDate && ' · ' + d.interviewDate}
                </small>
              </span>
              {drive?.id === d.id ? <Check /> : <ChevronRight />}
            </button>
            {d.role === 'OWNER' && (
              <button
                className="deleteDrive"
                aria-label={'Delete drive ' + d.name}
                title="Delete drive"
                disabled={busy}
                onClick={() => setSelected(d)}
              >
                <Trash2 /> Delete
              </button>
            )}
          </div>
        ))}
      </div>
      {selected &&
        createPortal(
          <DeleteDriveDialog
            drive={selected}
            onDelete={workspace.deleteDrive}
            close={() => setSelected(null)}
          />,
          document.body,
        )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const name = String(new FormData(e.currentTarget).get('name') ?? '');
          run(() => workspace.create({ name, students: [], slots: [] }));
        }}
      >
        <label>
          New drive name
          <input name="name" required maxLength={60} placeholder="e.g. January mock interviews" />
        </label>
        <button className="full primary" disabled={busy}>
          <CalendarPlus />
          Create drive
        </button>
      </form>
      <button className="full" disabled={busy} onClick={() => run(() => workspace.create(demo))}>
        Create sample drive <Database />
      </button>
      {workspace.old && (
        <div className="legacy">
          <p>
            Found a previous drive in this browser with {workspace.old.students.length} students.
            Import it into @{workspace.username} as a new drive. The browser copy stays intact.
          </p>
          <button
            className="full"
            disabled={busy}
            onClick={() => run(() => workspace.create(workspace.old!))}
          >
            Import browser drive <Upload />
          </button>
        </div>
      )}
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function SharePanel({ workspace, drive }: WorkspaceProps & { drive: Drive }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function assign(username: string, role: FormDataEntryValue | null) {
    if (role !== 'VIEWER' && role !== 'COORDINATOR' && role !== 'REMOVE')
      return setError('Invalid access level.');
    setBusy(true);
    setError('');
    try {
      await workspace.share(username, role);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <p>
        Share with a registered SlotMatch user on this server. Coordinators can edit the roster.
        Viewers can read and export it.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          assign(String(f.get('username') ?? ''), f.get('role'));
        }}
      >
        <label>
          Username
          <input required maxLength={32} name="username" placeholder="Their username" />
        </label>
        <div className="accessRow">
          <select name="role" aria-label="Access level">
            <option value="VIEWER">Viewer</option>
            <option value="COORDINATOR">Coordinator</option>
          </select>
          <button className="primary" disabled={busy}>
            <UsersRound />
            Share drive
          </button>
        </div>
      </form>
      {error && (
        <p role="alert" className="alert">
          {error}
        </p>
      )}
      <div className="accessRow">
        <b>@{drive.owner}</b> Owner
      </div>
      {drive.members?.map((m) => (
        <div className="accessRow" key={m.username}>
          <b>@{m.username}</b>
          <select
            aria-label={'Role for ' + m.username}
            disabled={busy}
            value={m.role}
            onChange={(e) => assign(m.username, e.target.value)}
          >
            <option value="VIEWER">Viewer</option>
            <option value="COORDINATOR">Coordinator</option>
          </select>
          <button className="danger" disabled={busy} onClick={() => assign(m.username, 'REMOVE')}>
            Remove
          </button>
        </div>
      ))}
    </div>
  );
}
