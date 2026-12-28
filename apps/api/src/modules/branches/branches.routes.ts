import { Router } from 'express';
import { prisma } from '../../config/prisma.js';
import { asyncHandler } from '../../middleware/errorHandler.js';

export const branchesRouter = Router();

// Publicly readable so patients can pick a branch during registration, booking, and live queue viewing
branchesRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const branches = await prisma.branch.findMany({
      where: { isActive: true },
      orderBy: { code: 'asc' },
    });
    res.json({ data: branches });
  })
);
