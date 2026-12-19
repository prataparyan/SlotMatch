import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { handle } from '../backend/auth.mjs';
import { localFolder } from '../backend/campusDatabases.mjs';
import { splitColleges } from '../backend/splitColleges.mjs';

if (existsSync('.env')) process.loadEnvFile('.env');
if (process.env.DATABASE_URL || process.env.NODE_ENV === 'production')
  throw Error('This migration supports the local demo database only.');
const [username, destination] = process.argv.slice(2);
if (!username || !destination)
  throw Error('Usage: npm run split:colleges -- <existing owner> <new private folder>');
const output = resolve(destination);
if (output === process.cwd() || output.startsWith(process.cwd() + '/'))
  throw Error('Keep credentials outside the project.');
console.log('Verified records', await splitColleges(localFolder, handle(username), output));
console.log('Saved the two new owner logins in', output);
console.log('noida_owner keeps the previous password. Sign in again after starting the server.');
