import type { User } from '@prisma/client';

declare global {
  namespace Express {
    interface Request {
      campusCode?: string;
      // Installed by the session middleware before protected routes run.
      user: Pick<User, 'id' | 'username' | 'studentOnly'>;
    }
  }
}
