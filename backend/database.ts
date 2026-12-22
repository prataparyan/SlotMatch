import { errorMessage } from '../shared.ts';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { root } from '../runtime.ts';

async function freePort() {
  const socket = createServer();
  return new Promise<number>((resolve, reject) => {
    socket.on('error', reject);
    socket.listen(0, '127.0.0.1', () => {
      const { port } = socket.address() as import('node:net').AddressInfo;
      socket.close(() => resolve(port));
    });
  });
}

export async function localPostgres(folder: string) {
  const { default: EmbeddedPostgres } = await import('embedded-postgres');
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const databaseDir = join(folder, 'pgdata');
  const secret = join(folder, 'postgres.secret');
  const fresh = !existsSync(join(databaseDir, 'PG_VERSION'));
  if (fresh && !existsSync(secret)) {
    writeFileSync(secret, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
  }
  const password = readFileSync(secret, 'utf8').trim();
  const port = await freePort();
  const db = new EmbeddedPostgres({
    databaseDir,
    port,
    password,
    user: 'slotmatch',
    authMethod: 'scram-sha-256',
    persistent: true,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    postgresFlags: ['-h', '127.0.0.1', '-k', '', '-c', 'shared_buffers=32MB'],
    onLog: () => {},
    onError: () => console.error('Local database connection closed.'),
  });
  if (fresh) await db.initialise();
  try {
    await db.start();
  } catch {
    throw Error(
      'Local PostgreSQL could not start. Check whether another SlotMatch process is already using this data folder.',
    );
  }
  return { db, url: 'postgresql://slotmatch:' + password + '@127.0.0.1:' + port + '/postgres' };
}

export async function database({
  url,
  folder = join(root, '.slotmatch'),
}: { url?: string; folder?: string } = {}) {
  const local = url ? null : await localPostgres(folder);
  const connectionString = url || local!.url;
  let prisma: PrismaClient | undefined;
  const close = async () => {
    try {
      await prisma?.$disconnect();
    } finally {
      await local?.db.stop();
    }
  };
  try {
    // Apply only the versioned migrations. Never run db push/reset at startup.
    await promisify(execFile)(
      process.execPath,
      [join(root, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy'],
      {
        cwd: root,
        env: {
          ...process.env,
          DATABASE_URL: connectionString,
          PRISMA_HIDE_UPDATE_MESSAGE: '1',
          CHECKPOINT_DISABLE: '1',
        },
        timeout: 60000,
      },
    );
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString, max: 8, connectionTimeoutMillis: 5000 }),
    });
    await prisma.$connect();
    await prisma.user.count();
    return { prisma, close };
  } catch (err) {
    await close();
    throw Error(
      'Database connection or migration failed. ' +
        errorMessage(err).replaceAll(connectionString, '[database URL]'),
    );
  }
}
