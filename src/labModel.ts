import type { LabEvent, LabGraph, LabRun, Strategy } from '../shared.ts';

export const names = ['Aryan', 'Rahul', 'Meera', 'Sana', 'Kabir', 'Neha'];
export const times = ['09:00', '09:30', '10:00', '10:30', '11:00', '11:30'];
export const examples: { name: string; graph: LabGraph }[] = [
  { name: 'Greedy trap', graph: { slots: 4, options: [[1, 2], [1], [3, 4], [3, 4]] } },
  { name: 'Longer path', graph: { slots: 5, options: [[1, 2], [2, 3], [3, 4], [4, 5], [1]] } },
  { name: 'Too few slots', graph: { slots: 3, options: [[1, 2], [1], [2, 3], [3], [2]] } },
  { name: 'A tie', graph: { slots: 4, options: [[1, 2], [2, 3], [3], [4]] } },
  { name: 'DFS backtracking', graph: { slots: 3, options: [[1], [2, 3], [1, 2]] } },
];
export const algorithms: Record<Strategy, string> = {
  greedy: 'Greedy',
  optimized: 'Hopcroft–Karp',
};
export const count = (matches: number[]) => matches.filter(Boolean).length;
export type Link = [number, number];
export interface Frame {
  kind: LabEvent | 'ready' | 'done';
  phase: number;
  u: number;
  v: number;
  title: string;
  detail: string;
  matches: number[];
  queue: number[];
  levels: number[];
  path: Link[];
  found: boolean;
}

// Replay the emitted events, including failed branches. Never choose an edge
// here. The native solver makes every decision, including when to flip a path.
export function playback(graph: LabGraph, algorithm: Strategy, run: LabRun): Frame[] {
  const greedy = algorithm === 'greedy';
  const n = graph.options.length;
  const students = graph.options.map((_, i) => i + 1);
  const matches: number[] = Array(n + 1).fill(0);
  const levels: number[] = Array(n + 1).fill(-1);
  let queue: number[] = [];
  let path: Link[] = [];
  let phase = 0;
  const frames: Frame[] = [];
  function frame(
    kind: Frame['kind'],
    u: number,
    v: number,
    title: string,
    detail: string,
    found = false,
  ) {
    frames.push({
      kind,
      phase,
      u,
      v,
      title,
      detail,
      found,
      matches: [...matches],
      queue: [...queue],
      levels: [...levels],
      path: [...path],
    });
  }
  const options = graph.options.flat().length;
  const intro = graph === examples[0].graph;
  frame(
    'ready',
    0,
    0,
    intro ? 'Who gets 09:00?' : 'Start with an empty matching',
    intro
      ? 'Aryan can take 09:00 or 09:30. Rahul can only take 09:00. Watch what happens when Aryan goes first.'
      : greedy
        ? 'Take the earliest free option for each student in order. Earlier choices stay fixed.'
        : 'There are ' +
          options +
          ' possible connections. BFS finds the shortest routes to free slots. DFS follows those routes to make assignments.',
  );
  for (const [kind, u, v] of run.steps) {
    const name = names[u - 1],
      time = times[v - 1];
    const owner = v ? matches.indexOf(v) : -1;
    switch (kind) {
      case 'take':
        matches[u] = v;
        frame(
          kind,
          u,
          v,
          name + ' takes ' + time,
          'This is the first free slot on ' +
            name +
            '’s list. Greedy keeps this choice for the rest of the run.',
        );
        break;
      case 'busy':
        frame(
          kind,
          u,
          v,
          time + ' is taken',
          names[owner - 1] +
            ' already has this slot. Greedy skips it without trying to move ' +
            names[owner - 1] +
            '.',
        );
        break;
      case 'miss':
        frame(
          kind,
          u,
          0,
          name + ' is waitlisted',
          graph.options[u - 1].length
            ? 'Every option for ' +
                name +
                ' is taken. Greedy moves on without revisiting earlier assignments.'
            : name + ' has no available times in this graph.',
        );
        break;
      case 'bfs':
        phase++;
        path = [];
        levels.fill(-1);
        queue = students.filter((id) => !matches[id]);
        for (const id of queue) levels[id] = 0;
        frame(
          kind,
          0,
          0,
          queue.length ? 'Build the BFS layers' : 'Check for another path',
          queue.length
            ? 'Put every unmatched student in the queue at level 0. Search outward for the nearest free slot.'
            : 'All students are matched. The queue starts empty, so there is no new path to search.',
        );
        break;
      case 'visit':
        queue.shift();
        frame(
          kind,
          u,
          0,
          'Explore ' + name + '’s options',
          'Take ' +
            name +
            ' from the queue at level ' +
            levels[u] +
            '. Check available times for a free slot or a student in the next layer.',
        );
        break;
      case 'discover': {
        const depth = levels[u] + 1;
        if (owner > 0) {
          levels[owner] = depth;
          queue.push(owner);
          frame(
            kind,
            u,
            v,
            'Reach ' + names[owner - 1] + ' via ' + time,
            name +
              ' can use ' +
              time +
              ', but ' +
              names[owner - 1] +
              ' holds it. Add ' +
              names[owner - 1] +
              ' at level ' +
              depth +
              ' to look for a move.',
          );
        } else {
          const length = 2 * depth - 1;
          frame(
            kind,
            u,
            v,
            'Free slot at ' + time,
            'The shortest path to a free slot has ' +
              length +
              (length === 1 ? ' edge' : ' edges') +
              '. Finish checking this layer before DFS starts.',
          );
        }
        break;
      }
      case 'dfs':
        queue = [];
        path = [];
        frame(
          kind,
          u,
          0,
          'Search from ' + name,
          'Follow only links to the next BFS level. A path must end at a free slot to increase the matching.',
        );
        break;
      case 'follow': {
        path.push([u, v]);
        const start = names[path[0][0] - 1];
        if (owner > 0) {
          frame(
            kind,
            u,
            v,
            'Try moving ' + names[owner - 1],
            name +
              ' needs ' +
              time +
              '. Follow the matched edge back to ' +
              names[owner - 1] +
              ' and search for another option.',
          );
        } else if (path.length === 1) {
          frame(
            kind,
            u,
            v,
            'A direct path to ' + time,
            time + ' is free. The next step will match ' + name + ' without moving anyone.',
            true,
          );
        } else {
          const moved = path.slice(1).map(([a, b]) => names[a - 1] + ' to ' + times[b - 1]);
          frame(
            kind,
            u,
            v,
            'Make room for ' + start,
            moved.length === 1
              ? 'Move ' +
                  moved[0] +
                  '. That frees ' +
                  times[path[0][1] - 1] +
                  ' for ' +
                  start +
                  '. Take the next step to flip the path.'
              : 'This path ends at the free slot ' +
                  time +
                  '. Flip all ' +
                  (2 * path.length - 1) +
                  ' edges to fit ' +
                  start +
                  ' while keeping everyone else matched.',
            true,
          );
        }
        break;
      }
      case 'backtrack':
        path.pop();
        frame(
          kind,
          u,
          v,
          'Backtrack to ' + name,
          'The branch through ' +
            time +
            ' cannot reach a free slot at the required depth. Try another edge.',
        );
        break;
      case 'dead':
        frame(
          kind,
          u,
          0,
          'No path from ' + name,
          'There is no shortest path left from ' +
            name +
            ' in this phase. A later BFS can find a longer one.',
        );
        break;
      case 'flip':
        for (const [a, b] of path) matches[a] = b;
        frame(
          kind,
          u,
          matches[u],
          path.length > 1
            ? 'Path flipped · one more match'
            : name + ' gets ' + times[matches[u] - 1],
          path.length > 1
            ? 'The old links have been replaced. ' +
                name +
                ' now has ' +
                times[matches[u] - 1] +
                ' and every student on the path has a distinct slot.'
            : 'Add this edge to the matching. ' +
                count(matches) +
                ' of ' +
                n +
                ' students now have an interview.',
        );
        path = [];
        break;
    }
  }
  const waiting = n - count(matches);
  frame(
    'done',
    0,
    0,
    greedy ? 'Greedy is finished' : 'Maximum matching found',
    (greedy ? 'Every student had one turn. ' : 'No augmenting path remains. ') +
      (waiting
        ? waiting + (waiting === 1 ? ' student is' : ' students are') + ' still waiting.'
        : 'Every student has a slot.'),
  );
  return frames;
}

// Reverse edges travel from a slot to its previous owner. On the flip frame
// the replacement edges are already matched, so hide the released links.
export function linksFor(frame: Frame) {
  const added = frame.path;
  const released: Link[] = [];
  if (frame.kind !== 'flip') {
    for (const [, v] of added) {
      const owner = frame.matches.indexOf(v);
      if (owner > 0) released.push([owner, v]);
    }
  }
  return { added, released };
}
