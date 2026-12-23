import type { PrismaClient } from '@prisma/client';
import type { Session } from '../shared.ts';
import { installColleges } from './colleges.ts';
import { auditPage } from './audit.ts';
import { limits, type Budgets } from './limits.ts';
import { installDocs } from './openapi.ts';
import express from 'express';
import { requireInput as check } from '../runtime.ts';
import { schedule } from '../schedule.ts';
import { runLab } from './lab.ts';
import { handle, installAuth, tokenFor } from './auth.ts';
import { campuses } from '../src/collegeDirectory.ts';
import { campusOwner } from '../src/campusOwner.ts';
import { studentSession, changeStudentLogin } from './student.ts';
import { attachRealtime, LiveChannel } from './realtime.ts';
import { changeInterview } from './interviews.ts';
import {
  httpError,
  listDrives,
  prepareDrive,
  createDrive,
  deleteDrive,
  getDrive,
  liveInterviews,
  getCapacity,
  shareDrive,
  updateDrive,
  previewDrive,
} from './drives.ts';

export function api(db: PrismaClient | Map<string, PrismaClient>, budgets: Budgets = {}) {
  const app = express();
  app.disable('x-powered-by');
  const quotas = limits(budgets);
  app.use('/api', quotas.ip);
  app.post(
    [
      '/api/login',
      '/api/register',
      '/api/students/login',
      '/api/students/register',
      '/api/students/verify',
      '/api/change-password',
    ],
    quotas.auth,
  );
  installDocs(app);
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
  const isolated = db instanceof Map;
  const channels = new Map<string, LiveChannel>();
  function routesFor(client: PrismaClient, code = '') {
    const channel = new LiveChannel(client);
    channels.set(code, channel);
    return campusRoutes(client, isolated, channel, quotas);
  }
  app.locals.attachRealtime = (server: import('node:http').Server) =>
    attachRealtime(server, channels);
  app.get('/api/health', async (_req, res) => {
    const clients = isolated ? [...db.values()] : [db];
    await Promise.all(clients.map((client) => client.$queryRaw`SELECT 1`));
    res.json({ ok: true });
  });
  if (isolated) {
    const routes = new Map([...db].map(([code, client]) => [code, routesFor(client, code)]));
    app.get('/api/colleges', (_req, res) => res.json(campuses));
    // Only public sign-in endpoints can select a campus. After login the entire
    // cookie (including the database prefix) is checked in that database.
    app.post(
      [
        '/api/login',
        '/api/register',
        '/api/students/login',
        '/api/students/register',
        '/api/students/verify',
      ],
      (req, _res, next) => {
        let code = String(req.body?.college ?? '')
          .trim()
          .toUpperCase();
        if (['/api/login', '/api/register'].includes(req.path.toLowerCase().replace(/\/$/, ''))) {
          const username = handle(req.body?.username);
          const owner = campuses.find((c) => campusOwner(c.code) === username);
          if (owner) {
            check(!code || code === owner.code, 'Select the college for this owner.');
            code = owner.code;
          }
        }
        check(routes.has(code), 'Select your college.');
        req.campusCode = code;
        next();
      },
    );
    app.use((req, res, next) => {
      if (!/^\/api(?:\/|$)/i.test(req.path)) return next();
      const code = req.campusCode || tokenFor(req)?.split('.')[0];
      const route = code && routes.get(code);
      if (!route) {
        if (req.path === '/api/session' && req.method === 'GET')
          return res.json({ username: null, drives: [], isolated: true });
        if (req.path === '/api/logout' && req.method === 'POST')
          return res.clearCookie('slotmatch_session', { path: '/api' }).json({ ok: true });
        throw httpError(401, 'Sign in again to access your college.');
      }
      req.campusCode = code;
      return route(req, res, next);
    });
  } else app.use(routesFor(db));
  app.use(
    (
      err: Error & { type?: string; status?: number; code?: string },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      if (err.type === 'entity.parse.failed')
        return res.status(400).json({ error: 'Invalid JSON.' });
      if (err.status === 413) return res.status(413).json({ error: 'Use a roster under 2 MB.' });
      if (err.status === 429) res.set('Retry-After', '1');
      if (err.status && err.status >= 400 && err.status <= 503 && err.status !== 500)
        return res.status(err.status).json({ error: err.message });
      console.error('Request failed', err.name, err.code);
      res.status(500).json({ error: 'Unable to complete this request. Please retry.' });
    },
  );
  return app;
}

function campusRoutes(
  db: PrismaClient,
  isolated: boolean,
  live: LiveChannel,
  quotas: ReturnType<typeof limits>,
) {
  const app = express.Router();
  app.post(
    [
      '/api/logout',
      '/api/change-password',
      '/api/login',
      '/api/register',
      '/api/students/login',
      '/api/students/register',
    ],
    (_req, res, next) => {
      res.once('finish', () => {
        if (res.statusCode < 300) live.publish();
      });
      next();
    },
  );
  installAuth(app, db);
  app.use('/api', quotas.account);
  app.post('/api/interviews/:liveId', async (req, res) => {
    const { driveId, collegeId, studentId, next } = await changeInterview(
      db,
      req.user,
      req.params.liveId,
      req.body || {},
    );
    live.publish({ driveId, collegeId, students: [studentId], statusOnly: true });
    res.json(next);
  });
  app.get('/api/session', async (req, res) => {
    const info: Session = req.user.studentOnly
      ? await studentSession(db, req.user)
      : { username: req.user.username, drives: await listDrives(db, req.user.id) };
    res.json(isolated ? { ...info, isolated: true, campusCode: req.campusCode } : info);
  });
  app.use('/api', (req, _res, next) => {
    if (req.user.studentOnly)
      throw httpError(403, 'Student accounts can only view their own session.');
    next();
  });
  app.get('/api/audit', async (req, res) =>
    res.json(await auditPage(db, req.user.id, req.query.cursor)),
  );
  app.post(
    [
      '/api/schedule',
      '/api/lab',
      '/api/drives',
      '/api/drives/:id/preview',
      '/api/drives/:id/student-login',
      '/api/campuses',
      '/api/campuses/:id/placements',
      '/api/campuses/:id/placements/preview',
    ],
    quotas.compute,
  );
  app.put('/api/drives/:id', quotas.compute);
  app.get('/api/drives/:id/capacity', quotas.compute);
  app.post('/api/schedule', async (req, res) => res.json(await schedule(req.body || {})));
  app.post('/api/lab', async (req, res) => res.json(await runLab(req.body)));
  app.post('/api/drives', async (req, res) => {
    const prepared = await prepareDrive(req.body);
    const drive = await db.$transaction((tx) => createDrive(tx, req.user.id, prepared), {
      timeout: 20000,
    });
    res.status(201).json(drive);
  });
  app.param('id', (_req, _res, next, id) => {
    check(/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id), 'Invalid drive.');
    next();
  });
  if (isolated)
    app.post('/api/campuses', () => {
      throw httpError(403, 'This database belongs to one college.');
    });
  installColleges(app, db, live);
  app.get('/api/drives/:id', async (req, res) =>
    res.json(await getDrive(db, req.params.id, req.user.id)),
  );
  app.get('/api/drives/:id/capacity', async (req, res) =>
    res.json(await getCapacity(db, req.params.id, req.user.id)),
  );
  app.get('/api/drives/:id/interviews', async (req, res) =>
    res.json(await liveInterviews(db, req.params.id, req.user.id)),
  );
  app.post('/api/drives/:id/preview', async (req, res) =>
    res.json(await previewDrive(db, req.params.id, req.user.id, req.body)),
  );
  app.put('/api/drives/:id', async (req, res) => {
    const { drive, students } = await updateDrive(db, req.params.id, req.user.id, req.body);
    live.publish({ driveId: drive.id, collegeId: drive.company?.collegeId, students });
    res.json(drive);
  });
  app.delete('/api/drives/:id', async (req, res) => {
    const targets = await deleteDrive(db, req.params.id, req.user.id, req.body?.version);
    live.publish(targets);
    res.json({ ok: true });
  });
  app.post('/api/drives/:id/student-login', async (req, res) => {
    res.json(await changeStudentLogin(db, req.params.id, req.user.id, req.body || {}));
    live.publish({ driveId: req.params.id, students: [req.body.studentId] });
  });
  app.put('/api/drives/:id/members', async (req, res) => {
    const username = handle(req.body?.username);
    res.json(await shareDrive(db, req.params.id, req.user.id, { ...req.body, username }));
    live.publish({ driveId: req.params.id, username, students: [] });
  });
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Unknown endpoint.' }));
  return app;
}
