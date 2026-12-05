import Redis from 'ioredis';
import { env } from './env.js';
import { logger } from './logger.js';

export function buildRedisOptions(overrides = {}) {
  return {
    host: env.REDIS_HOST,
    port: env.REDIS_PORT,
    ...(env.REDIS_PASSWORD ? { password: env.REDIS_PASSWORD } : {}),
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    lazyConnect: true,
    retryStrategy: (times) => Math.min(times * 200, 3000),
    ...overrides,
  };
}

let sharedRedisClient = null;

export function getRedisClient() {
  if (!sharedRedisClient) {
    sharedRedisClient = new Redis(buildRedisOptions());
    sharedRedisClient.on('error', (err) => {
      logger.error({ err }, 'Redis client error');
    });
  }
  return sharedRedisClient;
}

export async function testRedisConnection() {
  const client = getRedisClient();
  if (client.status === 'wait') {
    await client.connect();
  }
  const pong = await client.ping();
  if (pong !== 'PONG') {
    throw new Error(`Unexpected Redis PING response: ${pong}`);
  }
}

export async function closeRedisClient() {
  if (sharedRedisClient && sharedRedisClient.status !== 'end') {
    await sharedRedisClient.quit();
    sharedRedisClient = null;
  }
}
