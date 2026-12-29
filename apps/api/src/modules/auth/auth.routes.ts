import { Router, type Response } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { authRateLimiter } from '../../middleware/rateLimiter.js';
import { requireAuth } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/errorHandler.js';
import { validate } from '../../middleware/validate.js';
import { UnauthorizedError } from '../../utils/errors.js';
import {
  deleteMyAccount,
  getFullUserProfile,
  loginWithEmailPassword,
  registerPatientSelfService,
  revokeRefreshToken,
  rotateRefreshToken,
  updateMyProfile,
} from './auth.service.js';

export const authRouter = Router();

const REFRESH_COOKIE = 'carepulse_refresh';

function clearRefreshCookie(res: Response) {
  res.clearCookie(REFRESH_COOKIE, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SECURE ? 'none' : 'lax',
    path: '/api/v1/auth',
  });
}

function setRefreshCookie(res: Response, token: string, expiresAt: Date) {
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SECURE ? 'none' : 'lax',
    expires: expiresAt,
    path: '/api/v1/auth',
  });
}

const loginSchema = z.object({
  email: z.string().email().max(180),
  password: z.string().min(6).max(128),
});

const strongPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must not exceed 128 characters')
  .refine(
    (pw) => /[A-Z]/.test(pw) && /[a-z]/.test(pw) && /\d/.test(pw) && /[^A-Za-z0-9]/.test(pw),
    'Password must include uppercase, lowercase, a number, and a special character'
  );

const registerSchema = z.object({
  email: z.string().email().max(180),
  password: strongPasswordSchema,
  fullName: z.string().min(2).max(120),
  phone: z.string().min(7).max(24),
  dateOfBirth: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid date of birth'),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']),
  bloodGroup: z.string().max(10).optional(),
  nationalId: z.string().max(40).optional(),
  address: z.string().max(250).optional(),
  branchId: z.string().min(1),
});

authRouter.post(
  '/login',
  authRateLimiter,
  validate({ body: loginSchema }),
  asyncHandler(async (req, res) => {
    const { email, password } = req.body as z.infer<typeof loginSchema>;
    const result = await loginWithEmailPassword(email, password, {
      requestId: req.requestId,
      ipAddress: req.ip,
    });
    setRefreshCookie(res, result.rawRefreshToken, result.expiresAt);
    res.json({
      data: {
        accessToken: result.accessToken,
        user: result.authUser,
      },
    });
  })
);

authRouter.post(
  '/register',
  authRateLimiter,
  validate({ body: registerSchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof registerSchema>;
    const result = await registerPatientSelfService({
      ...body,
      requestId: req.requestId,
      ipAddress: req.ip,
    });
    setRefreshCookie(res, result.rawRefreshToken, result.expiresAt);
    res.status(201).json({
      data: {
        accessToken: result.accessToken,
        user: result.authUser,
      },
    });
  })
);

// Quiet boot session check so public pages never produce 401 console errors when logged out
authRouter.post(
  '/session',
  asyncHandler(async (req, res) => {
    const rawToken = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    if (!rawToken) {
      res.json({ data: { authenticated: false, accessToken: null, user: null } });
      return;
    }
    try {
      const result = await rotateRefreshToken(rawToken);
      setRefreshCookie(res, result.rawRefreshToken, result.expiresAt);
      res.json({
        data: {
          authenticated: true,
          accessToken: result.accessToken,
          user: result.authUser,
        },
      });
    } catch {
      clearRefreshCookie(res);
      res.json({ data: { authenticated: false, accessToken: null, user: null } });
    }
  })
);

authRouter.post(
  '/refresh',
  authRateLimiter,
  asyncHandler(async (req, res) => {
    const rawToken = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    if (!rawToken) {
      throw new UnauthorizedError('Missing refresh token cookie', 'MISSING_REFRESH_TOKEN');
    }
    const result = await rotateRefreshToken(rawToken);
    setRefreshCookie(res, result.rawRefreshToken, result.expiresAt);
    res.json({
      data: {
        accessToken: result.accessToken,
        user: result.authUser,
      },
    });
  })
);

authRouter.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const rawToken = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    await revokeRefreshToken(rawToken);
    clearRefreshCookie(res);
    res.json({ data: { loggedOut: true } });
  })
);

const updateProfileSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  phone: z.string().min(7).max(24).optional(),
});

const deleteAccountSchema = z.object({
  password: z.string().min(1, 'Current password is required'),
  confirmationPhrase: z.string().min(1, 'Confirmation phrase is required'),
  reason: z.string().max(300).optional(),
});

authRouter.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const profile = await getFullUserProfile(req.user!.id);
    res.json({ data: profile });
  })
);

authRouter.patch(
  '/me',
  requireAuth,
  validate({ body: updateProfileSchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof updateProfileSchema>;
    const updated = await updateMyProfile(req.user!.id, body, {
      requestId: req.requestId,
      ipAddress: req.ip,
    });
    res.json({ data: updated });
  })
);

// Two-step verified self-service profile deletion (password + "DELETE MY ACCOUNT" phrase)
authRouter.delete(
  '/me',
  requireAuth,
  authRateLimiter,
  validate({ body: deleteAccountSchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof deleteAccountSchema>;
    const result = await deleteMyAccount(req.user!.id, body, {
      requestId: req.requestId,
      ipAddress: req.ip,
    });
    clearRefreshCookie(res);
    res.json({ data: result });
  })
);
