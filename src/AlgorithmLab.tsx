import { useEffect, useState } from 'react';
import {
  ArrowRight,
  ArrowRightLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  FastForward,
  GitFork,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { errorMessage, type LabGraph, type LabResult, type Strategy } from '../shared.ts';
import { algorithms, count, examples, names, playback, times, type Frame } from './labModel.ts';
import { MatchingGraph } from './LabGraph.tsx';
import { useDialog } from './utils.ts';
import type { WorkspaceActions } from './workspaceTypes.ts';
import './lab.css';

const strategies: Strategy[] = ['greedy', 'optimized'];
function GraphEditor({
  graph,
  apply,
  close,
}: {
  graph: LabGraph;
  apply: (g: LabGraph) => void;
  close: () => void;
}) {
  const [slots, setSlots] = useState(graph.slots);
  const [length, setLength] = useState(graph.options.length);
  const [rows, edit] = useState(() => names.map((_, i) => graph.options[i] ?? []));
  const sizes = names.map((_, i) => <option key={i + 1}>{i + 1}</option>);
  return (
    <dialog {...useDialog(close)} className="labEditor" aria-label="Edit graph">
      <div className="dialog">
        <header>
          <h2>Edit graph</h2>
          <button className="icon" aria-label="Close editor" onClick={close}>
            <X />
          </button>
        </header>
        <p>Check the times each student can attend. These choices only affect the lab.</p>
        <div className="labSizes">
          <label>
            Students{' '}
            <select
              aria-label="Students"
              value={length}
              onChange={(e) => setLength(+e.target.value)}
            >
              {sizes}
            </select>
          </label>
          <label>
            Slots{' '}
            <select aria-label="Slots" value={slots} onChange={(e) => setSlots(+e.target.value)}>
              {sizes}
            </select>
          </label>
        </div>
        <div
          className="labMatrix"
          style={{
            gridTemplateColumns: 'minmax(45px,1fr) repeat(' + slots + ', minmax(30px,1fr))',
          }}
        >
          <span />
          {times.slice(0, slots).map((t) => (
            <b key={t}>{t}</b>
          ))}
          {rows.slice(0, length).map((row, i) => (
            <div key={i}>
              <strong>{names[i]}</strong>
              {times.slice(0, slots).map((t, j) => (
                <label key={t}>
                  <input
                    type="checkbox"
                    aria-label={names[i] + ' at ' + t}
                    checked={row.includes(j + 1)}
                    onChange={(e) =>
                      edit(
                        rows.map((r, k) =>
                          k !== i
                            ? r
                            : e.target.checked
                              ? [...r, j + 1].sort((a, b) => a - b)
                              : r.filter((v) => v !== j + 1),
                        ),
                      )
                    }
                  />
                  <span>
                    <Check />
                  </span>
                </label>
              ))}
            </div>
          ))}
        </div>
        <div className="labEditorActions">
          <button className="textAction" onClick={() => edit(rows.map(() => []))}>
            Clear all
          </button>
          <button onClick={close}>Cancel</button>
          <button
            className="primary"
            onClick={() =>
              apply({
                slots,
                options: rows.slice(0, length).map((r) => r.filter((v) => v <= slots)),
              })
            }
          >
            Use graph <ArrowRight />
          </button>
        </div>
      </div>
    </dialog>
  );
}

function Results({
  runs,
  total,
}: {
  runs: Record<Strategy, { frames: Frame[]; ns: number }>;
  total: number;
}) {
  const final = (key: Strategy) => count(runs[key].frames.at(-1)!.matches);
  const gain = final('optimized') - final('greedy');
  return (
    <section className="panel labResults" aria-label="Final results">
      <div className="labRow">
        <h2>Final results</h2>
        <span className={'labGain' + (gain ? '' : ' tie')}>
          {gain ? '+' + gain + (gain === 1 ? ' student' : ' students') : 'Equal coverage'}
        </span>
      </div>
      {strategies.map((k) => {
        const matched = final(k),
          pct = Math.round((100 * matched) / total);
        return (
          <div key={k} className={'labScore ' + k}>
            <div className="labRow">
              <b>{algorithms[k]}</b>
              <strong>
                {matched} / {total} <span>·</span> {pct}%
              </strong>
            </div>
            <div className="labTrack">
              <div style={{ width: pct + '%' }} />
            </div>
            <div className="labRow">
              <span>{k === 'greedy' ? 'O(V + E)' : 'O((V + E)√V)'}</span>
              <span>
                <Clock3 />
                {runs[k].ns.toLocaleString('en-IN')} ns
              </span>
            </div>
          </div>
        );
      })}
      <details>
        <summary>How is execution time measured?</summary>
        <p>
          Times are in nanoseconds (ns) per solve, using the median of 9 batches of 256 C++ runs.
          Timing excludes tracing, process startup, network and playback. Small graphs can vary
          between runs. V counts students and slots. E counts available connections.
        </p>
      </details>
    </section>
  );
}

function Walkthrough({
  frame,
  algorithm,
  frames,
  jump,
}: {
  frame: Frame;
  algorithm: Strategy;
  frames: Frame[];
  jump: (index: number) => void;
}) {
  const ready = frame.kind === 'ready',
    done = frame.kind === 'done';
  const greedy = algorithm === 'greedy';
  const bfs = ['bfs', 'visit', 'discover'].includes(frame.kind);
  const reroute = frames.findIndex((f) => f.found && f.path.length > 1);
  const key = greedy ? frames.findIndex((f) => f.kind === 'miss') : reroute;
  const stage = ready
    ? 'Overview'
    : done
      ? 'Finished'
      : greedy
        ? 'First fit'
        : (bfs ? 'BFS' : 'DFS') + ' · Phase ' + frame.phase;
  const trail: string[] = [];
  for (const [u, v] of frame.path) {
    trail.push(names[u - 1], times[v - 1]);
  }
  const tail = frame.path.at(-1);
  if (tail && frame.kind !== 'flip' && !frame.found) {
    const owner = frame.matches.indexOf(tail[1]);
    if (owner > 0) trail.push(names[owner - 1]);
  }
  const showJump = key > 0 && frame !== frames[key];
  return (
    <section className="panel labWalk" aria-label="Walkthrough">
      <div className="labRow">
        <span className={'labStage' + (frame.found || done ? ' success' : '')}>{stage}</span>
        <span className="labCounter">
          {count(frame.matches)} / {frame.matches.length - 1} matched
        </span>
      </div>
      <div aria-live="polite" aria-atomic="true">
        <h2>{frame.title}</h2>
        <p>{frame.detail}</p>
      </div>
      {bfs && (
        <div className="labTrace">
          <b>BFS queue</b>
          <div>
            {frame.queue.length
              ? frame.queue.map((id) => (
                  <span key={id}>
                    {names[id - 1]} · L{frame.levels[id]}
                  </span>
                ))
              : 'Empty'}
          </div>
        </div>
      )}
      {!bfs && !ready && !done && !greedy && (
        <div className="labTrace">
          <b>
            {frame.kind === 'flip' ? 'New matches' : frame.found ? 'Augmenting path' : 'DFS path'}
          </b>
          <div>
            {frame.kind === 'flip'
              ? frame.path.map(([u, v]) => (
                  <span key={u}>
                    {names[u - 1]} → {times[v - 1]}
                  </span>
                ))
              : (trail.length ? trail : [names[frame.u - 1]]).map((t, i) => (
                  <span className="labHop" key={i}>
                    {i > 0 && <ArrowRight />}
                    {t}
                  </span>
                ))}
          </div>
        </div>
      )}
      {ready && (
        <div className="labRecipe">
          {greedy
            ? 'Greedy takes the first free slot and never moves a match.'
            : 'Breadth-first search (BFS) builds layers. Depth-first search (DFS) follows them to free slots.'}
        </div>
      )}
      <div className="labJumps">
        {!greedy &&
          ['bfs', 'dfs'].map((kind) => {
            const index = frames.findIndex((f) => f.kind === kind);
            return index < 0 ? null : (
              <button
                key={kind}
                onClick={() => jump(index)}
                aria-label={'Jump to ' + kind.toUpperCase()}
              >
                {kind.toUpperCase()}
              </button>
            );
          })}
        {showJump ? (
          <button onClick={() => jump(key)}>
            <ArrowRightLeft />
            {greedy ? 'Show first miss' : 'Show reroute'}
          </button>
        ) : (
          !done && (
            <button onClick={() => jump(frames.length - 1)}>
              <FastForward />
              Show result
            </button>
          )
        )}
      </div>
    </section>
  );
}

type SimulationProps = { graph: LabGraph; editing: boolean };

function Player({ graph, result, editing }: SimulationProps & { result: LabResult }) {
  const [runs] = useState(() => {
    const run = (k: Strategy) => ({ frames: playback(graph, k, result[k]), ns: result[k].ns });
    return { greedy: run('greedy'), optimized: run('optimized') };
  });
  const [algorithm, choose] = useState<Strategy>('optimized');
  const [index, setIndex] = useState(0);
  const [playing, play] = useState(false);
  const [speed, setSpeed] = useState(1);
  const { frames } = runs[algorithm];
  const frame = frames[index],
    last = frames.length - 1;
  const seek = (step: number) => {
    play(false);
    setIndex(Math.max(0, Math.min(step, last)));
  };
  const toggle = () => {
    if (index === last) setIndex(0);
    play(!playing);
  };
  useEffect(() => {
    if (!playing) return;
    if (editing) {
      play(false);
      return;
    }
    const id = setTimeout(
      () => {
        if (index + 1 >= last) play(false);
        setIndex(index + 1);
      },
      (frame.found && frame.path.length > 1 ? 2900 : 1350) / speed,
    );
    return () => clearTimeout(id);
  }, [playing, index, frame, last, speed, editing]);
  return (
    <div className="labLayout">
      <section className="panel labBoard" aria-label="Matching visualizer" data-playing={playing}>
        <header className="labRow">
          <h2>
            <GitFork />
            Bipartite graph
          </h2>
          <div role="group" className="labTabs" aria-label="Playback algorithm">
            {strategies.map((k) => (
              <button
                key={k}
                aria-pressed={algorithm === k}
                onClick={() => {
                  if (k !== algorithm) {
                    seek(0);
                    choose(k);
                  }
                }}
              >
                {algorithms[k]}
              </button>
            ))}
          </div>
        </header>
        <MatchingGraph graph={graph} frame={frame} />
        <div className="labPlayer">
          <div className="labSlider">
            <span>
              Step {index} of {last}
            </span>
            <input
              type="range"
              min={0}
              max={last}
              value={index}
              aria-label="Playback step"
              onChange={(e) => seek(+e.target.value)}
            />
            <select
              aria-label="Playback speed"
              value={speed}
              onChange={(e) => setSpeed(+e.target.value)}
            >
              {[0.5, 1, 1.5, 2, 4].map((x) => (
                <option key={x} value={x}>
                  {x}×
                </option>
              ))}
            </select>
          </div>
          <div className="labButtons">
            <button aria-label="Reset" title="Reset" onClick={() => seek(0)}>
              <RotateCcw />
            </button>
            <button
              disabled={index === 0}
              aria-label="Previous step"
              title="Previous step"
              onClick={() => seek(index - 1)}
            >
              <ChevronLeft />
            </button>
            <button className="primary" onClick={toggle}>
              {playing ? <Pause /> : <Play />}
              {playing ? 'Pause' : index === last ? 'Replay' : 'Play'}
            </button>
            <button
              disabled={index === last}
              aria-label="Next step"
              onClick={() => seek(index + 1)}
            >
              Next step <ChevronRight />
            </button>
          </div>
        </div>
      </section>
      <div className="labSide">
        <Walkthrough frame={frame} algorithm={algorithm} frames={frames} jump={seek} />
        <Results runs={runs} total={graph.options.length} />
      </div>
    </div>
  );
}

type LabProps = { request: WorkspaceActions['campus'] };

function Simulation({ graph, editing, request }: SimulationProps & LabProps) {
  const [result, setResult] = useState<LabResult>();
  const [error, setError] = useState('');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let current = true;
    request<LabResult>('lab', 'POST', graph)
      .then((data) => {
        if (current) setResult(data);
      })
      .catch((e) => {
        if (current) setError(errorMessage(e));
      });
    return () => {
      current = false;
    };
  }, [graph, attempt]);
  if (error)
    return (
      <section className="panel empty" role="alert">
        {error}
        <button
          onClick={() => {
            setError('');
            retry(attempt + 1);
          }}
        >
          Try again
        </button>
      </section>
    );
  return result ? (
    <Player graph={graph} result={result} editing={editing} />
  ) : (
    <section className="panel empty" role="status">
      Running the C++ solver…
    </section>
  );
}

export function AlgorithmLab({ request }: LabProps) {
  const [example, select] = useState(0);
  const [custom, setCustom] = useState<LabGraph>();
  const [editing, edit] = useState(false);
  const graph = examples[example]?.graph ?? custom!;
  return (
    <div className="lab">
      <div className="labHeader">
        <div>
          <h1>Algorithm Lab</h1>
          <p>Try both algorithms on an example graph. Your saved schedules stay unchanged.</p>
        </div>
        <div className="labSettings">
          <select
            value={example}
            onChange={(e) => select(+e.target.value)}
            aria-label="Example graph"
          >
            {examples.map((x, i) => (
              <option key={x.name} value={i}>
                {x.name}
              </option>
            ))}
            {custom && <option value={examples.length}>Custom graph</option>}
          </select>
          <button onClick={() => edit(true)}>
            <SlidersHorizontal /> Edit graph
          </button>
        </div>
      </div>
      <Simulation
        key={example + '-' + JSON.stringify(graph)}
        graph={graph}
        editing={editing}
        request={request}
      />
      {editing && (
        <GraphEditor
          graph={graph}
          close={() => edit(false)}
          apply={(g) => {
            setCustom(g);
            select(examples.length);
            edit(false);
          }}
        />
      )}
    </div>
  );
}
