import http from 'node:http';
import { createApp } from './app.js';
import { sequelize } from './config/database.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { closeRedisClient } from './config/redis.js';
import './database/models/index.js';
import { closeAllQueues } from './queues/index.js';
import { initializeSocketServer } from './sockets/index.js';
import { closeComparisonResultWorker, startComparisonResultWorker } from './workers/comparisonResultWorker.js';
import { closeEmailWorker, startEmailWorker } from './workers/emailWorker.js';
import { closeMalwareScanWorker, startMalwareScanWorker } from './workers/malwareScanWorker.js';

const app = createApp();
const server = http.createServer(app);
initializeSocketServer(server);
if (env.REDIS_ENABLED) {
  startEmailWorker();
  startMalwareScanWorker();
  startComparisonResultWorker();
}

server.listen(env.BACKEND_PORT, () => {
  logger.info({ port: env.BACKEND_PORT, env: env.NODE_ENV, redisEnabled: env.REDIS_ENABLED }, 'Backend server listening');
});

async function shutdown(signal) {
  logger.info({ signal }, 'Shutting down backend server gracefully');
  server.close(async () => {
    try {
      if (env.REDIS_ENABLED) {
        await closeComparisonResultWorker();
        await closeMalwareScanWorker();
        await closeEmailWorker();
        await closeAllQueues();
        await closeRedisClient();
      }
      await sequelize.close();
      logger.info('Clean shutdown completed');
      process.exit(0);
    } catch (err) {
      logger.error({ err }, 'Error during shutdown');
      process.exit(1);
    }
  });

  setTimeout(() => {
    logger.error('Forced shutdown after timeout');
    process.exit(1);
  }, 10000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
