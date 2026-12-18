import { installColleges } from './colleges.mjs';
import express from 'express';
import { requireInput as check } from '../runtime.mjs';
import { schedule } from '../schedule.mjs';
import { handle, installAuth } from './auth.mjs';
import { studentSession, changeStudentLogin } from './student.mjs';
import {
  httpError,
  listDrives,
  prepareDrive,
  createDrive,
  getDrive,
  shareDrive,
  updateDrive,
} from './drives.mjs';

export function api(db) {
  const app = express();
  app.disable('x-powered-by');
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!['GET', 'HEAD'].includes(req.method)) {
      const origin = req.get('origin');
      const expected = process.env.APP_ORIGIN || req.protocol + '://' + req.get('host');
      if ((origin && origin !== expected) || req.get('sec-fetch-site') === 'cross-site')
        throw httpError(403, 'Use the app on its own origin.');
      if (!req.is('application/json')) throw httpError(415, 'Expected JSON.');
    }
    next();
  });
  app.use(express.json({ limit: '2mb' }));
  app.get('/api/health', async (req, res) => {
    await db.$queryRaw`SELECT 1`;
    res.json({ ok: true });
  });
  installAuth(app, db);
  app.get('/api/session', async (req, res) => {
    if (req.user.studentOnly) return res.json(await studentSession(db, req.user));
    res.json({ username: req.user.username, drives: await listDrives(db, req.user.id) });
  });
  app.use('/api', (req, res, next) => {
    if (req.user.studentOnly)
      throw httpError(403, 'Student accounts can only view their own session.');
    next();
  });
  app.post('/api/schedule', async (req, res) => res.json(await schedule(req.body || {})));
  app.post('/api/drives', async (req, res) => {
    const prepared = await prepareDrive(req.body);
    const drive = await db.$transaction((tx) => createDrive(tx, req.user.id, prepared), {
      timeout: 20000,
    });
    res.status(201).json(drive);
  });
  app.param('id', (req, res, next, id) => {
    check(/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id), 'Invalid drive.');
    next();
  });
  installColleges(app, db);
  app.get('/api/drives/:id', async (req, res) =>
    res.json(await getDrive(db, req.params.id, req.user.id)),
  );
  app.put('/api/drives/:id', async (req, res) =>
    res.json(await updateDrive(db, req.params.id, req.user.id, req.body)),
  );
  app.post('/api/drives/:id/student-login', async (req, res) => {
    res.json(await changeStudentLogin(db, req.params.id, req.user.id, req.body || {}));
  });
  app.put('/api/drives/:id/members', async (req, res) => {
    const username = handle(req.body?.username);
    res.json(await shareDrive(db, req.params.id, req.user.id, { ...req.body, username }));
  });
  app.use('/api', (req, res) => res.status(404).json({ error: 'Unknown endpoint.' }));
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
    if (err.status === 413) return res.status(413).json({ error: 'Use a roster under 2 MB.' });
    if (err.status >= 400 && err.status <= 503 && err.status !== 500)
      return res.status(err.status).json({ error: err.message });
    console.error('Request failed', err.name, err.code);
    res.status(500).json({ error: 'Unable to complete this request. Please retry.' });
  });
  return app;
}
