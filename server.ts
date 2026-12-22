import { existsSync } from 'node:fs';
import { api } from './backend/api.ts';
import { database } from './backend/database.ts';
import { campusDatabases, isSplit } from './backend/campusDatabases.ts';
import { start } from './runtime.ts';
if (existsSync('.env')) process.loadEnvFile('.env');
const port = Number(process.env.PORT || 4210);
if (!process.env.DATABASE_URL && process.env.NODE_ENV === 'production') {
  throw Error('Configure DATABASE_URL for production.');
}
console.log(
  'Preparing ' + (process.env.DATABASE_URL ? 'configured' : 'project-local') + ' PostgreSQL…',
);
const split = !process.env.DATABASE_URL && isSplit();
const db = split ? await campusDatabases() : await database({ url: process.env.DATABASE_URL });
if (split) console.log('Separate Noida, Guna and Solan databases ready.');
try {
  const server = await start(api(db.prisma), port, 'SlotMatch');
  server.on('close', () => db.close());
} catch (error) {
  await db.close();
  if (!(error instanceof Error && 'code' in error) || error.code !== 'EADDRINUSE') throw error;
  console.error(
    'Port ' +
      port +
      ' is already in use. Stop the previous server with Ctrl+C in its terminal, or set PORT to a free port.',
  );
  process.exitCode = 1;
}
