import { Router } from 'express';
import { testDbConnection } from './config/database.js';
import { testRedisConnection } from './config/redis.js';
import { testS3Connection } from './config/s3.js';
import analyticsRoutes from './modules/analytics/analytics.routes.js';
import authRoutes from './modules/auth/auth.routes.js';
import departmentsRoutes from './modules/departments/departments.routes.js';
import employeesRoutes from './modules/employees/employees.routes.js';
import { globalFilesRoutes } from './modules/files/files.routes.js';
import membershipsRoutes from './modules/memberships/memberships.routes.js';
import messagesRoutes from './modules/messages/messages.routes.js';
import notificationsRoutes from './modules/notifications/notifications.routes.js';
import organizationsRoutes from './modules/organizations/organizations.routes.js';
import requirementsRoutes from './modules/requirements/requirements.routes.js';
import rolesRoutes from './modules/roles/roles.routes.js';
import tasksRoutes from './modules/tasks/tasks.routes.js';
import { globalTimeTrackingRoutes } from './modules/time-tracking/timeTracking.routes.js';
import { sendSuccess } from './utils/apiResponse.js';

export function createApiRouter({
  checkDb = testDbConnection,
  checkRedis = testRedisConnection,
  checkS3 = testS3Connection,
} = {}) {
  const router = Router();

  /**
   * @openapi
   * /health:
   *   get:
   *     summary: Health check for API process and local dependencies
   *     tags: [System]
   *     parameters:
   *       - in: query
   *         name: shallow
   *         schema:
   *           type: boolean
   *         description: If true, skips external dependency checks for fast process liveness
   *     responses:
   *       200:
   *         description: Service is healthy
   *       503:
   *         description: One or more dependencies are degraded
   */
  router.get('/health', async (req, res) => {
    const shallow = req.query.shallow === 'true';
    if (shallow) {
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Service alive',
        data: {
          status: 'ok',
          uptimeSeconds: Math.round(process.uptime()),
          timestamp: new Date().toISOString(),
        },
      });
    }

    const checks = await Promise.allSettled([checkDb(), checkRedis(), checkS3()]);
    const formatCheck = (result) =>
      result.status === 'fulfilled'
        ? { status: 'up' }
        : { status: 'down', error: result.reason?.message || 'Unavailable' };

    const dependencies = {
      postgres: formatCheck(checks[0]),
      redis: formatCheck(checks[1]),
      s3: formatCheck(checks[2]),
    };

    const allHealthy = Object.values(dependencies).every((d) => d.status === 'up');

    return res.status(allHealthy ? 200 : 503).json({
      success: allHealthy,
      message: allHealthy ? 'All dependencies healthy' : 'One or more dependencies unavailable',
      data: {
        status: allHealthy ? 'ok' : 'degraded',
        uptimeSeconds: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
        dependencies,
      },
    });
  });

  router.use('/auth', authRoutes);
  router.use('/organizations', organizationsRoutes);
  router.use('/memberships', membershipsRoutes);
  router.use('/departments', departmentsRoutes);
  router.use('/employees', employeesRoutes);
  router.use('/roles', rolesRoutes);
  router.use('/tasks', tasksRoutes);
  router.use('/files', globalFilesRoutes);
  router.use('/requirements', requirementsRoutes);
  router.use('/time-entries', globalTimeTrackingRoutes);
  router.use('/messages', messagesRoutes);
  router.use('/notifications', notificationsRoutes);
  router.use('/analytics', analyticsRoutes);

  return router;
}

export default createApiRouter;
