import { existsSync } from 'node:fs';
import { api } from './backend/api.ts';
import { database } from './backend/database.ts';
import { campusDatabases, isSplit } from './backend/campusDatabases.ts';
import { hostedCampuses, campusUrls } from './backend/hostedCampuses.ts';
import { start } from './runtime.ts';
const neon = process.argv.includes('--neon');
if (!neon && existsSync('.env')) process.loadEnvFile('.env');
const urls = campusUrls(process.env);
if (neon && !urls) throw Error('Configure all three campus databases in .env.campuses.');
const port = Number(process.env.PORT || 4210);
if (!urls && !process.env.DATABASE_URL && process.env.NODE_ENV === 'production') {
  throw Error('Configure DATABASE_URL or all three campus database URLs for production.');
}
console.log(
  'Preparing ' +
    (urls || process.env.DATABASE_URL ? 'configured' : 'project-local') +
    ' PostgreSQL…',
);
const db = urls
  ? await hostedCampuses(urls, neon && process.argv.includes('--public-dns'))
  : !process.env.DATABASE_URL && isSplit()
    ? await campusDatabases()
    : await database({ url: process.env.DATABASE_URL });
if (db.prisma instanceof Map) console.log('Separate Noida, Guna and Solan databases ready.');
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
