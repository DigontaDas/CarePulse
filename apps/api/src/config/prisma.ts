import { PrismaClient, Prisma } from '@prisma/client';
import { env } from './env.js';

/**
 * Supabase Session Pooler (:5432) enforces a strict ~15-client ceiling that
 * serverless containers can quickly exhaust under concurrent traffic.
 * Automatically route runtime queries through Supabase's Transaction Pooler
 * (:6543 with pgbouncer=true, supporting 200+ serverless clients) while leaving
 * Prisma CLI migrations free to use the direct/session port (:5432).
 */
function resolveRuntimeDatabaseUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const isSupabasePooler = parsed.hostname.endsWith('.pooler.supabase.com');

    if (isSupabasePooler) {
      if (parsed.port === '5432' || parsed.port === '') {
        parsed.port = '6543';
      }
      if (!parsed.searchParams.has('pgbouncer')) {
        parsed.searchParams.set('pgbouncer', 'true');
      }
      if (!parsed.searchParams.has('connection_limit')) {
        // 5 per warm Vercel serverless isolate (fits 40+ isolates in Supavisor's 200-client pool), 10 locally
        parsed.searchParams.set('connection_limit', process.env.VERCEL ? '5' : '10');
      }
      if (!parsed.searchParams.has('pool_timeout')) {
        parsed.searchParams.set('pool_timeout', '20');
      }
      return parsed.toString();
    }

    return rawUrl;
  } catch {
    return rawUrl;
  }
}

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    datasources: {
      db: {
        url: resolveRuntimeDatabaseUrl(env.DATABASE_URL),
      },
    },
    transactionOptions: {
      maxWait: 10000,
      timeout: 15000,
    },
    log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

// Always reuse a single PrismaClient per warm Node / Vercel serverless isolate
globalForPrisma.prisma = prisma;

export type TxClient = Prisma.TransactionClient;
