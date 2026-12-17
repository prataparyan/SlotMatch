import { parseCSV } from './utils.js';

export const times = Array.from(
  { length: 48 },
  (_, i) => String(i >> 1).padStart(2, '0') + (i % 2 ? ':30' : ':00'),
);
export const clock = (t) =>
  (Number(t.slice(0, 2)) % 12 || 12) + t.slice(2) + (Number(t.slice(0, 2)) >= 12 ? ' PM' : ' AM');
export const initials = (name) =>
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
export const demo = {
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
export async function loadCSV(form) {
  const a = await parseCSV(form.get('students'), ['student_id', 'topic', 'available_times'], 2000);
  const b = await parseCSV(
    form.get('slots'),
    ['slot_id', 'mentor_id', 'topic', 'start_time'],
    2000,
  );
  return {
    sample: false,
    name: 'Imported interviews',
    students: a.map((s) => ({
      id: s.student_id,
      name: s.name || 'Student ' + s.student_id,
      topic: s.topic,
      times: [...new Set(s.available_times.split('|').map((x) => x.trim()))],
    })),
    slots: b.map((s) => ({
      id: s.slot_id,
      mentor: s.mentor_id,
      topic: s.topic,
      time: s.start_time,
      active: !['0', 'no', 'false'].includes(s.active?.toLowerCase()),
    })),
  };
}
