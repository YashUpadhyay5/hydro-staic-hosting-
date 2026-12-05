import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';

describe('System Health & Core Middleware', () => {
  it('returns 200 for shallow liveness check and sets X-Request-Id', async () => {
    const app = createApp();
    const res = await request(app).get('/api/v1/health?shallow=true');

    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toBeTruthy();
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('ok');
  });

  it('returns 200 when postgres, redis, and s3 checks succeed', async () => {
    const app = createApp({
      checkDb: vi.fn().mockResolvedValue(undefined),
      checkRedis: vi.fn().mockResolvedValue(undefined),
      checkS3: vi.fn().mockResolvedValue(undefined),
    });

    const res = await request(app).get('/api/v1/health');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.dependencies).toEqual({
      postgres: { status: 'up' },
      redis: { status: 'up' },
      s3: { status: 'up' },
    });
  });

  it('returns 503 when any dependency check fails', async () => {
    const app = createApp({
      checkDb: vi.fn().mockResolvedValue(undefined),
      checkRedis: vi.fn().mockRejectedValue(new Error('Redis connection refused')),
      checkS3: vi.fn().mockResolvedValue(undefined),
    });

    const res = await request(app).get('/api/v1/health');

    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.data.status).toBe('degraded');
    expect(res.body.data.dependencies.redis).toEqual({
      status: 'down',
      error: 'Redis connection refused',
    });
  });

  it('returns consistent 404 JSON envelope for unknown routes', async () => {
    const app = createApp();
    const res = await request(app)
      .get('/api/v1/non-existent')
      .set('X-Request-Id', 'req-test-123');

    expect(res.status).toBe(404);
    expect(res.headers['x-request-id']).toBe('req-test-123');
    expect(res.body).toEqual({
      success: false,
      error: {
        code: 'ROUTE_NOT_FOUND',
        message: 'Route GET /api/v1/non-existent not found',
        details: [],
      },
      requestId: 'req-test-123',
    });
  });

  it('serves OpenAPI specification JSON at /api/docs.json', async () => {
    const app = createApp();
    const res = await request(app).get('/api/docs.json');

    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.0.3');
    expect(res.body.paths['/health']).toBeDefined();
  });
});
