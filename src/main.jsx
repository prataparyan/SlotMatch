import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  CalendarDays,
  Users,
  UserRoundCheck,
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
import { useStore, useDialog, useResult, csv } from './utils.js';
import { demo, times, clock, initials, topics, loadCSV } from './data.js';
import './style.css';

const endpoint = '/api/schedule';
const group = (a) => [...new Set(a)];
const newId = () => crypto.randomUUID().slice(0, 8);
const pages = [
  ['Schedule', CalendarDays],
  ['Students', Users],
  ['Mentors', UserRoundCheck],
];
const titles = {
  student: 'Student availability',
  mentor: 'Add mentor slots',
  slot: 'Interview slot',
  compare: 'Matching comparison',
  import: 'Import a drive',
  reset: 'Start a new drive',
  name: 'Rename drive',
  export: 'Export CSV',
};
function Dialog({ close, title, children }) {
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
function App() {
  const [data, setData, saved] = useStore('slotmatch-drive-v1', demo);
  const [page, go] = useState('Schedule'),
    [q, search] = useState(''),
    [mode, choose] = useState('optimized'),
    [waiting, wait] = useState(false);
  const [dialog, show] = useState(null),
    [problem, fail] = useState(''),
    [busy, working] = useState(false),
    [prev, undo] = useState(null);
  const open = (kind, item) => {
    fail('');
    show({ kind, item });
  };
  const close = () => {
    show(null);
    fail('');
  };
  const changePage = (p) => {
    go(p);
    search('');
    wait(false);
  };
  const { students, slots } = data;
  const { result, loading, error, retry, prepare } = useResult(endpoint, { students, slots });
  const plan = result?.[mode],
    count = plan?.matches.length ?? 0;
  const hours = group(slots.map((s) => s.time)).sort(),
    mentors = group(slots.map((s) => s.mentor));
  const slotById = new Map(slots.map((s) => [s.id, s])),
    byId = new Map(students.map((s) => [s.id, s]));
  const bySlot = new Map(plan?.matches.map((m) => [m.slot, byId.get(m.student)]));
  const byStudent = new Map(plan?.matches.map((m) => [m.student, slotById.get(m.slot)]));
  const reasons = new Map(plan?.waiting.map((w) => [w.student, w.reason]));
  const gain = (result?.optimized.matches.length || 0) - (result?.greedy.matches.length || 0);
  const columns = new Map(slots.map((s) => [s.mentor + '|' + s.time, s]));
  const pct = students.length ? Math.round((count * 100) / students.length) : 0;
  const matches = (...str) => str.join(' ').toLowerCase().includes(q.trim().toLowerCase());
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
  const item = dialog?.item,
    kind = dialog?.kind;
  const save = async (next, reset = false) => {
    working(true);
    try {
      await prepare({ students: next.students, slots: next.slots });
      undo(data);
      setData(next);
      close();
      search('');
      if (reset) {
        choose('optimized');
        changePage('Schedule');
      }
    } catch (e) {
      fail(e.message);
    } finally {
      working(false);
    }
  };
  const update = (patch) => save({ ...data, sample: false, ...patch });
  const toggle = (target) => {
    const picked = new Set(target);
    const active = !target.some((t) => t.active);
    return update({ slots: slots.map((s) => (picked.has(s) ? { ...s, active } : s)) });
  };
  async function submit(e) {
    e.preventDefault();
    const f = new FormData(e.target);
    const get = (k) => String(f.get(k) || '').trim();
    try {
      if (kind === 'name') {
        if (!get('name')) throw Error('Enter a name.');
        return update({ name: get('name') });
      }
      if (kind === 'import') return save(await loadCSV(f), true);
      const hours = f.getAll('time'),
        topic = get('topic');
      if (!hours.length) throw Error('Choose at least one available time.');
      if (kind === 'student') {
        const student = { name: get('name'), times: hours, topic, id: item?.id || 'ST-' + newId() };
        return update({
          students: item ? students.map((s) => (s === item ? student : s)) : [...students, student],
        });
      }
      return update({
        slots: [
          ...slots,
          ...hours.map((time) => ({ id: newId(), mentor: get('name'), topic, time, active: true })),
        ],
      });
    } catch (e) {
      fail(e.message);
    }
  }
  const scheduleRows = students.map((s) => {
    const a = byStudent.get(s.id);
    return {
      student_id: s.id,
      name: s.name,
      topic: s.topic,
      mentor_id: a?.mentor || '',
      start_time: a?.time || '',
      status: a ? 'Scheduled' : reasons.get(s.id),
    };
  });
  const exportCSV = (file, rows) => {
    csv(file + '.csv', rows);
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
      {page !== 'Schedule' && (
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
      <table className="roster">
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
                    a.mentor + ' · ' + clock(a.time)
                  ) : (
                    <span className="reason">{reasons.get(s.id)}</span>
                  )}
                </td>
                <td>
                  <button
                    aria-label={'Edit ' + s.name}
                    className="icon"
                    onClick={() => open('student', s)}
                  >
                    <Pencil />
                  </button>
                </td>
              </tr>
            );
          })}
          {!filtered.length && (
            <tr>
              <td colSpan="5" className="empty">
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
          <div className="pages">
            {pages.map(([p, Icon]) => (
              <button key={p} className={page === p ? 'current' : ''} onClick={() => changePage(p)}>
                <Icon />
                {p}
              </button>
            ))}
          </div>
          <div className="status">
            {saved && <CloudCheck />}
            {saved ? 'Saved locally' : 'Unsaved'}
          </div>
          {prev && (
            <button
              className="icon"
              title="Undo last edit"
              aria-label="Undo last edit"
              onClick={() => {
                setData(prev);
                undo(null);
                changePage('Schedule');
              }}
            >
              <Undo2 />
            </button>
          )}
          <button
            title="New drive or reset demo"
            aria-label="New drive or reset demo"
            className="icon"
            onClick={() => open('reset')}
          >
            <RotateCcw />
          </button>
        </div>
      </nav>
      <main className="wrap">
        <section className="title">
          <div>
            <div className="row">
              <h1>{data.name}</h1>
              <button className="icon" aria-label="Rename drive" onClick={() => open('name')}>
                <Pencil />
              </button>
            </div>
            <div className="meta">
              {data.sample && <span className="demo">Sample drive</span>}
              <Clock3 />
              30 min sessions <span>·</span> {students.length} students
            </div>
          </div>
          <div className="actions">
            <button onClick={() => open('import')}>
              <Upload />
              Import CSV
            </button>
            <button className="primary" onClick={() => open('export')} disabled={!plan}>
              <Download />
              Export
            </button>
          </div>
        </section>
        {error && (
          <div className="alert">
            {error} <button onClick={retry}>Retry</button>
          </div>
        )}
        {loading && <p role="status">Matching students…</p>}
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
                <div className="ring" style={{ '--percent': pct + '%' }}>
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
              <button className="stat match" onClick={() => open('compare')}>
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
            <section className="panel">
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
                  <button className="compare" onClick={() => open('compare')}>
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
                            <td>{clock(t)}</td>
                            {visible.map((m) => {
                              const s = columns.get(m + '|' + t),
                                student = bySlot.get(s?.id);
                              return (
                                <td key={m}>
                                  {s ? (
                                    <button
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
                    <button onClick={() => open('mentor')}>Add slots</button>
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
                              onClick={() => open('slot', s)}
                            >
                              {s.topic} · {clock(s.time)}
                              {!s.active ? ' (off)' : ''}
                            </button>
                          ))}
                        </div>
                        <button onClick={() => open('confirmMentor', ms)}>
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
            <footer>
              {mode === 'optimized' ? 'Hopcroft–Karp' : 'First-fit greedy'} · {result.edges}{' '}
              eligible pairs{' '}
              <button onClick={() => open('compare')}>
                Compare algorithms <ArrowRight />
              </button>
            </footer>
          </>
        )}
      </main>
      {dialog && (
        <Dialog title={kind === 'confirmMentor' ? item[0].mentor : titles[kind]} close={close}>
          {kind === 'compare' && result && (
            <>
              <p>
                Same availability, two strategies. Greedy takes the first available slot.
                Hopcroft–Karp can rearrange earlier choices to schedule the most students.
              </p>
              {['greedy', 'optimized'].map((k) => (
                <button
                  key={k}
                  onClick={() => {
                    choose(k);
                    close();
                  }}
                  className={'bar ' + (k === mode ? 'chosen' : '')}
                >
                  <span>
                    {k === 'greedy' ? 'Greedy' : 'Hopcroft–Karp'}{' '}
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
                Maximum matching prioritizes the total count. Students may move when availability
                changes.
              </p>
            </>
          )}
          {['student', 'mentor', 'name', 'import'].includes(kind) && (
            <form onSubmit={submit}>
              {kind === 'import' ? (
                <>
                  <p>
                    Replace the current drive with two CSV files. Use 24-hour start times at
                    half-hour intervals. Separate multiple times with a vertical bar.
                  </p>
                  {['students', 'slots'].map((k) => (
                    <label key={k}>
                      {k === 'students' ? 'Students' : 'Mentor slots'}{' '}
                      <a href={'/' + k + '.csv'} download>
                        Download example
                      </a>
                      <input required type="file" name={k} accept=".csv" />
                    </label>
                  ))}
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
                          maxLength="35"
                          list="topics"
                          defaultValue={item?.topic || topics[0]}
                        />
                      </label>
                      <datalist id="topics">
                        {group([...topics, ...slots.map((s) => s.topic)]).map((t) => (
                          <option key={t} value={t} />
                        ))}
                      </datalist>
                      <label>Available start times</label>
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
                    </>
                  )}
                </>
              )}
              <div className="foot">
                {item && (
                  <button
                    type="button"
                    className="danger"
                    onClick={() => update({ students: students.filter((s) => s !== item) })}
                  >
                    <Trash2 />
                    Remove
                  </button>
                )}
                <button disabled={busy} className="primary">
                  <Check />
                  {kind === 'import' ? 'Import drive' : 'Save changes'}
                </button>
              </div>
            </form>
          )}
          {kind === 'slot' && (
            <>
              <h3>
                {item.mentor} · {clock(item.time)}
              </h3>
              <p>
                {item.topic} · {bySlot.get(item.id)?.name || (item.active ? 'Open' : 'Cancelled')}
              </p>
              {bySlot.has(item.id) && (
                <button className="full" onClick={() => open('student', bySlot.get(item.id))}>
                  Edit student availability <ChevronRight />
                </button>
              )}
              <button className="full" disabled={busy} onClick={() => toggle([item])}>
                {item.active ? 'Cancel slot' : 'Restore slot'} and rematch <ArrowLeftRight />
              </button>
              <button
                className="full danger"
                onClick={() => update({ slots: slots.filter((s) => s !== item) })}
              >
                Remove slot <Trash2 />
              </button>
            </>
          )}
          {kind === 'confirmMentor' && (
            <>
              <p>
                This will {item.some((s) => s.active) ? 'cancel' : 'restore'} all slots for this
                mentor and recalculate assignments.
              </p>
              <button className="primary" onClick={() => toggle(item)}>
                Confirm and rematch
              </button>
            </>
          )}
          {kind === 'export' && (
            <>
              {[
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
                    mentor_id: s.mentor,
                    topic: s.topic,
                    start_time: s.time,
                    active: s.active,
                  })),
                ],
              ].map(([name, rows]) => (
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
          {kind === 'reset' && (
            <>
              <p>
                Replace this drive on this device. Export the student and slot files first if you
                want to keep a copy.
              </p>
              <button
                className="full"
                onClick={() =>
                  save({ name: 'New interviews', sample: false, students: [], slots: [] }, true)
                }
              >
                Start empty <Plus />
              </button>
              <button className="full" onClick={() => save(demo, true)}>
                Restore sample drive <RotateCcw />
              </button>
            </>
          )}
          {problem && (
            <p role="alert" className="alert">
              {problem}
            </p>
          )}
        </Dialog>
      )}
    </>
  );
}
createRoot(document.getElementById('root')).render(<App />);
