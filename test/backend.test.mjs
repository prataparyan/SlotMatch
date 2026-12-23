import { test } from 'node:test';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import SwaggerParser from '@apidevtools/swagger-parser';
import { api } from '../backend/api.ts';
import { digest } from '../backend/auth.ts';

async function fixture(t, budgets = {}) {
  const db = {
    session: {
      findFirst: async ({ where }) => ({
        user: { id: where.digest === digest('a'.repeat(64)) ? 'alice' : 'bob', studentOnly: false },
      }),
    },
    auditEvent: { findMany: async () => [] },
  };
  const server = api(db, budgets).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return (path, method = 'GET', user = 'a') =>
    fetch('http://127.0.0.1:' + server.address().port + '/api/' + path, {
      method,
      headers: {
        cookie: 'slotmatch_session=' + user.repeat(64),
        'content-type': 'application/json',
      },
      ...(method !== 'GET' && { body: '{}' }),
    });
}

test('OpenAPI validates, covers every business route and uses local Swagger assets', async (t) => {
  const request = await fixture(t);
  const spec = await (await request('openapi.json')).json();
  assert.equal(spec.components.securitySchemes.session.name, 'slotmatch_session');
  assert.deepEqual(spec.servers, [{ url: '/api' }]);
  assert.equal(Object.values(spec.paths).flatMap((path) => Object.keys(path)).length, 32);
  assert(spec.paths['/campuses/{id}/analytics'].get);
  assert.deepEqual(spec.paths['/login'].post.security, []);
  assert.equal(spec.paths['/audit'].get.parameters[0].name, 'cursor');
  await SwaggerParser.validate(spec);
  const page = await request('docs/');
  assert.match(await page.text(), /swagger-ui-bundle.js/);
  assert.match(page.headers.get('content-security-policy'), /default-src 'self'/);
  for (const asset of ['swagger-ui-bundle.js', 'swagger-ui.css', 'init.js']) {
    const file = await request('docs/' + asset);
    assert.equal(file.status, 200);
    if (asset === 'init.js') assert.match(await file.text(), /validatorUrl:null/);
    else await file.arrayBuffer();
  }
});

async function throttled(response) {
  assert.equal(response.status, 429);
  assert(response.headers.has('ratelimit'));
  const seconds = Number(response.headers.get('retry-after'));
  assert(seconds > 0 && seconds <= 60);
  assert.equal((await response.json()).retryAfter, seconds);
}

test('authentication attempts share a budget before campus and password checks', async (t) => {
  const call = await fixture(t, { auth: 1 });
  assert.equal((await call('login', 'POST')).status, 400);
  await throttled(await call('STUDENTS/verify/', 'POST'));
  assert.equal((await call('openapi.json')).status, 200);
});

test('shared IP ceiling also covers public routes', async (t) => {
  const call = await fixture(t, { ip: 1 });
  assert.equal((await call('openapi.json')).status, 200);
  await throttled(await call('docs'));
});

test('read, compute and write budgets isolate signed-in accounts behind one IP', async (t) => {
  const call = await fixture(t, { read: 1, write: 3, compute: 1 });
  assert.equal((await call('audit')).status, 200);
  await throttled(await call('audit'));
  assert.equal((await call('audit', 'GET', 'b')).status, 200);
  assert.equal((await call('lab', 'POST')).status, 400);
  await throttled(await call('schedule', 'POST'));
  assert.equal((await call('schedule', 'POST', 'b')).status, 400);
  assert.equal((await call('interviews/invalid', 'POST')).status, 400);
  await throttled(await call('interviews/invalid', 'POST'));
});
