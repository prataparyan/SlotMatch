import { useState } from 'react';
import { Check, Clock3, Play, RotateCcw, Wifi, WifiOff } from 'lucide-react';
import { errorMessage, type LiveAction, type LiveInterview } from '../shared.ts';
import type { StudentActions } from './workspaceTypes.ts';
import { liveLabel } from './live.ts';

export function Connection({ online }: { online: boolean }) {
  return (
    <span className={'liveConnection' + (online ? '' : ' offline')}>
      {online ? <Wifi /> : <WifiOff />}
      {online ? 'Live updates' : 'Reconnecting…'}
    </span>
  );
}

type Props = { state: LiveInterview; interview: StudentActions['interview'] };

export function LiveBadge({ state }: { state: LiveInterview }) {
  return (
    <span
      className={
        'liveBadge ' +
        (state.delay
          ? 'late'
          : state.checkedIn && state.phase === 'scheduled'
            ? 'present'
            : state.phase)
      }
    >
      {liveLabel(state)}
    </span>
  );
}

function useAction({ state, interview }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function act(action: LiveAction, minutes?: number) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await interview(state.liveId, action, minutes);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return { act, busy, error };
}

export function CheckIn(props: Props) {
  const { state } = props;
  const { act, busy, error } = useAction(props);
  return (
    <div className="studentCheck">
      <LiveBadge state={state} />
      {state.phase === 'scheduled' && !state.checkedIn && (
        <button className="primary" disabled={busy} onClick={() => act('check-in')}>
          <Check /> {busy ? 'Checking in…' : 'Check in'}
        </button>
      )}
      {error && (
        <small role="alert" className="danger">
          {error}
        </small>
      )}
    </div>
  );
}

export function InterviewPanel(props: Props & { demo?: boolean }) {
  const { state } = props;
  const [delay, setDelay] = useState(String(state.delay || 10));
  const { act, busy, error } = useAction(props);
  const [resetting, reset] = useState(false);
  return (
    <section className="interviewPanel">
      <div className="row">
        <strong>Interview status</strong>
        <LiveBadge state={state} />
      </div>
      {state.phase === 'scheduled' && (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void act('delay', Number(delay));
            }}
          >
            <label>
              Delay in minutes
              <input
                type="number"
                min={1}
                max={180}
                required
                value={delay}
                onChange={(e) => setDelay(e.target.value)}
              />
            </label>
            <button disabled={busy || Number(delay) === state.delay}>
              <Clock3 /> Report delay
            </button>
          </form>
          <small>
            {props.demo
              ? 'The delay appears on this sample timetable.'
              : 'Students see the delay alongside their booked time.'}
          </small>
          {state.delay > 0 && (
            <button className="full" disabled={busy} onClick={() => act('delay', 0)}>
              Clear delay
            </button>
          )}
          <button className="full primary" disabled={busy} onClick={() => act('start')}>
            Start interview <Play />
          </button>
        </>
      )}
      {state.phase === 'running' && (
        <button className="full primary" disabled={busy} onClick={() => act('complete')}>
          Mark completed <Check />
        </button>
      )}
      {state.phase !== 'scheduled' && <small>Reset this interview before rescheduling it.</small>}
      {(state.phase !== 'scheduled' || state.checkedIn) &&
        (resetting ? (
          <div>
            <p>Return to scheduled and clear check-in and delay?</p>
            <div className="row">
              <button onClick={() => reset(false)}>Back</button>
              <button disabled={busy} onClick={() => act('reset')}>
                Confirm reset
              </button>
            </div>
          </div>
        ) : (
          <button className="full" onClick={() => reset(true)}>
            Reset status <RotateCcw />
          </button>
        ))}
      {error && (
        <p role="alert" className="alert">
          {error}
        </p>
      )}
    </section>
  );
}
