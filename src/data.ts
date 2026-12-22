import type { DriveInput, Student } from '../shared.ts';
import { readSheet } from './sheets.ts';
import { applicationStatus, eligibility, slotTime } from './placementFields.ts';

export const times = Array.from(
  { length: 48 },
  (_, i) => String(i >> 1).padStart(2, '0') + (i % 2 ? ':30' : ':00'),
);
export function clock(start: string): string {
  const t = start.slice(-5);
  const time =
    (Number(t.slice(0, 2)) % 12 || 12) + t.slice(2) + (Number(t.slice(0, 2)) >= 12 ? ' PM' : ' AM');
  return start.length > 5 ? start.slice(0, 10) + ' · ' + time : time;
}
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((t) => t[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
export const topics = ['DSA', 'System design', 'Web', 'Core CS'];
const hours = times.slice(18, 23);
const rows = [
  ['Ananya Roy', 'Vikram Joshi', 'Aditya Menon', 'Meera Shah', 'Ishaan Rao', 'Kunal Das'],
  ['Zoya Khan', 'Harsh Verma', 'Rohan Sharma', 'Sana Iyer', 'Tara Singh'],
  ['Dev Patel', 'Arya Mehta', 'Vani Nair', 'Riya Kapoor', 'Neel Rao', 'Varun Garg'],
  ['Aditi Jain', 'Arjun Bose', 'Rahul Das', 'Simran Kaur'],
];
const mentors = ['Kabir Sethi', 'Nisha Gupta', 'Dhruv Iyer', 'Ira Sharma'];
const choices = [[0, 1, 2, 3, 4], [0, 1], [0], [2, 3], [2, 3], [2, 3]];
export const demo: DriveInput = {
  name: 'Campus mock interviews',
  sample: true,
  slots: mentors.flatMap((mentor, i) =>
    hours.map((time, j) => ({
      id: 'M' + i + 'S' + j,
      mentor,
      topic: topics[i],
      time,
      active: true,
    })),
  ),
  students: rows.flatMap((group, i) =>
    group.map((name, j) => ({
      id: 'ST-' + (101 + i * 10 + j),
      name,
      topic: topics[i],
      times: choices[j].map((t) => hours[t]),
    })),
  ),
};
export async function loadDriveSheets(form: FormData, name: string): Promise<DriveInput> {
  const rows = await readSheet(form.get('students'), ['topic', 'available_times']);
  if (rows.some((row) => row.college_code))
    throw Error('Import this college sheet under College → Update roster or Add company.');
  const students: Student[] = [];
  for (const [i, row] of rows.entries()) {
    const line = 'Students row ' + (i + 2);
    const id = row.student_id || row.enrollment_id;
    if (!id) throw Error(line + ' needs a student_id or enrollment_id.');
    if (row.student_id && row.enrollment_id && row.student_id !== row.enrollment_id)
      throw Error(line + ' has conflicting student_id and enrollment_id values.');
    if (row.eligible !== undefined) {
      const eligible = eligibility(row.eligible.toLowerCase());
      if (eligible === undefined) throw Error(line + ' needs Yes or No for eligible.');
      if (!eligible) continue;
    }
    const status = applicationStatus(row.status?.toLowerCase() || '');
    if (!status) throw Error(line + ' needs Applied, Shortlisted or Not shortlisted.');
    if (status !== 'SHORTLISTED') continue;
    const times = [...new Set(row.available_times.split('|').map(slotTime).filter(Boolean))];
    if (!times.length) throw Error(line + ' needs at least one available start time.');
    students.push({ id, name: row.name || 'Student ' + id, topic: row.topic, times });
  }
  if (!students.length) throw Error('No eligible, shortlisted students to import.');
  const slots = await readSheet(form.get('slots'), ['slot_id', 'mentor_id', 'topic', 'start_time']);
  if (slots.some((row) => row.college_code))
    throw Error('Import these slots from the matching college’s company drive.');
  return {
    sample: false,
    name,
    students,
    slots: slots.map((s) => ({
      id: s.slot_id,
      mentor: s.mentor_id,
      topic: s.topic,
      time: slotTime(s.start_time),
      active: !['0', 'no', 'false'].includes(s.active?.toLowerCase()),
    })),
  };
}
