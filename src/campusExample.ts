// Synthetic records only. These are also the downloadable spreadsheet examples.
const names = [
  'Riya',
  'Ishaan',
  'Nisha',
  'Vikram',
  'Dev',
  'Aditi',
  'Kabir',
  'Meera',
  'Aditya',
  'Zoya',
];
const families = [
  'Sharma',
  'Jain',
  'Patel',
  'Gupta',
  'Rao',
  'Joshi',
  'Das',
  'Roy',
  'Khan',
  'Sethi',
];
export const exampleRoster = Array.from({ length: 100 }, (_, index) => ({
  enrollment_id: String(index + 1),
  name: index === 19 ? 'Aryan Singh' : names[index % 10] + ' ' + families[Math.floor(index / 10)],
  email: 'student' + (index + 1) + '@example.invalid',
  eligible: index < 90 ? 'Yes' : 'No',
}));
const halfHours = ['09:00', '09:30', '10:00', '10:30', '11:00', '11:30', '12:00', '12:30', '13:00'];
export const exampleApplications = exampleRoster.slice(0, 50).map(({ enrollment_id }, i) => ({
  enrollment_id,
  status: i < 45 ? 'Shortlisted' : i < 48 ? 'Under review' : 'Not shortlisted',
  topic: i < 45 ? 'DSA' : '',
  available_times: i < 45 ? halfHours[i % 9] : '',
}));
export const exampleSlots = exampleApplications.slice(0, 45).map((row, i) => ({
  slot_id: 'slot-' + (i + 1),
  mentor_id: 'Panel ' + (Math.floor(i / 9) + 1),
  topic: 'DSA',
  start_time: row.available_times,
}));
export const exampleAllocations = [
  {
    enrollment_id: '20',
    status: 'Shortlisted',
    topic: 'System design',
    mentor_id: 'Anika Shah',
    start_time: '14:00',
  },
  {
    enrollment_id: '12',
    status: 'Shortlisted',
    topic: 'System design',
    mentor_id: 'Dev Kumar',
    start_time: '14:00',
  },
  { enrollment_id: '35', status: 'Applied', topic: '', mentor_id: '', start_time: '' },
];
