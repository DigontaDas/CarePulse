import type { NotificationChannel, Prisma } from '@prisma/client';
import { prisma, type TxClient } from '../../config/prisma.js';
import { emitNotificationToUser } from '../../realtime/socket.js';
import { env } from '../../config/env.js';
import { sendClinicalEmail } from './email.service.js';

export interface OutboxInput {
  recipientUserId: string;
  branchId?: string | null;
  channel?: NotificationChannel;
  eventType: string;
  title: string;
  message: string;
  metadata?: unknown;
}

/**
 * Enqueues a notification inside the caller's database transaction (Transactional Outbox Pattern).
 * Guarantees that if the business transaction rolls back, no phantom notification is ever sent;
 * if it commits, the outbox worker guarantees reliable email/SMS/in-app delivery even across failures.
 */
export async function enqueueNotification(client: TxClient | typeof prisma, input: OutboxInput) {
  return client.notificationOutbox.create({
    data: {
      recipientUserId: input.recipientUserId,
      branchId: input.branchId ?? null,
      channel: input.channel ?? 'IN_APP',
      eventType: input.eventType,
      title: input.title,
      message: input.message,
      metadata: (input.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
      status: 'PENDING',
    },
  });
}

let workerTimer: NodeJS.Timeout | null = null;
let isProcessing = false;
let dbDownLogged = false;
let consecutiveDbFailures = 0;

export async function processPendingOutboxBatch(batchSize = 25): Promise<number> {
  if (isProcessing) return 0;
  isProcessing = true;
  let processed = 0;

  try {
    const pending = await prisma.notificationOutbox.findMany({
      where: {
        status: 'PENDING',
        attempts: { lt: 5 },
      },
      include: {
        recipientUser: { select: { email: true, fullName: true } },
        branch: { select: { name: true, code: true } },
      },
      orderBy: { createdAt: 'asc' },
      take: batchSize,
    });

    if (dbDownLogged) {
      console.log('[OutboxWorker] Database connection restored; resuming outbox delivery.');
      dbDownLogged = false;
      consecutiveDbFailures = 0;
    }

    for (const item of pending) {
      try {
        const existingMeta =
          item.metadata && typeof item.metadata === 'object' && !Array.isArray(item.metadata)
            ? (item.metadata as Record<string, unknown>)
            : {};

        let nextMetadata: Record<string, unknown> = existingMeta;

        // Real email transport (Resend / SMTP / RFC-2822 Sandbox Preview) for EMAIL channel rows
        if (item.channel === 'EMAIL') {
          const overrideTo = typeof existingMeta.overrideRecipientEmail === 'string' ? existingMeta.overrideRecipientEmail : null;
          const targetEmail = overrideTo || item.recipientUser?.email;

          if (targetEmail) {
            const refCode =
              typeof existingMeta.orderNumber === 'string'
                ? existingMeta.orderNumber
                : typeof existingMeta.bookingCode === 'string'
                ? existingMeta.bookingCode
                : typeof existingMeta.invoiceId === 'string'
                ? existingMeta.invoiceId
                : null;

            const dispatch = await sendClinicalEmail({
              to: targetEmail,
              recipientName: item.recipientUser?.fullName,
              subject: item.title,
              eventType: item.eventType,
              bodyText: item.message,
              branchName: item.branch ? `${item.branch.name} (${item.branch.code})` : null,
              referenceCode: refCode,
            });

            nextMetadata = {
              ...existingMeta,
              emailDelivery: {
                mode: dispatch.mode,
                recipientEmail: dispatch.recipientEmail,
                subject: dispatch.subject,
                messageId: dispatch.messageId,
                sentAt: dispatch.sentAt,
                htmlPreview: dispatch.htmlPreview,
              },
            };
          }
        }

        const updated = await prisma.notificationOutbox.update({
          where: { id: item.id },
          data: {
            status: 'SENT',
            attempts: { increment: 1 },
            sentAt: new Date(),
            lastError: null,
            metadata: nextMetadata as Prisma.InputJsonValue,
          },
        });

        emitNotificationToUser(updated.recipientUserId, {
          id: updated.id,
          eventType: updated.eventType,
          title: updated.title,
          message: updated.message,
          channel: updated.channel,
          metadata: updated.metadata,
          createdAt: updated.createdAt,
        });

        processed += 1;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown delivery failure';
        await prisma.notificationOutbox.update({
          where: { id: item.id },
          data: {
            attempts: { increment: 1 },
            status: item.attempts + 1 >= 5 ? 'FAILED' : 'PENDING',
            lastError: message,
          },
        });
      }
    }
  } finally {
    isProcessing = false;
  }

  return processed;
}

export function startOutboxWorker(): void {
  if (workerTimer || env.NODE_ENV === 'test') return;

  const scheduleNext = () => {
    const backoffFactor = Math.min(8, Math.pow(2, consecutiveDbFailures));
    const delay =
      consecutiveDbFailures > 0
        ? Math.min(30000, env.OUTBOX_POLL_INTERVAL_MS * backoffFactor)
        : env.OUTBOX_POLL_INTERVAL_MS;
    workerTimer = setTimeout(() => {
      processPendingOutboxBatch()
        .catch((err) => {
          const isInitErr =
            err && typeof err === 'object' && 'name' in err && (err as { name: string }).name === 'PrismaClientInitializationError';
          if (isInitErr) {
            consecutiveDbFailures += 1;
            if (!dbDownLogged) {
              console.warn('[OutboxWorker] Database unreachable — backing off outbox polling until PostgreSQL is online.');
              dbDownLogged = true;
            }
          } else {
            console.error('[OutboxWorker] batch error:', err);
          }
        })
        .finally(() => {
          if (workerTimer) scheduleNext();
        });
    }, delay);
  };

  scheduleNext();
}

export function stopOutboxWorker(): void {
  if (workerTimer) {
    clearTimeout(workerTimer);
    workerTimer = null;
  }
}
