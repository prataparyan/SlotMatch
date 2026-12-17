import express from 'express';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { join } from 'node:path';
export const root = fileURLToPath(new URL('.', import.meta.url));
const bin = join(root, 'build', process.platform === 'win32' ? 'solver.exe' : 'solver');
export function requireInput(condition, message) {
  if (!condition) throw Object.assign(new Error(message), { status: 400 });
}
let running = 0;
export async function solve(input, args = []) {
  if (running >= 6) throw Object.assign(new Error('Busy. Please retry.'), { status: 503 });
  running++;
  try {
    const task = promisify(execFile)(bin, args, { timeout: 6000, maxBuffer: 10000000 });
    task.child.stdin.on('error', () => {});
    task.child.stdin.end(input);
    return (await task).stdout.trim();
  } finally {
    running--;
  }
}
export function api(path, compute) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));
  app.get('/api/health', (req, res) => res.json({ ok: true }));
  app.post(path, async (req, res) => {
    requireInput(req.body && typeof req.body === 'object', 'Expected a JSON object.');
    res.json(await compute(req.body));
  });
  app.use('/api', (req, res) => res.status(404).json({ error: 'Unknown endpoint.' }));
  app.use((error, req, res, next) => {
    if (!error.status) console.error(error);
    res
      .status(error.status || 500)
      .json({
        error:
          error.type === 'entity.parse.failed'
            ? 'Invalid JSON.'
            : error.status
              ? error.message
              : 'Calculation failed. Check the server logs.',
      });
  });
  return app;
}
export async function start(app, port, name) {
  if (process.argv.includes('--dev')) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      root,
      server: { middlewareMode: true, hmr: { port: port + 1 } },
    });
    app.use(vite.middlewares);
  } else app.use(express.static(join(root, 'dist')));
  app.listen(port, process.env.HOST || '127.0.0.1', (error) => {
    if (error) throw error;
    console.log(name + ' → http://localhost:' + port);
  });
}
