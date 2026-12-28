import http from 'node:http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { prisma } from './config/prisma.js';
import { initSocketServer } from './realtime/socket.js';
import { startOutboxWorker, stopOutboxWorker } from './modules/notifications/outbox.service.js';

const app = createApp();
const server = http.createServer(app);

initSocketServer(server);
startOutboxWorker();

server.listen(env.PORT, () => {
  console.log(`CarePulse API listening on http://localhost:${env.PORT}`);
  console.log(`Swagger API Docs available at http://localhost:${env.PORT}/api/docs`);
});

async function shutdown(signal: string) {
  console.log(`\nReceived ${signal}. Shutting down gracefully...`);
  stopOutboxWorker();
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
