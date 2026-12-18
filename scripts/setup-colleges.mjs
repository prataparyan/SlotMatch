import { existsSync } from 'node:fs';
import { database } from '../backend/database.mjs';
import { setupColleges } from '../backend/collegeSetup.mjs';

if (existsSync('.env')) process.loadEnvFile('.env');
const username = process.argv[2]?.trim().toLowerCase();
if (!username) throw Error('Usage: npm run setup:colleges -- <organizer username>');
if (process.env.NODE_ENV === 'production')
  throw Error('Use synthetic college rosters only in a demo database.');
const db = await database({ url: process.env.DATABASE_URL });
try {
  const added = await setupColleges(db.prisma, username);
  console.log(
    added.length ? 'Created ' + added.join(', ') : 'These colleges already exist. Nothing changed.',
  );
} finally {
  await db.close();
}
