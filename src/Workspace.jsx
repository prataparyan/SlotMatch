import React, { useEffect, useState, useRef } from 'react';
import {
  ChevronRight,
  Check,
  ArrowRight,
  LockKeyhole,
  LogOut,
  CalendarPlus,
  UserRoundPlus,
  Database,
  Upload,
  UsersRound,
} from 'lucide-react';
import { api } from './utils.js';
import { StudentAccess, Placements } from './CampusStudent.jsx';
import { StudentHome } from './Student.jsx';
import { PasswordButton } from './PasswordButton.jsx';
import { demo } from './data.js';
import { campuses } from './collegeDirectory.js';
import { campusOwner } from './campusOwner.js';

const roleName = { OWNER: 'Owner', COORDINATOR: 'Coordinator', VIEWER: 'Viewer' };
export function roster({ students, slots, name, sample }) {
  return { students, slots, name, sample };
}
function legacy() {
  try {
    const value = JSON.parse(localStorage.getItem('slotmatch-drive-v1'));
    if (
      Array.isArray(value?.students) &&
      Array.isArray(value?.slots) &&
      JSON.stringify(value) !== JSON.stringify(demo)
    )
      return value;
  } catch {}
  return null;
}

function SignIn({ connect, expired, isolated }) {
  const [campus, setCampus] = useState('');
  const [code, selectCode] = useState('');
  const [register, setRegister] = useState(false);
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    const input = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      await api(register ? 'register' : 'login', 'POST', Object.fromEntries(input));
      await connect();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="entryPage">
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
                        {c.code === 'JIIT-NOIDA' ? 'JIIT Noida' : c.name}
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

export function Workspace({ children }) {
  const [isolated, setIsolated] = useState(false);
  const [account, setAccount] = useState(null),
    [drive, setDrive] = useState(null);
  const [error, setError] = useState(''),
    [expired, setExpired] = useState(false);
  const [changed, setChanged] = useState(false),
    [old, setOld] = useState(legacy);
  const [generation, key] = useState(0);
  const epoch = useRef(0);
  function reset(reason) {
    epoch.current++;
    setDrive(null);
    setAccount({ username: null });
    setChanged(false);
    setError('');
    setExpired(reason);
    history.replaceState(null, '', location.pathname);
  }
  function display(record, remount = false) {
    epoch.current++;
    setDrive(record);
    setChanged(false);
    setError('');
    history.replaceState(null, '', '#' + record.id);
    if (remount) key((n) => n + 1);
  }
  async function connect() {
    const token = ++epoch.current;
    setError('');
    try {
      const session = await api('session');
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
      const record = await api('drives/' + active.id);
      if (token !== epoch.current) return;
      setAccount(session);
      setExpired(false);
      display(record, true);
    } catch (e) {
      setError(e.message);
    }
  }
  useEffect(() => {
    connect();
  }, []);
  useEffect(() => {
    if (!drive && account?.role !== 'STUDENT') return;
    let cancelled = false;
    async function refresh() {
      if (document.hidden) return;
      const token = epoch.current;
      try {
        const session = await api('session');
        if (cancelled || token !== epoch.current) return;
        if (
          session.username !== account.username ||
          session.role !== account.role ||
          session.campusCode !== account.campusCode
        ) {
          reset(true);
          return;
        }
        if (session.role === 'STUDENT') {
          setAccount(session);
          return;
        }
        const current = session.drives.find((d) => d.id === drive.id);
        if (!current) {
          setDrive(null);
          await connect();
          return;
        }
        setAccount(session);
        if (current.version !== drive.version) setChanged(true);
      } catch {
        /* Edits still require a successful versioned write. */
      }
    }
    const timer = setInterval(refresh, 15000);
    window.addEventListener('focus', refresh);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [drive, account?.username, account?.role, account?.campusCode]);

  if (error)
    return (
      <main className="wrap">
        <p className="alert">{error}</p>
        <button onClick={connect}>Retry</button>
      </main>
    );
  if (!account)
    return (
      <div className="entryPage" role="status">
        Opening SlotMatch…
      </div>
    );
  if (!account.username) return <SignIn connect={connect} expired={expired} isolated={isolated} />;
  async function logout() {
    await send('logout', 'POST', {});
    reset(false);
  }
  function changePassword(currentPassword, newPassword) {
    return send('change-password', 'POST', { currentPassword, newPassword });
  }
  if (account.role === 'STUDENT') {
    const Dashboard = account.student.placements ? Placements : StudentHome;
    return <Dashboard student={account.student} logout={logout} changePassword={changePassword} />;
  }
  if (!drive) return <div role="status">Opening drive…</div>;
  async function send(path, method, payload) {
    try {
      return await api(path, method, payload);
    } catch (e) {
      if (e.status === 401) reset(true);
      if ([403, 409, 404].includes(e.status)) setChanged(true);
      throw e;
    }
  }
  async function create(data) {
    const record = await send('drives', 'POST', roster(data));
    display(record, true);
    if (data === old) setOld(null);
  }
  const target = 'drives/' + drive.id;
  const controls = {
    isolated,
    username: account.username,
    campus: send,
    old: isolated ? null : old,
    create,
    refresh: connect,
    logout,
    changePassword,
    studentLogin: async (studentId, action) => {
      const result = await send(target + '/student-login', 'POST', {
        studentId,
        action,
        version: drive.version,
      });
      const students = drive.students.map((s) =>
        s.id === studentId ? { ...s, login: result.username } : s,
      );
      display({ ...drive, version: result.version, students });
      return result;
    },
    list: async () => (await send('session')).drives,
    open: async (id) => display(await send('drives/' + id), true),
    save: async (data) =>
      display(await send(target, 'PUT', { ...roster(data), version: drive.version })),
    share: async (username, role) =>
      display(await send(target + '/members', 'PUT', { username, role, version: drive.version })),
    changed,
  };
  return <React.Fragment key={generation}>{children(drive, controls)}</React.Fragment>;
}

export function DrivePanel({ workspace, drive }) {
  const [list, setList] = useState([]);
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  async function run(fn) {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e.message);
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
      <div className="driveList">
        {list.map((d) => (
          <button
            className="full"
            key={d.id}
            disabled={busy}
            onClick={() => run(() => workspace.open(d.id))}
          >
            <span>
              {d.name}
              <small>
                {roleName[d.role]} · @{d.owner}
              </small>
            </span>
            {drive.id === d.id ? <Check /> : <ChevronRight />}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const name = new FormData(e.target).get('name');
          run(() => workspace.create({ name, students: [], slots: [] }));
        }}
      >
        <label>
          New drive name
          <input name="name" required maxLength="60" placeholder="e.g. January mock interviews" />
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
            onClick={() => run(() => workspace.create(workspace.old))}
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

export function SharePanel({ workspace, drive }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function assign(username, role) {
    setBusy(true);
    setError('');
    try {
      await workspace.share(username, role);
    } catch (e) {
      setError(e.message);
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
          assign(f.get('username'), f.get('role'));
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
      {drive.members.map((m) => (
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
