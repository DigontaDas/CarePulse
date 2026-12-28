# CarePulse — Cloud Deployment Guide

CarePulse ships with ready-to-use deployment configurations for a **zero-cost cloud stack**:
- **PostgreSQL Database:** Neon (`neon.tech`) or Render PostgreSQL (via `render.yaml`)
- **Backend API + Socket.IO:** Render (`render.yaml` + `apps/api/Dockerfile`) or Railway
- **Frontend Web App:** Vercel (`apps/web/vercel.json`)

---

## Option A: Deploy Backend + PostgreSQL on Render (Blueprint)

1. Push this repository to GitHub (`https://github.com/DigontaDas/A-Growing-Healthcare-Diagnostic-Center-Business.git`).
2. In **Render Dashboard**, click **New + → Blueprint** and connect the GitHub repository.
3. Render automatically reads `render.yaml`, creating:
   - `carepulse-db` (PostgreSQL database)
   - `carepulse-api` (Dockerized Express + Prisma + Socket.IO server; auto-runs `prisma migrate deploy` on boot)
4. Set `CORS_ORIGIN` on `carepulse-api` to your Vercel URL (e.g., `https://carepulse-web.vercel.app`).
5. After the first deploy succeeds, run the seed once from Render's Shell tab (or locally pointing `DATABASE_URL` to the external Render/Neon URL):
   ```bash
   npx tsx prisma/seed.ts
   ```

---

## Option B: Deploy Frontend on Vercel

1. In **Vercel Dashboard**, click **Add New → Project** and import the same GitHub repository.
2. Set **Root Directory** to `apps/web`.
3. Add Environment Variables:
   - `NEXT_PUBLIC_API_URL` = `https://<your-render-api>.onrender.com/api/v1`
   - `NEXT_PUBLIC_SOCKET_URL` = `https://<your-render-api>.onrender.com`
4. Click **Deploy**.
5. Copy the resulting `https://<your-app>.vercel.app` domain back into `CORS_ORIGIN` on Render (`carepulse-api`) and ensure `COOKIE_SECURE=true` is set so cross-site `httpOnly` refresh cookies work seamlessly over HTTPS.

---

## Smoke-Test Checklist After Deployment

1. Visit `https://<api>/api/health` → verify `{"status":"ok","database":"connected"}`.
2. Visit `https://<api>/api/docs` → verify interactive Swagger UI renders all endpoints.
3. Visit `https://<web>/queue-board` → verify live Socket.IO indicator turns green (`REAL-TIME SOCKET.IO CONNECTED`).
4. Sign in via `/login` using any of the 7 seeded demo roles (`CarePulse@2026`).
