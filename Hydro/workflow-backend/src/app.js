import path from 'node:path';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { swaggerSpec } from './config/swagger.js';
import { correlationIdMiddleware } from './middleware/correlationId.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createRateLimiter } from './middleware/rateLimiter.js';
import { createApiRouter } from './routes.js';
import { readLocalFile, writeLocalFile } from './utils/localStorage.js';

const LOCAL_MIME_BY_EXT = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.yaml': 'text/yaml; charset=utf-8',
  '.yml': 'text/yaml; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.py': 'text/plain; charset=utf-8',
  '.sql': 'text/plain; charset=utf-8',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

export function createApp(routeDeps = {}) {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(correlationIdMiddleware);
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );
  app.use(
    cors({
      origin: true,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Organization-Id', 'X-CSRF-Token', 'X-Request-Id'],
    })
  );

  if (!env.isTest) {
    app.use(
      pinoHttp({
        logger,
        genReqId: (req) => req.requestId,
      })
    );
  }

  // Raw file storage endpoints MUST be registered BEFORE express.json()/urlencoded()
  // so JSON, XML, text, and form payloads retain exact binary bytes and SHA-256 checksums.
  app.put('/api/v1/local-storage/upload', express.raw({ type: '*/*', limit: '60mb' }), async (req, res, next) => {
    try {
      const key = String(req.query.key || '');
      if (!key || !key.startsWith('orgs/')) {
        return res.status(400).json({ error: 'Invalid or missing storage key' });
      }
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || '');
      await writeLocalFile(key, buf);
      return res.status(200).json({ success: true });
    } catch (err) {
      return next(err);
    }
  });

  app.get('/api/v1/local-storage/download', async (req, res) => {
    try {
      const key = String(req.query.key || '');
      if (!key || !key.startsWith('orgs/')) {
        return res.status(400).json({ error: 'Invalid or missing storage key' });
      }
      const buf = await readLocalFile(key);
      const filename = String(req.query.filename || path.basename(key) || 'download').replace(/"/g, '');
      const ext = path.extname(filename).toLowerCase();
      const mimeType = LOCAL_MIME_BY_EXT[ext] || 'application/octet-stream';
      const disposition = req.query.inline === '1' ? 'inline' : 'attachment';
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Content-Disposition', `${disposition}; filename="${filename}"`);
      return res.send(buf);
    } catch {
      return res.status(404).json({ error: 'File not found' });
    }
  });

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));
  app.use(cookieParser(env.COOKIE_SECRET));

  app.use('/api', createRateLimiter({ max: 2500 }));
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
  app.get('/api/docs.json', (_req, res) => res.json(swaggerSpec));

  app.use('/api/v1', createApiRouter(routeDeps));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

export default createApp;
