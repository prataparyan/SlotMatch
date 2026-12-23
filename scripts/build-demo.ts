import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'vite';

// Compile the exact same CLI as the server. No server, database or credentials
// are copied into the static site. Keep it separate from the full app in dist/.
mkdirSync('build', { recursive: true });
const modulePath = resolve('build/demo-solver.mjs');
execFileSync(
  process.env.EMXX || 'em++',
  [
    'cpp/solver.cpp',
    '-std=c++17',
    '-O2',
    '-sMODULARIZE',
    '-sEXPORT_ES6',
    '-sENVIRONMENT=web',
    '-sSINGLE_FILE',
    '-sEXIT_RUNTIME',
    '-sALLOW_MEMORY_GROWTH',
    '-sINCOMING_MODULE_JS_API=arguments,stdin,print,printErr',
    '-o',
    modulePath,
  ],
  { stdio: 'inherit' },
);

await build({
  configFile: false,
  root: resolve('src/demo'),
  envDir: false,
  publicDir: false,
  resolve: {
    alias: [
      { find: 'slotmatch:solver', replacement: modulePath },
      { find: /^\.\.?\/runtime\.ts$/, replacement: resolve('src/demo/browserRuntime.ts') },
    ],
  },
  build: { outDir: resolve('build/demo'), emptyOutDir: true },
});
copyFileSync('public/mark.svg', 'build/demo/mark.svg');
