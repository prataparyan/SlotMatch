import express, { type Express } from 'express';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { join } from 'node:path';
export const root = fileURLToPath(new URL('.', import.meta.url));
const bin = join(root, 'build', process.platform === 'win32' ? 'solver.exe' : 'solver');
export function requireInput(condition: unknown, message: string): asserts condition {
  if (!condition) throw Object.assign(new Error(message), { status: 400 });
}
let running = 0;
export async function solve(input: string, args: string[] = []) {
  if (running >= 6) throw Object.assign(new Error('Busy. Please retry.'), { status: 503 });
  running++;
  try {
    const task = promisify(execFile)(bin, args, { timeout: 6000, maxBuffer: 10000000 });
    task.child.stdin!.on('error', () => {});
    task.child.stdin!.end(input);
    return (await task).stdout.trim();
  } finally {
    running--;
  }
}
export async function start(app: Express, port: number, name: string) {
  let vite: import('vite').ViteDevServer | undefined;
  if (process.argv.includes('--dev')) {
    const { createServer } = await import('vite');
    vite = await createServer({
      root,
      server: {
        middlewareMode: true,
        hmr: { port: port + 1 },
        watch: { ignored: ['**/.slotmatch/**'] },
        fs: { deny: ['.env', '.env.*', '**/.git/**', '**/.slotmatch/**', '**/*.{pem,crt}'] },
      },
    });
    app.use(vite.middlewares);
  } else app.use(express.static(join(root, 'dist')));
  try {
    return await new Promise<import('node:http').Server>((resolve, reject) => {
      const server = app.listen(port, process.env.HOST || '127.0.0.1', (error) => {
        if (error) return reject(error);
        console.log(
          name + ' → http://localhost:' + (server.address() as import('node:net').AddressInfo).port,
        );
        resolve(server);
      });
      app.locals.attachRealtime?.(server);
    });
  } catch (error) {
    await vite?.close();
    throw error;
  }
}
