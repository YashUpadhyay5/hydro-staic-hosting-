import { Worker } from 'bullmq';
import { logger } from '../config/logger.js';
import { buildRedisOptions } from '../config/redis.js';
import { QUEUE_NAMES } from '../queues/queueNames.js';
import { sendMail } from '../utils/mailer.js';

let emailWorker = null;

export function startEmailWorker() {
  if (emailWorker) return emailWorker;

  emailWorker = new Worker(
    QUEUE_NAMES.EMAILS,
    async (job) => {
      await sendMail(job.data);
    },
    {
      connection: buildRedisOptions(),
      concurrency: 5,
    }
  );

  emailWorker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, err }, 'Email job failed');
  });

  return emailWorker;
}

export async function closeEmailWorker() {
  if (emailWorker) {
    await emailWorker.close();
    emailWorker = null;
  }
}
