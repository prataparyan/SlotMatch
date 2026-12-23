import type { PrismaClient } from '@prisma/client';
import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { digest, tokenFor } from './auth.ts';

type Change = {
  driveId?: string;
  collegeId?: string;
  students?: string[];
  staff?: string[];
  username?: string;
  statusOnly?: boolean;
};
type Identity = {
  digest: string;
  userId: string;
  username: string;
  studentOnly: boolean;
  studentId?: string;
  collegeId?: string;
  driveId?: string;
  expires: number;
};

// Each database has its own registry, even when two campuses share enrollment IDs.
// Sockets can only receive invalidations. Reads and writes use authenticated HTTP.
export class LiveChannel {
  private clients = new Map<Socket, Identity>();
  private db: PrismaClient;
  constructor(db: PrismaClient) {
    this.db = db;
  }

  async identify(token: string): Promise<Identity | null> {
    const session = await this.db.session.findFirst({
      where: { digest: digest(token), expiresAt: { gt: new Date() } },
      select: {
        digest: true,
        expiresAt: true,
        user: {
          select: {
            id: true,
            username: true,
            studentOnly: true,
            enrollment: { select: { id: true, collegeId: true } },
            studentRecord: { select: { id: true, driveId: true } },
          },
        },
      },
    });
    if (!session) return null;
    const user = session.user;
    return {
      digest: session.digest,
      userId: user.id,
      username: user.username,
      studentOnly: user.studentOnly,
      studentId: user.enrollment?.id ?? user.studentRecord?.id,
      collegeId: user.enrollment?.collegeId,
      driveId: user.studentRecord?.driveId,
      expires: session.expiresAt.getTime(),
    };
  }

  register(socket: Socket, account: Identity) {
    this.clients.set(socket, account);
    const timer = setTimeout(
      () => socket.disconnect(true),
      Math.max(0, account.expires - Date.now()),
    );
    timer.unref();
    socket.once('disconnect', () => {
      clearTimeout(timer);
      this.clients.delete(socket);
    });
  }

  // Call only after a successful commit. A transport failure must never turn
  // a successful database write into a failed API response.
  publish(change: Change = {}) {
    if (!this.clients.size) return;
    void this.dispatch(change).catch(() => {
      // Force reconnect and a fresh session read after a transient DB error.
      for (const socket of this.clients.keys()) socket.conn.close();
    });
  }

  private async dispatch(change: Change) {
    const clients = [...this.clients];
    const drive =
      change.driveId &&
      (await this.db.drive.findUnique({
        where: { id: change.driveId },
        select: { ownerId: true, members: { select: { userId: true } } },
      }));
    const staff = new Set(change.staff);
    if (drive) {
      staff.add(drive.ownerId);
      for (const member of drive.members) staff.add(member.userId);
    }
    const affected = change.students && new Set(change.students);
    const candidates = clients.filter(([, who]) => {
      if (!change.driveId && !change.collegeId && !change.staff) return true; // auth rotation
      if (!who.studentOnly) return staff.has(who.userId) || change.username === who.username;
      const belongs = who.collegeId
        ? who.collegeId === change.collegeId
        : !!who.driveId && who.driveId === change.driveId;
      return belongs && (!affected || affected.has(who.studentId!));
    });
    if (!candidates.length) return;
    const sessions = await this.db.session.findMany({
      where: {
        digest: { in: [...new Set(candidates.map(([, who]) => who.digest))] },
        expiresAt: { gt: new Date() },
      },
      select: { digest: true },
    });
    const valid = new Set(sessions.map((row) => row.digest));
    for (const [socket, who] of candidates) {
      if (!valid.has(who.digest)) socket.disconnect(true);
      else if (change.driveId || change.collegeId || change.staff)
        socket.emit(change.statusOnly ? 'interview:changed' : 'schedule:changed');
    }
  }
}

export function attachRealtime(server: HttpServer, channels: Map<string, LiveChannel>) {
  const io = new Server(server, {
    path: '/api/live',
    serveClient: false,
    transports: ['websocket'],
    maxHttpBufferSize: 4096,
    allowRequest(req, done) {
      const origin =
        process.env.APP_ORIGIN ||
        ('encrypted' in req.socket ? 'https://' : 'http://') + req.headers.host;
      done(null, req.headers.origin === origin && req.headers['sec-fetch-site'] !== 'cross-site');
    },
  });
  io.use(async (socket, next) => {
    try {
      const token = tokenFor(socket.request);
      const code = token?.includes('.') ? token.split('.')[0] : '';
      const channel = channels.get(code);
      const account = token && channel && (await channel.identify(token));
      if (!account || !channel) return next(new Error('Sign in again.'));
      socket.data = { channel, account };
      next();
    } catch {
      next(new Error('Live updates unavailable.'));
    }
  });
  io.on('connection', (socket) => {
    const { channel, account } = socket.data;
    channel.register(socket, account);
  });
  return io;
}
