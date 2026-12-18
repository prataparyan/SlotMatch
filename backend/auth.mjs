import { randomBytes, createHash, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { requireInput as check } from '../runtime.mjs';
import { httpError, createDrive, prepareDrive } from './drives.mjs';
import { verifyEnrollment, studentAccount, claimed } from './enrollment.mjs';
import { demo } from '../src/data.js';

const derive = promisify(scrypt);
const lifetime = 7 * 24 * 60 * 60 * 1000;
const cookie = 'slotmatch_session';
const digest = (token) => createHash('sha256').update(token).digest('hex');
let hashing = 0;
async function hash(password, salt) {
  if (hashing >= 2) throw httpError(429, 'Please try again shortly.');
  hashing++;
  try {
    return await derive(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 });
  } finally {
    hashing--;
  }
}
export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + (await hash(password, salt)).toString('hex');
}
export function handle(value) {
  check(
    typeof value === 'string' && /^[a-zA-Z0-9_]{3,32}$/.test(value.trim()),
    'Use 3–32 letters, numbers or underscores for your username.',
  );
  return value.trim().toLowerCase();
}
function cookieOptions(req) {
  return {
    httpOnly: true,
    sameSite: 'strict',
    secure: req.secure || process.env.COOKIE_SECURE === 'true',
    path: '/api',
  };
}
function tokenFor(req) {
  return (req.headers.cookie || '').match(/(?:^|;\s*)slotmatch_session=([0-9a-f]{64})(?:;|$)/)?.[1];
}
export function installAuth(app, db) {
  const attempts = new Map();
  function throttle(req) {
    const now = Date.now();
    for (const [key, bucket] of attempts) if (bucket.until <= now) attempts.delete(key);
    const bucket = attempts.get(req.ip) || { count: 0, until: now + 60000 };
    if (bucket.count >= 20 || hashing >= 2)
      throw httpError(429, 'Too many sign-in attempts. Try again in a minute.');
    bucket.count++;
    attempts.set(req.ip, bucket);
  }
  function account(create, campus = false) {
    return async (req, res) => {
      throttle(req);
      const input = req.body || {};
      const password = input.password;
      check(
        typeof password === 'string' && password.length >= 10 && password.length <= 128,
        'Use a password with 10–128 characters.',
      );
      // Verify again on submission. Browser state is never proof of a successful check.
      const enrollment = campus && create ? await verifyEnrollment(db, input) : null;
      const username = campus
        ? 'campus_' + randomBytes(12).toString('hex')
        : handle(input.username);
      const existing = create
        ? null
        : campus
          ? await studentAccount(db, input)
          : await db.user.findUnique({ where: { username } });
      const [salt, stored] = existing?.passwordHash.split(':') || [randomBytes(16).toString('hex')];
      const key = await hash(password, salt);
      if (!create && (!existing || !timingSafeEqual(key, Buffer.from(stored, 'hex'))))
        throw httpError(
          401,
          campus
            ? 'Incorrect college, student details or password.'
            : 'Incorrect username or password.',
        );
      const prepared = create && !campus ? await prepareDrive(demo) : null;
      const token = randomBytes(32).toString('hex');
      try {
        await db.$transaction(async (tx) => {
          const user =
            existing ||
            (await tx.user.create({
              data: {
                username,
                studentOnly: campus,
                passwordHash: salt + ':' + key.toString('hex'),
              },
            }));
          if (enrollment) {
            const { collegeId, id, nameKey } = enrollment;
            const claim = await tx.enrollment.updateMany({
              where: { collegeId, id, nameKey, loginId: null },
              data: { loginId: user.id },
            });
            if (!claim.count) throw claimed();
          }
          if (prepared) await createDrive(tx, user.id, prepared);
          await tx.session.deleteMany({
            where: {
              OR: [{ expiresAt: { lt: new Date() } }, { digest: digest(tokenFor(req) || '') }],
            },
          });
          await tx.session.create({
            data: {
              userId: user.id,
              digest: digest(token),
              expiresAt: new Date(Date.now() + lifetime),
            },
          });
        });
      } catch (e) {
        if (e.code === 'P2002' && create)
          throw httpError(409, 'That username is taken. Choose another.');
        throw e;
      }
      res.cookie(cookie, token, { ...cookieOptions(req), maxAge: lifetime });
      res.status(create ? 201 : 200).json({ username: existing?.username || username });
    };
  }
  app.get('/api/colleges', async (req, res) =>
    res.json(
      await db.college.findMany({
        select: { code: true, name: true },
        orderBy: [{ name: 'asc' }, { code: 'asc' }],
      }),
    ),
  );
  app.post('/api/students/verify', async (req, res) => {
    throttle(req);
    await verifyEnrollment(db, req.body || {});
    res.json({ verified: true });
  });
  app.post('/api/students/register', account(true, true));
  app.post('/api/students/login', account(false, true));
  app.post('/api/register', account(true));
  app.post('/api/login', account(false));
  app.post('/api/logout', async (req, res) => {
    const token = tokenFor(req);
    if (token) await db.session.deleteMany({ where: { digest: digest(token) } });
    res.clearCookie(cookie, cookieOptions(req));
    res.json({ ok: true });
  });
  app.use('/api', async (req, res, next) => {
    const token = tokenFor(req);
    const session =
      token &&
      (await db.session.findFirst({
        where: { digest: digest(token), expiresAt: { gt: new Date() } },
        select: { user: { select: { id: true, username: true, studentOnly: true } } },
      }));
    if (!session) {
      if (req.method === 'GET' && req.path === '/session')
        return res.json({ username: null, drives: [] });
      throw httpError(401, 'Sign in again to access your drives.');
    }
    req.user = session.user;
    next();
  });
}
