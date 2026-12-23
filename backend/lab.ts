import type { LabResult } from '../shared.ts';
import { solve, requireInput as check } from '../runtime.ts';

// A lab exercises only the plain matching routines. No drive or identity data
// is loaded. Bound the graph before expanding multiple BFS and DFS phases.
export async function runLab(input: unknown): Promise<LabResult> {
  check(
    input && typeof input === 'object' && 'slots' in input && 'options' in input,
    'Choose students and slots.',
  );
  const { slots, options } = input;
  check(
    typeof slots === 'number' && Number.isInteger(slots) && slots >= 1 && slots <= 6,
    'Choose 1 to 6 slots.',
  );
  check(
    Array.isArray(options) && options.length >= 1 && options.length <= 6,
    'Choose 1 to 6 students.',
  );
  const edges: string[] = [];
  for (const [i, row] of options.entries()) {
    check(
      Array.isArray(row) &&
        row.length <= slots &&
        new Set(row).size === row.length &&
        row.every((v) => Number.isInteger(v) && v >= 1 && v <= slots),
      'Choose distinct, valid slots for each student.',
    );
    for (const v of [...row].sort((a, b) => a - b)) edges.push(i + 1 + ' ' + v);
  }
  const graph = [options.length, slots, edges.length].join(' ') + '\n' + edges.join('\n') + '\n';
  return JSON.parse(await solve(graph, ['--lab']));
}
