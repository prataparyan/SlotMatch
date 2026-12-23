import type { CookieOptions, Request, RequestHandler, Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { randomBytes, createHash, scrypt, timingSafeEqual } from 'node:crypto';
import { requireInput as check } from '../runtime.ts';
import { httpError, createDrive, prepareDrive } from './drives.ts';
import { verifyEnrollment, studentAccount, claimed } from './enrollment.ts';
import { demo } from '../src/data.ts';

const lifetime = 7 * 24 * 60 * 60 * 1000;
const cookie = 'slotmatch_session';
export const digest = (token: string) => createHash('sha256').update(token).digest('hex');
let hashing = 0;
async function hash(password: string, salt: string) {
  if (hashing >= 2) throw httpError(429, 'Please try again shortly.');
  hashing++;
  try {
    return await new Promise<Buffer>((resolve, reject) =>
      scrypt(
        password,
        salt,
        64,
        { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 },
        (err, key) => (err ? reject(err) : resolve(key)),
      ),
    );
  } finally {
    hashing--;
  }
}
export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + (await hash(password, salt)).toString('hex');
}
function checkPasswordLength(password: unknown): asserts password is string {
  check(
    typeof password === 'string' && password.length >= 10 && password.length <= 128,
    'Use a password with 10–128 characters.',
  );
}
async function matchesPassword(password: string, encoded?: string) {
  const [salt, stored] = encoded?.split(':') || [randomBytes(16).toString('hex')];
  const key = await hash(password, salt);
  return !!stored && timingSafeEqual(key, Buffer.from(stored, 'hex'));
}
function newToken(req: Request) {
  return (req.campusCode ? req.campusCode + '.' : '') + randomBytes(32).toString('hex');
}
export function handle(value: unknown) {
  check(
    typeof value === 'string' && /^[a-zA-Z0-9_]{3,32}$/.test(value.trim()),
    'Use 3–32 letters, numbers or underscores for your username.',
  );
  return value.trim().toLowerCase();
}
function cookieOptions(req: Request): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'strict',
    secure: req.secure || process.env.COOKIE_SECURE === 'true',
    path: '/api',
  };
}
export function tokenFor(req: Pick<Request, 'headers'>) {
  return (req.headers.cookie || '').match(
    /(?:^|;\s*)slotmatch_session=((?:[A-Z-]+\.)?[0-9a-f]{64})(?:;|$)/,
  )?.[1];
}
export function installAuth(app: Router, db: PrismaClient) {
  const attempts = new Map<string | undefined, { count: number; until: number }>();
  function throttle(req: Request) {
    const now = Date.now();
    for (const [key, bucket] of attempts) if (bucket.until <= now) attempts.delete(key);
    const bucket = attempts.get(req.ip) || { count: 0, until: now + 60000 };
    if (bucket.count >= 20 || hashing >= 2)
      throw httpError(429, 'Too many sign-in attempts. Try again in a minute.');
    bucket.count++;
    attempts.set(req.ip, bucket);
  }
  function account(create: boolean, campus = false): RequestHandler {
    return async (req, res) => {
      throttle(req);
      const input = req.body || {};
      const password = input.password;
      checkPasswordLength(password);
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
      const passwordHash = create ? await hashPassword(password) : null;
      if (!create && !(await matchesPassword(password, existing?.passwordHash)))
        throw httpError(
          401,
          campus
            ? 'Incorrect college, student details or password.'
            : 'Incorrect username or password.',
        );
      const prepared = create && !campus ? await prepareDrive(demo) : null;
      const token = newToken(req);
      try {
        await db.$transaction(async (tx) => {
          // A concurrent password change must also revoke a login finishing its hash check.
          if (existing) {
            const [current] = await tx.$queryRaw<
              { passwordHash: string }[]
            >`SELECT "passwordHash" FROM "User" WHERE id = ${existing.id}::uuid FOR SHARE`;
            if (current?.passwordHash !== existing.passwordHash)
              throw httpError(401, 'Your login changed. Sign in again.');
          }
          const user =
            existing ||
            (await tx.user.create({
              data: {
                username,
                studentOnly: campus,
                passwordHash: passwordHash!,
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
        if (e instanceof Error && 'code' in e && e.code === 'P2002' && create)
          throw httpError(409, 'That username is taken. Choose another.');
        throw e;
      }
      res.cookie(cookie, token, { ...cookieOptions(req), maxAge: lifetime });
      res.status(create ? 201 : 200).json({ username: existing?.username || username });
    };
  }
  app.get('/api/colleges', async (_req, res) =>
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
        return res.json({ username: null, drives: [], ...(req.campusCode && { isolated: true }) });
      throw httpError(401, 'Sign in again to access your drives.');
    }
    req.user = session.user;
    next();
  });
  // All account types may change their own password. The authenticated session
  // selects both the campus database and the user, including for issued logins.
  app.post('/api/change-password', async (req, res) => {
    throttle(req);
    const { currentPassword, newPassword } = req.body || {};
    check(
      typeof currentPassword === 'string' &&
        currentPassword.length > 0 &&
        currentPassword.length <= 128,
      'Enter your current password.',
    );
    checkPasswordLength(newPassword);
    check(newPassword.trim().length > 0, 'Choose a password that contains more than spaces.');
    check(currentPassword !== newPassword, 'Choose a password different from your current one.');
    const userId = req.user.id;
    const user = await db.user.findUnique({
      where: { id: userId },
      select: { passwordHash: true },
    });
    check(
      user && (await matchesPassword(currentPassword, user.passwordHash)),
      'Your current password is incorrect.',
    );
    const passwordHash = await hashPassword(newPassword);
    const token = newToken(req);
    const expired = () => httpError(401, 'Your session changed. Sign in again.');
    await db.$transaction(async (tx) => {
      const changed = await tx.user.updateMany({
        where: { id: userId, passwordHash: user.passwordHash },
        data: { passwordHash },
      });
      if (!changed.count) throw expired();
      const rotated = await tx.session.updateMany({
        where: { userId, digest: digest(tokenFor(req)!), expiresAt: { gt: new Date() } },
        data: { digest: digest(token), expiresAt: new Date(Date.now() + lifetime) },
      });
      if (!rotated.count) throw expired();
      await tx.session.deleteMany({ where: { userId, digest: { not: digest(token) } } });
    });
    res.cookie(cookie, token, { ...cookieOptions(req), maxAge: lifetime });
    res.json({ ok: true });
  });
}
