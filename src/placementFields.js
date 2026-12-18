// College and standalone imports use the same spreadsheet vocabulary.
export function eligibility(flag) {
  if (['yes', '1', 'true', 'eligible'].includes(flag)) return true;
  if (['no', '0', 'false', 'ineligible'].includes(flag)) return false;
}

const statuses = new Map([
  ['applied', 'APPLIED'],
  ['under review', 'APPLIED'],
  ['shortlisted', 'SHORTLISTED'],
  ['scheduled', 'SHORTLISTED'],
  ['not shortlisted', 'REJECTED'],
  ['rejected', 'REJECTED'],
]);

export function applicationStatus(status) {
  return statuses.get(status.replaceAll('_', ' ') || 'shortlisted');
}

export function slotTime(value) {
  const time = typeof value === 'string' ? value.normalize('NFKC').trim() : '';
  return /^\d:\d\d$/.test(time) ? '0' + time : time;
}
