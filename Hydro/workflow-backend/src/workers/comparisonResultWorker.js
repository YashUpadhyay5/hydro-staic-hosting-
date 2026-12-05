import { Worker } from 'bullmq';
import { logger } from '../config/logger.js';
import { buildRedisOptions } from '../config/redis.js';
import { ingestComparisonResult } from '../modules/comparisons/comparisons.service.js';
import { QUEUE_NAMES } from '../queues/queueNames.js';

let comparisonResultWorker = null;

export function startComparisonResultWorker() {
  if (comparisonResultWorker) return comparisonResultWorker;

  comparisonResultWorker = new Worker(
    QUEUE_NAMES.FILE_COMPARISON_RESULTS,
    async (job) => ingestComparisonResult(job.data),
    {
      connection: buildRedisOptions(),
      concurrency: 5,
    }
  );

  comparisonResultWorker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, err }, 'Comparison result ingestion job failed');
  });

  return comparisonResultWorker;
}

export async function closeComparisonResultWorker() {
  if (comparisonResultWorker) {
    await comparisonResultWorker.close();
    comparisonResultWorker = null;
  }
}
