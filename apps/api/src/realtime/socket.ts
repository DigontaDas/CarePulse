import type { Server as HttpServer } from 'node:http';
import { Server as SocketServer } from 'socket.io';
import { env } from '../config/env.js';
import { verifyAccessToken, type AuthUser } from '../middleware/auth.js';

let ioInstance: SocketServer | null = null;

export function initSocketServer(httpServer: HttpServer): SocketServer {
  const allowedOrigins = env.CORS_ORIGIN.split(',')
    .map((s) => s.trim())
    .filter((o) => o.length > 0 && o !== '*');

  ioInstance = new SocketServer(httpServer, {
    cors: {
      origin: allowedOrigins,
      credentials: true,
    },
  });

  ioInstance.use((socket, next) => {
    const token =
      (socket.handshake.auth?.token as string | undefined) ??
      (typeof socket.handshake.headers.authorization === 'string' &&
      socket.handshake.headers.authorization.startsWith('Bearer ')
        ? socket.handshake.headers.authorization.slice(7)
        : undefined);

    if (token) {
      try {
        const user = verifyAccessToken(token);
        socket.data.user = user;
      } catch {
        // Allow unauthenticated public display boards to connect without user rooms
      }
    }
    next();
  });

  ioInstance.on('connection', (socket) => {
    const user = socket.data.user as AuthUser | undefined;

    if (user) {
      socket.join(`user:${user.id}`);
      if (user.patientProfileId) {
        socket.join(`patient:${user.patientProfileId}`);
      }
      if (user.doctorProfileId) {
        socket.join(`doctor:${user.doctorProfileId}`);
      }
      if (user.branchId) {
        socket.join(`branch:${user.branchId}:staff`);
      }
      if (user.role === 'SUPER_ADMIN') {
        socket.join('admins:global');
      }
    }

    const isSafeRoomId = (val: unknown): val is string =>
      typeof val === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(val);

    // Public waiting-room board subscriptions (masked non-PHI queue tokens)
    socket.on('join:queue-board', (payload: { branchId?: string; doctorId?: string }) => {
      if (isSafeRoomId(payload?.branchId)) {
        socket.join(`queue:branch:${payload.branchId}`);
      }
      if (isSafeRoomId(payload?.doctorId)) {
        socket.join(`queue:doctor:${payload.doctorId}`);
      }
    });

    socket.on('leave:queue-board', (payload: { branchId?: string; doctorId?: string }) => {
      if (isSafeRoomId(payload?.branchId)) {
        socket.leave(`queue:branch:${payload.branchId}`);
      }
      if (isSafeRoomId(payload?.doctorId)) {
        socket.leave(`queue:doctor:${payload.doctorId}`);
      }
    });
  });

  return ioInstance;
}

export function getIO(): SocketServer | null {
  return ioInstance;
}

export function emitQueueUpdated(branchId: string, doctorId: string, payload: unknown): void {
  if (!ioInstance) return;
  ioInstance.to(`queue:branch:${branchId}`).to(`queue:doctor:${doctorId}`).to(`branch:${branchId}:staff`).emit('queue:updated', payload);
}

export function emitQueueCalled(patientId: string, payload: unknown): void {
  if (!ioInstance) return;
  ioInstance.to(`patient:${patientId}`).emit('queue:called', payload);
}

export function emitScheduleOverride(branchId: string | null, affectedPatientIds: string[], payload: unknown): void {
  if (!ioInstance) return;
  if (branchId) {
    ioInstance.to(`branch:${branchId}:staff`).emit('schedule:override', payload);
  }
  ioInstance.to('admins:global').emit('schedule:override', payload);
  for (const pid of affectedPatientIds) {
    ioInstance.to(`patient:${pid}`).emit('schedule:override', payload);
  }
}

export function emitLabUpdated(branchId: string, patientId: string | null, eventName: 'lab:status-changed' | 'lab:report-ready', payload: unknown): void {
  if (!ioInstance) return;
  ioInstance.to(`branch:${branchId}:staff`).to('admins:global').emit(eventName, payload);
  if (patientId && eventName === 'lab:report-ready') {
    ioInstance.to(`patient:${patientId}`).emit(eventName, payload);
  }
}

export function emitNotificationToUser(userId: string, payload: unknown): void {
  if (!ioInstance) return;
  ioInstance.to(`user:${userId}`).emit('notification:new', payload);
}
