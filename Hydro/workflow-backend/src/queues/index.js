import { Queue } from 'bullmq';
import { env } from '../config/env.js';
import { buildRedisOptions } from '../config/redis.js';

const queues = new Map();

export function getQueue(name) {
  if (!env.REDIS_ENABLED) {
    return {
      add: async () => ({ id: `noop-${Date.now()}` }),
      close: async () => {},
    };
  }
  if (!queues.has(name)) {
    const queue = new Queue(name, {
      connection: buildRedisOptions(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: 500,
        removeOnFail: 1000,
      },
    });
    queues.set(name, queue);
  }
  return queues.get(name);
}

export async function closeAllQueues() {
  await Promise.all([...queues.values()].map((q) => q.close()));
  queues.clear();
}
