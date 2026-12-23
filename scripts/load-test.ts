import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { api } from '../backend/api.ts';
import { digest } from '../backend/auth.ts';
import { database } from '../backend/database.ts';
import { createDrive, prepareDrive } from '../backend/drives.ts';

// Never accept a target URL or reuse the developer's database, accounts or cookies.
const local = join(process.cwd(), 'build', process.platform === 'win32' ? 'k6.exe' : 'k6');
const binary = process.env.K6_BIN || (existsSync(local) ? local : 'k6');
const viewers = 8;
const size = 500;
const folder = await mkdtemp(join(tmpdir(), 'slotmatch-load-'));
let db: Awaited<ReturnType<typeof database>> | undefined;
let server: Server | undefined;
try {
  db = await database({ folder });
  const { prisma } = db;
  const tokens = Array.from({ length: viewers }, () => randomBytes(32).toString('hex'));
  const accounts = await Promise.all(
    tokens.map((token, i) =>
      prisma.user.create({
        data: {
          username: 'synthetic_' + i,
          passwordHash: 'disabled',
          sessions: { create: { digest: digest(token), expiresAt: new Date(Date.now() + 300000) } },
        },
      }),
    ),
  );
  const slots = Array.from({ length: size }, (_, i) => ({
    id: 'slot-' + i,
    mentor: 'Mentor ' + Math.floor(i / 10),
    topic: 'DSA',
    time: String(9 + (i % 10)).padStart(2, '0') + ':00',
    active: true,
  }));
  const students = slots.map((s, i) => ({
    id: 'id-' + i,
    name: 'Student ' + i,
    topic: s.topic,
    times: [s.time],
  }));
  const plan = await prepareDrive({ name: 'Synthetic load test', students, slots });
  const drive = await prisma.$transaction((tx) => createDrive(tx, accounts[0].id, plan), {
    timeout: 20000,
  });
  await prisma.membership.createMany({
    data: accounts.slice(1).map((user) => ({
      driveId: drive.id,
      userId: user.id,
      role: 'VIEWER' as const,
    })),
  });
  await prisma.$executeRaw`ANALYZE "Assignment"`;
  await prisma.$executeRaw`ANALYZE "Student"`;
  server = api(prisma).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('Missing test port.');
  console.log(
    'Testing the live timetable with',
    size,
    'bookings and',
    viewers,
    'authenticated users.',
  );
  const child = spawn(
    binary,
    ['run', '--quiet', '--no-usage-report', '--address', '', 'load/interviews.js'],
    {
      stdio: 'inherit',
      env: {
        PATH: process.env.PATH,
        HOME: folder,
        K6_NO_COLOR: 'true',
        TEST_PORT: String(address.port),
        DRIVE: drive.id,
        SIZE: String(size),
        TOKENS: JSON.stringify(tokens),
      },
    },
  );
  const [code] = await once(child, 'exit').catch((err: NodeJS.ErrnoException) => {
    if (err.code === 'ENOENT')
      throw Error('Install k6 or set K6_BIN to the path of the k6 executable.');
    throw err;
  });
  if (code !== 0) process.exitCode = 1;
} finally {
  if (server?.listening) {
    server.close();
    await once(server, 'close');
  }
  await db?.close();
  await rm(folder, { recursive: true, force: true });
}
