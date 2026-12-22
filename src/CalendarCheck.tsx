import { useState } from 'react';
import { CalendarCheck2, Clock3, AlertTriangle } from 'lucide-react';
import type { CollegeDetails, ScheduleConflict } from '../shared.ts';
import { clock } from './data.ts';
import './calendar.css';

function Conflict({ hit }: { hit: ScheduleConflict }) {
  return (
    <div className="conflictRow">
      <strong>
        {hit.name} · {hit.id}
      </strong>
      <span>
        {clock(hit.requested)}{' '}
        {hit.reason === 'Break'
          ? 'leaves too little time between interviews'
          : 'overlaps another interview'}
        . {hit.company} · {clock(hit.booked)}
      </span>
      {hit.alternative ? (
        <b>Proposed slot · {clock(hit.alternative)}</b>
      ) : hit.suggested ? (
        <span>
          Calendar opening · {clock(hit.suggested)}. Check with the student and interviewer before
          adding this time.
        </span>
      ) : (
        <span>Try another day or request more availability.</span>
      )}
    </div>
  );
}

export function CalendarReport({
  conflicts,
  blocked,
  minutes,
}: {
  conflicts: ScheduleConflict[];
  blocked: boolean;
  minutes: number;
}) {
  if (!conflicts.length)
    return (
      <p className="calendarClear">
        <CalendarCheck2 /> No conflicting bookings · {minutes} min break
      </p>
    );
  return (
    <div className="calendarReport">
      <strong>
        <AlertTriangle /> {conflicts.length}{' '}
        {conflicts.length === 1 ? 'student has' : 'students have'} conflicting options
      </strong>
      <p>
        {blocked
          ? 'Fixed times cannot be moved automatically. Correct the sheet and preview again.'
          : 'Conflicting times were excluded from matching. One example is shown per student.'}{' '}
        Minimum break · {minutes} min.
      </p>
      <div className="conflictList" tabIndex={0}>
        {conflicts.map((hit) => (
          <Conflict key={hit.id} hit={hit} />
        ))}
      </div>
    </div>
  );
}

export function CollegeCalendar({
  college,
  busy,
  save,
  selectDrive,
}: {
  college: CollegeDetails;
  busy: boolean;
  save: (value: number) => void;
  selectDrive: (id: string) => void;
}) {
  const [value, setValue] = useState(String(college.breakMinutes));
  const undated = college.drives.filter(
    (d) => !d.interviewDate && d.applications.some((a) => a.slot && !a.slot.date),
  );
  return (
    <section className="panel calendarPanel" aria-label="Interview calendar">
      <div className="calendarBar">
        <div>
          <h3>
            <CalendarCheck2 /> Cross-company scheduling
          </h3>
          <small>
            30-minute interviews · {college.breakMinutes} min break ·{' '}
            {college.conflicts.length
              ? college.conflicts.length + ' conflicts to review'
              : 'No booking conflicts'}
          </small>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save(Number(value));
          }}
        >
          <label>
            <Clock3 /> Minimum break
            <input
              aria-label="Minimum break in minutes"
              type="number"
              min="0"
              max="180"
              step="1"
              required
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />{' '}
            min
          </label>
          <button disabled={busy || value === '' || Number(value) === college.breakMinutes}>
            Save break
          </button>
        </form>
      </div>
      {!!undated.length && (
        <p className="calendarHint">
          Date pending for {undated.map((d) => d.name).join(', ')}. These appointments hold their
          times on every day until you date the drive under Update sheet.
        </p>
      )}
      {!!college.conflicts.length && (
        <div className="calendarReport">
          <strong>
            <AlertTriangle /> Review existing bookings
          </strong>
          <p>Choose a drive to update its sheet or open its timetable and review matches.</p>
          <div className="conflictList">
            {college.conflicts.map((hit) => (
              <div key={JSON.stringify([hit.id, hit.driveId, hit.otherDriveId])}>
                <Conflict hit={hit} />
                <div className="actions">
                  <button onClick={() => selectDrive(hit.driveId)}>Review {hit.drive}</button>
                  <button onClick={() => selectDrive(hit.otherDriveId)}>
                    Review {hit.company}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
