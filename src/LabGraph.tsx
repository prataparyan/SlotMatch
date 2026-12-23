import { useState, type CSSProperties } from 'react';
import { Check, Clock3 } from 'lucide-react';
import type { LabGraph } from '../shared.ts';
import { linksFor, names, times, type Frame, type Link } from './labModel.ts';

const hasEdge = (links: Link[], u: number, v: number) => links.some(([a, b]) => a === u && b === v);
const colors = ['#6753db', '#208676', '#cb6b38', '#4072cb', '#ad4788', '#6c718c'];

export function MatchingGraph({ graph, frame }: { graph: LabGraph; frame: Frame }) {
  const [focus, highlight] = useState(0);
  const n = graph.options.length,
    m = graph.slots;
  const size = Math.max(n, m, 4);
  const height = size * 78;
  const y = (index: number, total: number) => (height * (index - 0.5)) / total;
  const { added, released } = linksFor(frame);
  const done = frame.kind === 'done';
  const bfs = ['bfs', 'visit', 'discover'].includes(frame.kind);
  const visiting = frame.kind === 'visit' || frame.kind === 'dfs';
  const links = graph.options.flatMap((row, i) =>
    row.map((v) => {
      const u = i + 1;
      const matched = frame.matches[u] === v;
      const active = frame.u === u && frame.v === v;
      const state = hasEdge(released, u, v)
        ? 'release'
        : hasEdge(added, u, v) && frame.kind !== 'flip'
          ? 'add'
          : active && ['busy', 'backtrack'].includes(frame.kind)
            ? 'release'
            : matched
              ? 'match'
              : active || (visiting && frame.u === u) || focus === u || focus === -v
                ? 'explore'
                : 'option';
      const backward = state === 'release' && matched;
      const start = y(u, n),
        end = y(v, m);
      const d = backward
        ? 'M320 ' + end + ' C185 ' + end + ' 145 ' + start + ' 40 ' + start + ' H0'
        : 'M0 ' + start + ' C135 ' + start + ' 175 ' + end + ' 280 ' + end + ' H320';
      return { u, v, state, d, matched, backward, start, end };
    }),
  );
  const order = ['option', 'match', 'explore', 'release', 'add'];
  links.sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state));
  const describe = graph.options
    .map(
      (row, i) =>
        names[i] +
        ': ' +
        (row.map((v) => times[v - 1]).join(', ') || 'no options') +
        (frame.matches[i + 1] ? '. Matched at ' + times[frame.matches[i + 1] - 1] : '. Unmatched'),
    )
    .join('. ');
  function node(id: number, left: boolean) {
    const match = left ? frame.matches[id] : frame.matches.indexOf(id);
    const own = left ? id : -id;
    const active = (left ? frame.u : frame.v) === id;
    const onPath = [...added, ...released].some((pair) => pair[left ? 0 : 1] === id);
    const reached = left && frame.queue.includes(id);
    const waiting = left && match <= 0 && (done || (frame.kind === 'miss' && active));
    const options = left ? graph.options[id - 1].length : 0;
    const text = left ? names[id - 1] : times[id - 1];
    const secondary =
      left && bfs && frame.levels[id] >= 0
        ? 'Level ' + frame.levels[id]
        : match > 0
          ? left
            ? times[match - 1]
            : names[match - 1]
          : !left
            ? 'Free'
            : waiting
              ? 'Waitlisted'
              : options + (options === 1 ? ' option' : ' options');
    const state = waiting
      ? 'waiting'
      : onPath && frame.kind !== 'flip'
        ? 'path'
        : active && (bfs || match <= 0)
          ? 'active'
          : match > 0
            ? 'matched'
            : active || reached
              ? 'active'
              : '';
    return (
      <div
        key={own}
        className={'labNode ' + (left ? 'person ' : 'slot ') + state}
        style={
          {
            top: (100 * y(id, left ? n : m)) / height + '%',
            '--avatar': colors[id - 1],
          } as CSSProperties
        }
        onMouseEnter={() => highlight(own)}
        onMouseLeave={() => highlight(0)}
      >
        <span className="labAvatar" aria-hidden="true">
          {left ? text[0] : <Clock3 />}
        </span>
        <div>
          <b>{text}</b>
          <small>{secondary}</small>
        </div>
        {match > 0 && <Check className="labTick" aria-hidden="true" />}
        <span className="labPort" />
      </div>
    );
  }
  return (
    <div className="labCanvas">
      <div className="labColumns">
        <span>Students</span>
        <span>Interview slots</span>
      </div>
      <div
        className="labPlot"
        role="img"
        aria-label={describe}
        style={{ '--rows': size } as CSSProperties}
      >
        <svg
          className="labWires"
          viewBox={'0 0 320 ' + height}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {links.map(({ u, v, state, d, matched, backward, start, end }) => (
            <g
              key={u + '-' + v}
              className={'labWire ' + state}
              data-student={u}
              data-slot={v}
              data-matched={matched}
            >
              <path d={d} className="labUnderlay" />
              <path d={d} className="labLine" />
              {(state === 'add' || backward) && (
                <path
                  className="labDirection"
                  transform={
                    backward
                      ? 'translate(' + (start === end ? 110 : 39) + ' ' + start + ') rotate(180)'
                      : 'translate(291 ' + end + ')'
                  }
                  d="M-5 -5 L4 0 L-5 5 Z"
                />
              )}
              {['add', 'release', 'explore'].includes(state) && (
                <path className="labFlow" pathLength={100} d={d} />
              )}
            </g>
          ))}
        </svg>
        {Array.from({ length: n }, (_, i) => node(i + 1, true))}
        {Array.from({ length: m }, (_, i) => node(i + 1, false))}
      </div>
      <div className="labLegend" aria-label="Graph legend">
        <span>
          <i />
          Available
        </span>
        <span>
          <i className="match" />
          Matched
        </span>
        {added.length && frame.kind !== 'flip' ? (
          <span>
            <i className="add" />
            Add
          </span>
        ) : (
          <span>
            <i className="explore" />
            Exploring
          </span>
        )}
        {(released.length > 0 || frame.kind === 'busy' || frame.kind === 'backtrack') && (
          <span>
            <i className="release" />
            {released.length ? 'Release' : 'Blocked'}
          </span>
        )}
      </div>
    </div>
  );
}
