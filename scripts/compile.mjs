import { mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
mkdirSync('build', { recursive: true });
const compiler = process.env.CXX || 'c++';
const result = spawnSync(
  compiler,
  [
    '-std=c++17',
    '-O2',
    '-Wall',
    '-Wextra',
    '-pedantic',
    'cpp/solver.cpp',
    '-o',
    process.platform === 'win32' ? 'build/solver.exe' : 'build/solver',
  ],
  { stdio: 'inherit' },
);
if (result.error)
  console.error('Install a C++17 compiler or set CXX to its path.', result.error.message);
process.exitCode = result.status ?? 1;
