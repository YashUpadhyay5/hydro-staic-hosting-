import rateLimit from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { env } from '../config/env.js';
import { getRedisClient } from '../config/redis.js';

export function createRateLimiter({ windowMs = 15 * 60 * 1000, max = 300, prefix = 'rl:api:' } = {}) {
  const options = {
    windowMs,
    limit: max,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: {
      success: false,
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many requests, please try again later.',
        details: [],
      },
    },
  };

  if (env.REDIS_ENABLED && !env.isTest && env.NODE_ENV !== 'test') {
    const redis = getRedisClient();
    options.store = new RedisStore({
      prefix,
      sendCommand: async (...args) => {
        if (redis.status === 'wait') {
          await redis.connect();
        }
        return redis.call(...args);
      },
    });
  }

  return rateLimit(options);
}
