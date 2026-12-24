import type { StudentActions, WorkspaceActions } from './workspaceTypes.ts';
import { errorMessage, type IssuedStudent, type Student, type StudentLogin } from '../shared.ts';
import { useState } from 'react';
import { CheckCircle2, Clock3, KeyRound, LogOut, UserRound, BookOpen } from 'lucide-react';
import { times, clock } from './data.ts';
import { PasswordButton } from './PasswordButton.tsx';
import { ThemeToggle } from './ThemeToggle.tsx';
import { CheckIn, Connection } from './LiveInterview.tsx';

export function StudentNav({
  logout,
  changePassword,
  onError,
}: Pick<StudentActions, 'logout' | 'changePassword'> & { onError: (message: string) => void }) {
  return (
    <nav>
      <div className="wrap studentNav">
        <div className="brand">
          <img src="/mark.svg" alt="" />
          SlotMatch
        </div>
        <div className="row">
          <PasswordButton changePassword={changePassword} />
          <button onClick={() => logout().catch((err) => onError(err.message))}>
            <LogOut />
            Sign out
          </button>
        </div>
        <ThemeToggle />
      </div>
    </nav>
  );
}

export function StudentHome({
  student,
  interview,
  online,
  logout,
  changePassword,
}: StudentActions & { student: IssuedStudent }) {
  const { name, id, drive, topic, slot } = student;
  const [error, setError] = useState('');
  const end = slot && times[(times.indexOf(slot.time) + 1) % times.length];
  return (
    <>
      <StudentNav logout={logout} changePassword={changePassword} onError={setError} />
      <main className="appointment">
        {error && (
          <p className="alert" role="alert">
            {error}
          </p>
        )}
        <div className="row">
          <span className="demo">Student</span>
          {name} · {id}
        </div>
        <div className="liveHeading">
          <h1>My interview</h1>
          <Connection online={online} />
        </div>
        <section aria-live="polite">
          <div className="sessionTime">
            <div className="row">
              {slot ? <CheckCircle2 /> : <Clock3 />}
              {slot ? 'Interview time' : 'Waitlisted'}
            </div>
            {slot ? (
              <>
                <h2>
                  {clock(slot.time)} – {clock(end!)}
                </h2>
                <span>30 minutes</span>
              </>
            ) : (
              <h2>Waiting for an available slot</h2>
            )}
          </div>
          <div className="sessionDetails">
            <h3>{drive}</h3>
            {student.live && <CheckIn state={student.live} interview={interview} />}
            <dl>
              <div>
                <dt>
                  <BookOpen />
                  Topic
                </dt>
                <dd>{topic}</dd>
              </div>
              <div>
                <dt>
                  <UserRound />
                  Mentor
                </dt>
                <dd>{slot?.mentor || 'Pending'}</dd>
              </div>
            </dl>
          </div>
        </section>
        <p>
          Schedule changes appear here automatically. Contact your coordinator if you need a
          different time.
        </p>
      </main>
    </>
  );
}

export function StudentLoginPanel({
  student,
  workspace,
  close,
}: {
  student: Student;
  workspace: WorkspaceActions;
  close: () => void;
}) {
  const [issued, setIssued] = useState<Extract<StudentLogin, { password: string }> | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function manage() {
    setError('');
    setBusy(true);
    try {
      const result = await workspace.studentLogin(student.id, student.login ? 'revoke' : 'create');
      if (result.password) setIssued(result);
      else close();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="studentCredentials">
      <h3>
        {student.name} · {student.id}
      </h3>
      {issued ? (
        <>
          <p>Share these details privately with {student.name}. The password is shown only once.</p>
          <label>
            Username
            <input readOnly value={issued.username} onFocus={(e) => e.target.select()} />
          </label>
          <label>
            Password
            <input readOnly value={issued.password} onFocus={(e) => e.target.select()} />
          </label>
          <button className="primary full" onClick={close}>
            Done
          </button>
        </>
      ) : (
        <>
          {student.login ? (
            <p>
              Revoking access signs @{student.login} out immediately. You can create a new login
              afterwards. The interview stays scheduled.
            </p>
          ) : (
            <p>
              This student will see only their own interview or waitlist status in the optimized
              schedule. Use the regular SlotMatch sign-in page.
            </p>
          )}
          <button className="full" disabled={busy} onClick={manage}>
            {student.login ? 'Revoke student login' : 'Create student login'} <KeyRound />
          </button>
        </>
      )}
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
