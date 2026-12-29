import { createApp } from './app.js';

// Primary Vercel Express entrypoint (handles all routes natively on Vercel Functions)
const app = createApp();
export default app;
