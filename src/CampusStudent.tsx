import type { StudentActions, Submit } from './workspaceTypes.ts';
import { errorMessage, type Campus, type CollegeStudent, type PlacementStatus } from '../shared.ts';
import { useState, useEffect } from 'react';
import {
  ArrowRight,
  GraduationCap,
  CheckCircle2,
  CalendarDays,
  Building2,
  Clock3,
} from 'lucide-react';
import { api } from './utils.ts';
import { StudentNav } from './Student.tsx';
import { CheckIn, Connection } from './LiveInterview.tsx';
import { namedCampus, shortCampusName } from './collegeDirectory.ts';
import { clock, times } from './data.ts';

type StudentStep = 'login' | 'verify' | 'password';

export const statusNames = {
  SCHEDULED: 'Scheduled',
  WAITLISTED: 'Waitlisted',
  APPLIED: 'Under review',
  REJECTED: 'Not shortlisted',
  NOT_APPLIED: 'Not applied',
  INELIGIBLE: 'Ineligible',
  SHORTLISTED: 'Shortlisted',
};
export const dayLabel = (value: string | null) =>
  value
    ? new Date(value + 'T00:00:00').toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : '';
export function Status({ value }: { value: PlacementStatus }) {
  return <span className={'appStatus ' + value}>{statusNames[value]}</span>;
}

export function StudentAccess({
  connect,
  initial,
  back,
}: {
  connect: () => Promise<void>;
  initial: StudentStep;
  back: () => void;
}) {
  const [step, setStep] = useState(initial);
  const [colleges, setColleges] = useState<Campus[] | null>(null);
  const [details, setDetails] = useState({ college: '', enrollmentId: '', name: '' });
  const [by, setBy] = useState('name');
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const login = step === 'login',
    verify = step === 'verify';
  const change = (key: keyof typeof details, value: string) => {
    setError('');
    setDetails((d) => ({ ...d, [key]: value }));
  };
  const next = (s: StudentStep) => {
    setStep(s);
    setError('');
  };
  function loadColleges() {
    setError('');
    setColleges(null);
    api<Campus[]>('colleges')
      .then((list) => {
        setColleges(list);
        if (list.length === 1) change('college', list[0].code);
      })
      .catch((e) => {
        setColleges([]);
        setError(errorMessage(e));
      });
  }
  useEffect(() => {
    loadColleges();
  }, []);
  async function submit(e: Submit) {
    e.preventDefault();
    const input = Object.fromEntries(new FormData(e.currentTarget));
    if (!login && !verify && input.password !== input.confirm) {
      setError('Passwords must match.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (verify) {
        await api('students/verify', 'POST', details);
        next('password');
        return;
      }
      if (login)
        await api('students/login', 'POST', {
          college: details.college,
          by,
          identifier: input.identifier,
          password: input.password,
        });
      else await api('students/register', 'POST', { ...details, password: input.password });
      await connect();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  const match = colleges?.find((c) => c.code === details.college);
  return (
    <section className="loginForm campusAccess">
      <div className="loginIcon">
        <GraduationCap />
      </div>
      <h2>
        {login ? 'Student sign in' : verify ? 'Register as a student' : 'Create your password'}
      </h2>
      <p>
        {login
          ? 'See your latest applications and interview times.'
          : verify
            ? 'Use the details on your college roster.'
            : 'Your details match the college roster.'}
      </p>
      {!login && <div className="demoNote">Demo only · Email verification is off.</div>}
      <form key={step} onSubmit={submit}>
        {step !== 'password' ? (
          <label>
            College
            <select
              required
              name="college"
              value={details.college}
              onChange={(e) => change('college', e.target.value)}
            >
              <option value="">{colleges ? 'Select your college' : 'Loading…'}</option>
              {colleges?.map((c) => (
                <option key={c.code} value={c.code}>
                  {namedCampus(c.code) ? shortCampusName(c) : c.name + ' · ' + c.code}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <div className="verifiedRow">
            <CheckCircle2 />
            <div>
              <strong>{details.name}</strong>
              <small>
                {match && shortCampusName(match)} · {details.enrollmentId}
              </small>
            </div>
          </div>
        )}
        {colleges?.length === 0 && (
          <div>
            {!error && (
              <p>No colleges are set up yet. Ask the placement team to add your college.</p>
            )}
            <button type="button" className="textAction" onClick={loadColleges}>
              Refresh colleges
            </button>
          </div>
        )}
        {verify && (
          <>
            <label>
              Enrollment ID
              <input
                required
                maxLength={60}
                name="enrollmentId"
                value={details.enrollmentId}
                placeholder="e.g. 20"
                onChange={(e) => change('enrollmentId', e.target.value)}
              />
            </label>
            <label>
              Full name
              <input
                required
                maxLength={60}
                name="name"
                autoComplete="name"
                value={details.name}
                placeholder="As listed by your college"
                onChange={(e) => change('name', e.target.value)}
              />
            </label>
          </>
        )}
        {login && (
          <>
            <label>
              {by === 'name' ? 'Full name' : 'Enrollment ID'}
              <input
                key={by}
                required
                name="identifier"
                maxLength={60}
                autoComplete="username"
                placeholder={by === 'name' ? 'Your registered name' : 'Your enrollment ID'}
              />
            </label>
            <button
              type="button"
              className="textAction"
              onClick={() => {
                setBy(by === 'name' ? 'id' : 'name');
                setError('');
              }}
            >
              Use {by === 'name' ? 'enrollment ID' : 'full name'} instead
            </button>
          </>
        )}
        {!verify && (
          <label>
            Password
            <input
              name="password"
              type="password"
              required
              minLength={10}
              maxLength={128}
              autoComplete={login ? 'current-password' : 'new-password'}
              placeholder={login ? 'Your password' : 'At least 10 characters'}
            />
          </label>
        )}
        {step === 'password' && (
          <label>
            Confirm password
            <input
              name="confirm"
              type="password"
              required
              minLength={10}
              maxLength={128}
              autoComplete="new-password"
            />
          </label>
        )}
        {error && (
          <p className="alert" role="alert">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy || !match}>
          {busy
            ? 'Please wait…'
            : login
              ? 'Sign in'
              : verify
                ? 'Check my details'
                : 'Create student account'}{' '}
          <ArrowRight />
        </button>
      </form>
      <button
        disabled={busy}
        className="switchAuth"
        onClick={() => next(login ? 'verify' : 'login')}
      >
        {login ? 'Register as a student' : 'Already registered? Sign in'}
      </button>
      {step === 'password' ? (
        <button className="switchAuth subtle" disabled={busy} onClick={() => next('verify')}>
          Edit my details
        </button>
      ) : (
        <button className="switchAuth subtle" disabled={busy} onClick={back}>
          Sign in with a username
        </button>
      )}
    </section>
  );
}

export function Placements({
  student,
  online,
  interview,
  logout,
  changePassword,
}: StudentActions & { student: CollegeStudent }) {
  const { placements, eligible, name, college, id } = student;
  const [filter, setFilter] = useState('all'),
    [error, setError] = useState('');
  const scheduled = placements.filter((p) => p.slot);
  const selected = filter === 'all' ? placements : scheduled;
  const ordered = [...selected].sort(
    (a, b) =>
      Number(!!b.slot) - Number(!!a.slot) ||
      (a.date || '9999').localeCompare(b.date || '9999') ||
      (a.slot?.time || '').localeCompare(b.slot?.time || ''),
  );
  return (
    <>
      <StudentNav logout={logout} changePassword={changePassword} onError={setError} />
      <main className="wrap myPlacements">
        {error && <p className="alert">{error}</p>}
        <div className="campusHeading">
          <div>
            <div className="row campusEyebrow">
              <GraduationCap />
              {college.name} · {college.code}
            </div>
            <h1>{name}</h1>
            <p>
              Enrollment ID {id} ·{' '}
              {eligible ? 'Eligible for placements' : 'Not currently eligible for placements'}
            </p>
          </div>
          <div className="interviewTotal">
            <CalendarDays />
            <div>
              <strong>{scheduled.length}</strong>{' '}
              {scheduled.length === 1 ? 'interview booking' : 'interview bookings'}
            </div>
          </div>
        </div>
        <section className="panel">
          <header className="tools">
            <h2>My placements</h2>
            <Connection online={online} />
            <div className="tabs">
              <button
                className={filter === 'all' ? 'selected' : ''}
                onClick={() => setFilter('all')}
              >
                All companies
              </button>
              <button
                className={filter === 'scheduled' ? 'selected' : ''}
                onClick={() => setFilter('scheduled')}
              >
                Scheduled
              </button>
            </div>
          </header>
          {ordered.map((p) => (
            <article key={p.id} className="placementRow">
              <div className="companyTitle">
                <span className="companyIcon">
                  <Building2 />
                </span>
                <div>
                  <strong>{p.company}</strong>
                  <small>{p.drive !== p.company ? p.drive : p.topic || 'Placement drive'}</small>
                </div>
              </div>
              <div>
                {p.slot ? (
                  <>
                    <div className="row">
                      <Clock3 />
                      <b>
                        {clock(p.slot.time)} – {clock(times[(times.indexOf(p.slot.time) + 1) % 48])}
                      </b>
                    </div>
                    <small>{dayLabel(p.date) || 'Date to be confirmed'}</small>
                  </>
                ) : (
                  dayLabel(p.date)
                )}
              </div>
              <div>
                {p.slot && (
                  <>
                    <b>{p.slot.mentor}</b>
                    <small>Interviewer{p.drive !== p.company ? ' · ' + p.topic : ''}</small>
                  </>
                )}
              </div>
              {p.live ? (
                <CheckIn state={p.live} interview={interview} />
              ) : (
                <Status value={p.status} />
              )}
            </article>
          ))}
          {!ordered.length && (
            <div className="empty">
              {filter === 'all'
                ? 'Your college hasn’t added any company drives yet.'
                : 'No interviews scheduled yet.'}
            </div>
          )}
        </section>
        <p>Your college updates these records. Changes appear here automatically.</p>
      </main>
    </>
  );
}
