import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadDriveSheets } from '../src/data.js';
import { schedule } from '../schedule.mjs';

function sample(name) {
  return new File([readFileSync(new URL('../public/' + name, import.meta.url))], name);
}

function load(students, slots = sample('Interviewers.xlsx')) {
  const form = new FormData();
  form.set('students', students);
  form.set('slots', slots);
  return loadDriveSheets(form, 'Placement drive');
}

test('Schedule imports both Excel templates by enrollment ID and matches available times', async () => {
  const drive = await load(sample('Students.xlsx'));
  assert.equal(drive.name, 'Placement drive');
  assert.equal(drive.students.length, 5);
  assert.equal(drive.slots.length, 5);
  assert.deepEqual(drive.students[0], {
    id: '20',
    name: 'Aryan Singh',
    topic: 'DSA',
    times: ['09:00', '09:30'],
  });
  const { optimized } = await schedule(drive);
  assert.equal(optimized.matches.length, 4);
  assert.ok(optimized.matches.some((m) => m.student === '21' && m.slot === 'S01'));
  assert.deepEqual(optimized.waiting, [{ student: '24', reason: 'No compatible slot' }]);
});

test('Schedule still accepts both CSV samples', async () => {
  const drive = await load(sample('students.csv'), sample('slots.csv'));
  assert.equal(drive.students[0].name, 'Student 1');
  const { optimized } = await schedule(drive);
  assert.equal(optimized.matches.length, 8);
});

test('Standalone timetable imports cannot combine college sheets', async () => {
  const tagged = new File(
    ['college_code,enrollment_id,topic,available_times\nJUIT-SOLAN,120,DSA,09:00'],
    'branch.csv',
  );
  await assert.rejects(load(tagged), /College/);
});

test('Mixed formats preserve leading zeroes and skip ineligible or pending applicants', async () => {
  const students = new File(
    [
      'enrollment_id,eligible,status,topic,available_times\n' +
        '001,Yes,Shortlisted,DSA,9:00|09:00\n' +
        '002,No,Shortlisted,Web,10:00\n' +
        '003,Yes,Applied,,\n' +
        '004,Yes,Not shortlisted,,\n',
    ],
    'shortlist.csv',
  );
  const drive = await load(students);
  assert.deepEqual(drive.students, [
    { id: '001', name: 'Student 001', topic: 'DSA', times: ['09:00'] },
  ]);
});

test('Invalid or empty shortlists cannot replace a drive', async () => {
  const student = (row) =>
    new File(
      ['student_id,enrollment_id,eligible,status,topic,available_times\n' + row],
      'list.csv',
    );
  await assert.rejects(load(student('A,B,Yes,,Web,10:00')), /conflicting/);
  await assert.rejects(load(student(',,Yes,,Web,10:00')), /student_id or enrollment_id/);
  await assert.rejects(load(student('A,,Yes,Applied,Web,10:00')), /No eligible/);
  await assert.rejects(load(student('A,,Maybe,,Web,10:00')), /Yes or No/);
  await assert.rejects(load(student('A,,Yes,Typo,Web,10:00')), /Shortlisted/);
  await assert.rejects(load(sample('Interviewers.xlsx')), /available_times/);
  await assert.rejects(load(new File(['invalid'], 'broken.xlsx')), /Could not read broken.xlsx/);
});
