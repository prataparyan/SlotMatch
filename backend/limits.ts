import { rateLimit } from 'express-rate-limit';
import type { Request, RequestHandler } from 'express';

const defaults = { ip: 3600, auth: 20, read: 600, write: 120, compute: 60 };
export type Budgets = Partial<typeof defaults>;

// One set per API process. Login attempts share an IP budget across campuses.
// After authentication, independent campus/account keys protect shared networks.
export function limits(custom: Budgets = {}) {
  const budgets = { ...defaults, ...custom };
  function budget(name: keyof typeof defaults, byUser = false) {
    return rateLimit({
      identifier: name,
      windowMs: 60000,
      limit: budgets[name],
      legacyHeaders: false,
      standardHeaders: 'draft-8',
      ...(byUser && {
        keyGenerator: (req: Request) => (req.campusCode || 'local') + '/' + req.user.id,
      }),
      handler: (_req, res) => {
        const retry = Number(res.getHeader('Retry-After')) || 60;
        res.status(429).json({
          error: 'Too many requests. Try again in ' + retry + ' seconds.',
          retryAfter: retry,
        });
      },
    });
  }
  const read = budget('read', true),
    write = budget('write', true);
  const account: RequestHandler = (req, res, next) =>
    (req.method === 'GET' || req.method === 'HEAD' ? read : write)(req, res, next);
  return { ip: budget('ip'), auth: budget('auth'), account, compute: budget('compute', true) };
}
