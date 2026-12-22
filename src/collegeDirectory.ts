export const campuses = [
  { code: 'JIIT-NOIDA', name: 'Jaypee Institute of Information Technology, Noida' },
  { code: 'JUIT-SOLAN', name: 'JUIT Solan' },
  { code: 'JUIT-GUNA', name: 'JUIT Guna' },
];

export const namedCampus = (code: string | undefined) => campuses.find((c) => c.code === code);
