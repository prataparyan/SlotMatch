import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Check, Lightbulb, RefreshCw, X } from 'lucide-react';
import {
  errorMessage,
  slotStart,
  type CapacityPlan,
  type Drive,
  type ExtraSlot,
  type SchedulePreview,
} from '../shared.ts';
import type { WorkspaceActions } from './workspaceTypes.ts';
import { clock, times } from './data.ts';
import { useDialog } from './utils.ts';
import { ScheduleImpact } from './RescheduleDialog.tsx';
import './capacity.css';

type Props = {
  drive: Drive;
  workspace: WorkspaceActions;
  disabled: boolean;
  applied: () => void;
};
const slotsLabel = (count: number) => count + (count === 1 ? ' slot' : ' slots');
const percent = (count: number, total: number) =>
  (count === total ? 100 : Math.min(99, Math.round((count * 100) / total))) + '%';

function grouped(suggestions: ExtraSlot[]) {
  const groups = new Map<string, { label: string; count: number }>();
  for (const slot of suggestions) {
    const label = slot.topic + ' · ' + clock(slotStart(slot));
    const key = label.toLowerCase();
    const group = groups.get(key);
    if (group) group.count++;
    else groups.set(key, { label, count: 1 });
  }
  return [...groups.values()];
}

export function CapacityPanel(props: Props) {
  const { drive, workspace, disabled } = props;
  const [plan, setPlan] = useState<CapacityPlan>();
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [refresh, retry] = useState(0);
  useEffect(() => {
    let active = true;
    setError('');
    workspace
      .campus<CapacityPlan>('drives/' + drive.id + '/capacity')
      .then((result) => {
        if (!active) return;
        if (result.version !== drive.version)
          throw Error('This drive changed. Reload the latest version.');
        setPlan(result);
      })
      .catch((err) => {
        if (active) setError(errorMessage(err));
      });
    return () => {
      active = false;
    };
  }, [drive.id, drive.version, refresh]);

  if (!plan)
    return (
      <section className="panel capacity" role="status">
        {error || 'Checking the waitlist against available slots…'}
        {error && (
          <button onClick={() => retry(refresh + 1)}>
            <RefreshCw /> Retry
          </button>
        )}
      </section>
    );
  const current = drive.result.optimized.matches.length;
  const projected = plan.baseline + plan.suggestions.length;
  const groups = grouped(plan.suggestions);
  const recovered = plan.baseline - current;
  return (
    <section className="panel capacity" aria-label="Scheduling recommendations">
      <div className="capacityInfo">
        <h3>
          <Lightbulb /> Scheduling recommendations
        </h3>
        {groups.length > 0 && (
          <div className="capacityChips">
            {groups.slice(0, 3).map(({ label, count }) => (
              <span key={label}>
                {slotsLabel(count)} · {label}{' '}
                <b>
                  +{count} {count === 1 ? 'student' : 'students'}
                </b>
              </span>
            ))}
            {groups.length > 3 && <small>+{groups.length - 3} more</small>}
          </div>
        )}
        {plan.bottlenecks.length > 0 && (
          <details className="capacityReasons">
            <summary>Why these slots?</summary>
            {plan.bottlenecks.map(({ topic, students, slots, starts }) => (
              <p key={topic}>
                <strong>{topic}</strong> · {students} {students === 1 ? 'student' : 'students'} can
                use {slots ? 'only ' + slotsLabel(slots) : 'no existing slots'}
                {starts.length > 0 && starts.length <= 3
                  ? ' (' + starts.map(clock).join(', ') + ')'
                  : ''}
                . Adding {slotsLabel(students - slots)} covers the gap.
              </p>
            ))}
          </details>
        )}
        {recovered > 0 && (
          <p>
            Rematching alone can schedule {recovered} more{' '}
            {recovered === 1 ? 'student' : 'students'}.
          </p>
        )}
        {recovered < 0 && (
          <p>Existing conflicts affect the saved timetable. Review matches first.</p>
        )}
        {plan.unavailable > 0 && (
          <p>
            {plan.unavailable} {plan.unavailable === 1 ? 'student has' : 'students have'} no free
            time on these days. Request more availability or add another interview day.
          </p>
        )}
        {plan.limited > 0 && (
          <p>
            The drive limit prevents adding capacity for {plan.limited} more. Remove unused slots or
            split the drive.
          </p>
        )}
      </div>
      {projected > current && recovered >= 0 && (
        <>
          <div className="capacityProjection">
            <small>Projected coverage</small>
            <strong>
              {projected}/{drive.students.length} · {percent(projected, drive.students.length)}
            </strong>
          </div>
          <button className="primary" disabled={disabled} onClick={() => setOpen(true)}>
            Simulate changes <ArrowRight />
          </button>
        </>
      )}
      {open && <CapacityDialog {...props} plan={plan} close={() => setOpen(false)} />}
    </section>
  );
}

// Use distinct, unsaved interviewer labels for a staffing simulation.
// Only explicitly entered names can be submitted to the save endpoint.
function draftSlots(drive: Drive, plan: CapacityPlan) {
  const existing = new Set(drive.slots.map((s) => s.mentor.trim().toLowerCase()));
  let panel = 0;
  return plan.suggestions.map((slot) => {
    let mentor: string;
    do {
      mentor = 'Extra interviewer ' + ++panel;
    } while (existing.has(mentor.toLowerCase()));
    return { ...slot, mentor, id: crypto.randomUUID(), active: true };
  });
}

function CapacityDialog({
  drive,
  plan,
  workspace,
  applied,
  disabled,
  close,
}: Props & {
  plan: CapacityPlan;
  close: () => void;
}) {
  const [draft, edit] = useState(() => draftSlots(drive, plan));
  const [names, setNames] = useState<Record<string, string>>(() =>
    workspace.demoCollege ? Object.fromEntries(draft.map((s) => [s.id, s.mentor])) : {},
  );
  const [simulation, setSimulation] = useState<SchedulePreview>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [page, setPage] = useState(0);
  const [refresh, retry] = useState(0);
  const selected = useMemo(() => draft.filter((s) => s.active), [draft]);
  const dismiss = () => {
    if (!saving) close();
  };
  const dialog = useDialog(dismiss);
  const canRematch = plan.baseline > drive.result.optimized.matches.length;
  const actionable = selected.length > 0 || canRematch;
  const pageSize = 8;
  const offset = page * pageSize;

  useEffect(() => {
    if (!actionable) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const result = await workspace.preview(
          {
            ...drive,
            sample: false,
            slots: [...drive.slots, ...selected],
          },
          plan.calendarVersion,
        );
        if (active) setSimulation(result);
      } catch (err) {
        if (active) setError(errorMessage(err));
      }
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [selected, refresh]);

  function update(next: typeof draft) {
    setError('');
    setSimulation(undefined);
    edit(next);
  }
  const named = selected.map((s) => ({ ...s, mentor: names[s.id]?.trim() || '' }));
  const missing = named.filter((s) => !s.mentor).length;
  const occupied = new Set(
    drive.slots.map((s) => s.mentor.trim().toLowerCase() + '/' + slotStart(s)),
  );
  const clash = named.find((s) => {
    if (!s.mentor) return false;
    const key = s.mentor.toLowerCase() + '/' + slotStart(s);
    if (occupied.has(key)) return true;
    occupied.add(key);
    return false;
  });
  const labels = new Map(selected.map((s, i) => [s.mentor, named[i].mentor || s.mentor]));
  const preview = simulation && {
    ...simulation,
    changes: simulation.changes.map((c) =>
      typeof c.to === 'object' && labels.has(c.to.mentor)
        ? { ...c, to: { ...c.to, mentor: labels.get(c.to.mentor)! } }
        : c,
    ),
  };
  const wasted = preview && plan.baseline + selected.length - preview.after;
  const ready = preview && !wasted && !clash && !missing && !disabled && !saving;

  async function apply() {
    if (!ready || !preview) return;
    setSaving(true);
    setError('');
    try {
      const changes = { ...drive, sample: false, slots: [...drive.slots, ...named] };
      // Revalidate the exact names and versions before publishing a simulation.
      const verified = await workspace.preview(changes, plan.calendarVersion);
      if (
        verified.after !== preview.after ||
        JSON.stringify(verified.changes) !== JSON.stringify(preview.changes)
      )
        throw Error('The projected timetable changed. Reload and simulate again.');
      await workspace.save(changes, verified);
      applied();
      close();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }
  return (
    <dialog {...dialog} className="reschedule capacityDialog" aria-label="Capacity simulation">
      <div className="dialog">
        <header>
          <h2>Capacity simulation</h2>
          <button
            className="icon"
            onClick={dismiss}
            disabled={saving}
            aria-label="Close simulation"
          >
            <X />
          </button>
        </header>
        {draft.length > 0 && (
          <>
            <p>
              Try different times or uncheck a slot to compare results.{' '}
              {workspace.demoCollege
                ? 'Sample interviewer names are filled in for you.'
                : 'Enter confirmed interviewer names before applying.'}
            </p>
            <div className="capacityControls">
              <b>{slotsLabel(selected.length)} selected</b>
              <button
                disabled={saving}
                onClick={() => {
                  setPage(0);
                  update(draft.map((s, i) => ({ ...s, ...plan.suggestions[i], active: true })));
                }}
              >
                Reset slots
              </button>
              <button
                disabled={saving}
                onClick={() =>
                  update(draft.map((s) => ({ ...s, active: selected.length !== draft.length })))
                }
              >
                {selected.length === draft.length ? 'Clear all' : 'Select all'}
              </button>
            </div>
            <div className="capacityOptions">
              {draft.slice(offset, offset + pageSize).map((s, i) => {
                const label = s.topic + ' slot ' + (offset + i + 1);
                const change = (patch: Partial<typeof s>) =>
                  update(draft.map((row) => (row === s ? { ...row, ...patch } : row)));
                return (
                  <div className="capacityRow" key={s.id}>
                    <label>
                      <input
                        type="checkbox"
                        aria-label={'Include ' + label}
                        disabled={saving}
                        checked={s.active}
                        onChange={(e) => change({ active: e.target.checked })}
                      />
                      {s.topic}
                    </label>
                    <div className="capacityStart">
                      {plan.days.length > 1 ? (
                        <select
                          aria-label={'Date for ' + label}
                          disabled={saving || !s.active}
                          value={s.date}
                          onChange={(e) => change({ date: e.target.value })}
                        >
                          {plan.days.map((date) => (
                            <option key={date}>{date}</option>
                          ))}
                        </select>
                      ) : (
                        s.date && <small>{s.date}</small>
                      )}
                      <select
                        aria-label={'Time for ' + label}
                        disabled={saving || !s.active}
                        value={s.time}
                        onChange={(e) => change({ time: e.target.value })}
                      >
                        {times.map((t) => (
                          <option key={t} value={t}>
                            {clock(t)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <input
                      aria-label={'Interviewer for ' + label}
                      placeholder="Interviewer name"
                      maxLength={60}
                      disabled={saving || !s.active}
                      value={names[s.id] ?? ''}
                      onChange={(e) => {
                        setNames({ ...names, [s.id]: e.target.value });
                        if (simulation) setError('');
                      }}
                    />
                  </div>
                );
              })}
            </div>
            {draft.length > pageSize && (
              <div className="capacityControls">
                <button disabled={!page} onClick={() => setPage(page - 1)}>
                  Previous
                </button>
                Page {page + 1} of {Math.ceil(draft.length / pageSize)}
                <button
                  disabled={offset + pageSize >= draft.length}
                  onClick={() => setPage(page + 1)}
                >
                  Next
                </button>
              </div>
            )}
          </>
        )}
        <div aria-live="polite">
          {preview ? (
            <>
              <p className="capacityGain">
                Projected coverage · {percent(preview.after, drive.students.length)} · +
                {preview.after - preview.before} scheduled
              </p>
              <ScheduleImpact preview={preview} />
              {wasted ? (
                <p className="capacityWarning">
                  {wasted === selected.length
                    ? 'No additional students can be scheduled with this selection.'
                    : 'Some selected slots are unnecessary.'}{' '}
                  Change the time or remove a slot and compare again.
                </p>
              ) : clash ? (
                <p className="capacityWarning">
                  {clash.mentor} already has a slot at {clock(slotStart(clash))}. Choose another
                  interviewer.
                </p>
              ) : (
                missing > 0 && (
                  <small>
                    Enter {missing} more interviewer {missing === 1 ? 'name' : 'names'} to apply
                    this plan.
                  </small>
                )
              )}
            </>
          ) : (
            !error && (
              <p>{actionable ? 'Simulating the timetable…' : 'Select a slot to simulate.'}</p>
            )
          )}
        </div>
        {error && (
          <p role="alert" className="alert">
            {error}
          </p>
        )}
        {disabled && <p>Close this preview and reload the latest timetable.</p>}
        <div className="foot">
          <button onClick={dismiss} disabled={saving}>
            Back
          </button>
          {error && !simulation && !disabled && (
            <button
              onClick={() => {
                setError('');
                retry(refresh + 1);
              }}
            >
              Retry
            </button>
          )}
          <button className="primary" disabled={!ready} onClick={apply}>
            <Check /> {saving ? 'Saving…' : 'Apply changes'}
          </button>
        </div>
      </div>
    </dialog>
  );
}
