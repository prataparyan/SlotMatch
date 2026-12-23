import http from 'k6/http';
import { check, sleep } from 'k6';

const tokens = JSON.parse(__ENV.TOKENS);
export const options = {
  vus: tokens.length,
  duration: '15s',
  thresholds: {
    http_req_failed: ['rate==0'],
    checks: ['rate==1'],
    http_req_duration: ['p(95)<250'],
  },
};

export default function () {
  const response = http.get(
    'http://127.0.0.1:' + __ENV.TEST_PORT + '/api/drives/' + __ENV.DRIVE + '/interviews',
    { cookies: { slotmatch_session: tokens[__VU - 1] }, redirects: 0, timeout: '3s' },
  );
  check(response, {
    authorized: (r) => r.status === 200,
    'all appointments returned': (r) =>
      r.status === 200 &&
      r.json('version') === 1 &&
      r.json('live').length === Number(__ENV.SIZE) &&
      r.json('live.0.phase') === 'scheduled',
  });
  sleep(0.25);
}
