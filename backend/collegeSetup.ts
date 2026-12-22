import type { PrismaClient } from '@prisma/client';
import { readFile } from 'node:fs/promises';
import { campuses } from '../src/collegeDirectory.ts';
import { readSheet } from '../src/sheets.ts';
import { insertCollege } from './colleges.ts';

const companies = new Map([
  ['JIIT-NOIDA', 'Noida Labs'],
  ['JUIT-SOLAN', 'Solan Systems'],
  ['JUIT-GUNA', 'Guna Tech'],
]);

async function sample(file: string, headers: string[]) {
  const bytes = await readFile(new URL('../examples/colleges/' + file, import.meta.url));
  return readSheet(new File([bytes], file), headers, true);
}

// Explicit demo setup only. Never assign campuses to an arbitrary signup or overwrite a roster.
export async function setupColleges(db: PrismaClient, username: string) {
  const owner = await db.user.findUnique({
    where: { username, studentOnly: false },
    select: { id: true },
  });
  if (!owner) throw Error('Choose an existing organizer username.');
  const sheets = await Promise.all(
    campuses.map(async ({ code, name }) => ({
      code,
      name,
      company: companies.get(code)!,
      rows: await sample(code + '-Students.xlsx', [
        'college_code',
        'enrollment_id',
        'name',
        'eligible',
        'status',
        'topic',
        'available_times',
      ]),
      slots: await sample(code + '-Slots.csv', [
        'college_code',
        'slot_id',
        'mentor_id',
        'topic',
        'start_time',
      ]),
    })),
  );
  return db.$transaction(
    async (tx) => {
      const created = [];
      for (const { code, name, company, rows, slots } of sheets) {
        const existing = await tx.college.findUnique({ where: { code } });
        if (existing) {
          if (existing.ownerId !== owner.id || existing.name !== name)
            throw Error('College code ' + code + ' is already assigned elsewhere.');
          continue;
        }
        await insertCollege(tx, owner.id, { code, name, rows }, [
          { company, date: '2027-01-12', applications: rows, slots },
        ]);
        created.push(code);
      }
      return created;
    },
    { timeout: 30000 },
  );
}
