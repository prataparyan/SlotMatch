export function requireInput(condition: unknown, message: string): asserts condition {
  if (!condition) throw Error(message);
}

// Each run gets a fresh CLI instance so that stdin, stdout and the algorithm
// trace cannot leak across previews. Graph input contains only ASCII numbers.
export async function solve(input: string, args: string[] = []) {
  const { default: createSolver } = await import('slotmatch:solver');
  let offset = 0;
  const lines: string[] = [];
  const errors: string[] = [];
  const result = await createSolver({
    arguments: args,
    stdin: () => (offset < input.length ? input.charCodeAt(offset++) : null),
    print: (line) => lines.push(line),
    printErr: (line) => errors.push(line),
  });
  if (result.EXITSTATUS || !lines.length)
    throw Error(errors.join(' ') || 'The solver could not build this schedule.');
  return lines.join('\n').trim();
}
