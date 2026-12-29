import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import morgan from 'morgan';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env.js';
import { prisma } from './config/prisma.js';
import { swaggerSpec } from './config/swagger.js';
import { requestIdMiddleware } from './middleware/requestId.js';
import { apiRateLimiter } from './middleware/rateLimiter.js';
import { csrfOriginGuard } from './middleware/csrfGuard.js';
import { sanitizeInputMiddleware } from './middleware/sanitize.js';
import { errorHandler } from './middleware/errorHandler.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { branchesRouter } from './modules/branches/branches.routes.js';
import { patientsRouter } from './modules/patients/patients.routes.js';
import { doctorsRouter } from './modules/doctors/doctors.routes.js';
import { appointmentsRouter } from './modules/appointments/appointments.routes.js';
import { queuesRouter } from './modules/queues/queues.routes.js';
import { labRouter } from './modules/lab/lab.routes.js';
import { billingRouter } from './modules/billing/billing.routes.js';
import { notificationsRouter } from './modules/notifications/notifications.routes.js';
import { auditRouter } from './modules/audit/audit.routes.js';
import { analyticsRouter } from './modules/analytics/analytics.routes.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Never permit wildcard '*' with credentials: true (prevents CORS credential reflection)
  const allowedOrigins = env.CORS_ORIGIN.split(',')
    .map((s) => s.trim())
    .filter((o) => o.length > 0 && o !== '*');

  app.use(requestIdMiddleware);
  app.use((req, res, next) => {
    // Keep strict CSP across API routes; relax only on interactive Swagger UI docs
    if (req.path.startsWith('/api/docs')) {
      helmet({ contentSecurityPolicy: false })(req, res, next);
      return;
    }
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      hsts: env.NODE_ENV === 'production' ? { maxAge: 31536000, includeSubDomains: true } : false,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    })(req, res, next);
  });
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
        } else {
          callback(null, false);
        }
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '256kb' }));
  app.use(cookieParser());
  app.use(csrfOriginGuard);
  app.use(sanitizeInputMiddleware);

  // Prevent browser/proxy disk caching of PHI and financial responses
  app.use('/api/v1', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    next();
  });

  if (env.NODE_ENV !== 'test') {
    app.use(morgan('dev'));
  }

  app.use('/api', apiRateLimiter);

  // Health probe verifying DB connectivity
  app.get('/api/health', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({
        status: 'ok',
        service: 'carepulse-api',
        timestamp: new Date().toISOString(),
        database: 'connected',
      });
    } catch {
      res.status(503).json({
        status: 'degraded',
        service: 'carepulse-api',
        timestamp: new Date().toISOString(),
        database: 'disconnected',
      });
    }
  });

  // Swagger / OpenAPI Docs
  app.get('/api/docs.json', (_req, res) => {
    res.json(swaggerSpec);
  });
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, { customSiteTitle: 'CarePulse API Docs' }));

  // Domain API v1 routers
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/branches', branchesRouter);
  app.use('/api/v1/patients', patientsRouter);
  app.use('/api/v1/doctors', doctorsRouter);
  app.use('/api/v1/appointments', appointmentsRouter);
  app.use('/api/v1/queues', queuesRouter);
  app.use('/api/v1/lab', labRouter);
  app.use('/api/v1/billing', billingRouter);
  app.use('/api/v1/notifications', notificationsRouter);
  app.use('/api/v1/audit-logs', auditRouter);
  app.use('/api/v1/analytics', analyticsRouter);

  app.use((req, res) => {
    res.status(404).json({
      error: {
        code: 'ROUTE_NOT_FOUND',
        message: `No route matches ${req.method} ${req.originalUrl}`,
        requestId: req.requestId,
      },
    });
  });

  app.use(errorHandler);

  return app;
}
