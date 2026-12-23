import { useState } from 'react';
import { ArrowRight, Check, X } from 'lucide-react';
import { errorMessage, type InterviewState, type SchedulePreview } from '../shared.ts';
import { dayLabel } from './CampusStudent.tsx';
import { clock } from './data.ts';
import { CalendarReport } from './CalendarCheck.tsx';
import { slotStart } from '../shared.ts';
import { useDialog } from './utils.ts';
import './reschedule.css';

export interface Review {
  action: string;
  preview: SchedulePreview;
  confirm: () => Promise<void>;
}

function AppointmentLabel({ value }: { value: InterviewState }) {
  if (value === 'absent') return <span className="missingBooking">Off roster</span>;
  if (value === 'waitlisted') return <span className="waitingBooking">Waitlisted</span>;
  return (
    <span>
      {clock(slotStart(value))}
      <small>
        {value.mentor} · {value.topic}
      </small>
    </span>
  );
}

export function ScheduleImpact({ preview }: { preview: SchedulePreview }) {
  const { before, after, unchanged, waiting, changes } = preview;
  const moved = changes.filter(
    (c) => typeof c.from === 'object' && typeof c.to === 'object',
  ).length;
  const waitlisted = changes.filter((c) => c.to === 'waitlisted').length;
  const promoted = changes.filter(
    (c) => c.from === 'waitlisted' && typeof c.to === 'object',
  ).length;
  return (
    <>
      <div className="planTotals">
        <div>
          <small>Scheduled</small>
          <strong>
            {before} <ArrowRight aria-label="to" /> {after}
          </strong>
        </div>
        <div>
          <small>Unchanged</small>
          <strong>{unchanged}</strong>
        </div>
        <div>
          <small>Rescheduled</small>
          <strong>{moved}</strong>
        </div>
      </div>
      <p>
        <b>{after - unchanged - moved}</b> newly scheduled · <b>{waitlisted}</b> newly waitlisted ·{' '}
        <b>{waiting}</b> total on waitlist
        {promoted > 0 && (
          <>
            <br />
            <b>{promoted}</b> promoted from the waitlist after confirmation
          </>
        )}
      </p>
      {changes.length ? (
        <div className="planChanges" tabIndex={0} role="region" aria-label="Changed appointments">
          <div className="planHead">
            <span>Student</span>
            <span>Current</span>
            <span>Proposed</span>
          </div>
          {changes.map(({ id, name, from, to }) => (
            <div key={JSON.stringify([id, name])}>
              <span>
                {name}
                <small>{id}</small>
              </span>
              <AppointmentLabel value={from} />
              <AppointmentLabel value={to} />
            </div>
          ))}
        </div>
      ) : (
        <p className="samePlan">No student assignments will change.</p>
      )}
    </>
  );
}

export function RescheduleDialog({
  review,
  back,
  demo = false,
}: {
  review: Review;
  back: () => void;
  demo?: boolean;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const { action, preview, confirm } = review;
  const { previousDate, date } = preview;
  const dismiss = () => {
    if (!saving) back();
  };
  async function apply() {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await confirm();
      back();
    } catch (e) {
      setError(errorMessage(e));
      setSaving(false);
    }
  }
  return (
    <dialog {...useDialog(dismiss)} className="reschedule" aria-label="Rescheduling preview">
      <div className="dialog">
        <header>
          <h2>Rescheduling preview</h2>
          <button className="icon" aria-label="Close preview" onClick={dismiss} disabled={saving}>
            <X />
          </button>
        </header>
        <p>{action}</p>
        {date !== previousDate && (
          <p>
            Default interview date changes from {dayLabel(previousDate) || 'unconfirmed'} to{' '}
            {dayLabel(date) || 'unconfirmed'}.
          </p>
        )}
        {preview.conflicts && (
          <CalendarReport
            conflicts={preview.conflicts}
            blocked={!!preview.blocked}
            minutes={preview.breakMinutes ?? 0}
          />
        )}
        {!preview.blocked && (
          <>
            <ScheduleImpact preview={preview} />
            <small>
              {demo
                ? 'Confirm to update this tab’s sample timetable.'
                : 'Students will see the updated schedule only after you confirm.'}
            </small>
          </>
        )}
        {error && (
          <p role="alert" className="alert">
            {error}
          </p>
        )}
        <div className="foot">
          <button onClick={dismiss} disabled={saving}>
            Back
          </button>
          {!preview.blocked && (
            <button className="primary" onClick={apply} disabled={saving}>
              <Check /> {saving ? 'Saving…' : 'Confirm changes'}
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}
