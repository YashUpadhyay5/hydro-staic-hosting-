import http from 'node:http';
import { io as createSocketClient } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { sequelize } from '../../src/database/models/index.js';
import { withTenantTransaction } from '../../src/database/rlsContext.js';
import { initializeSocketServer } from '../../src/sockets/index.js';
import { clearTestOutbox, getTestOutbox } from '../../src/utils/mailer.js';
import { closeTestAdminDb, resetTestDatabase } from '../setup/testDb.js';

const app = createApp();

function extractToken(text) {
  const match = text.match(/token=([a-f0-9]+)/i);
  return match ? match[1] : null;
}

async function setupOrgAndOwner(slug, ownerEmail) {
  await request(app).post('/api/v1/auth/register-organization').send({
    organizationName: `Org ${slug}`,
    slug,
    organizationEmail: `ops@${slug}.local`,
    ownerName: `Owner ${slug}`,
    ownerEmail,
    password: 'Password123!',
  });

  const mail = [...getTestOutbox()].reverse().find((m) => m.to === ownerEmail.toLowerCase());
  await request(app).post('/api/v1/auth/verify-email').send({ token: extractToken(mail.text) });

  const loginRes = await request(app).post('/api/v1/auth/login').send({
    email: ownerEmail,
    password: 'Password123!',
  });
  const meRes = await request(app)
    .get('/api/v1/employees/me')
    .set('Authorization', `Bearer ${loginRes.body.data.accessToken}`);

  return {
    token: loginRes.body.data.accessToken,
    orgId: loginRes.body.data.activeOrganization.organizationId,
    employeeId: meRes.body.data.id,
  };
}

async function inviteEmployee(ownerToken, email, role, name) {
  await request(app)
    .post('/api/v1/memberships/invitations')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ email, role });

  const mail = [...getTestOutbox()].reverse().find((m) => m.to === email.toLowerCase());
  await request(app).post('/api/v1/memberships/invitations/accept').send({
    token: extractToken(mail.text),
    name,
    newPassword: 'Password123!',
  });

  const loginRes = await request(app).post('/api/v1/auth/login').send({
    email,
    password: 'Password123!',
  });
  const token = loginRes.body.data.accessToken;
  const meRes = await request(app)
    .get('/api/v1/employees/me')
    .set('Authorization', `Bearer ${token}`);

  return {
    token,
    employeeId: meRes.body.data.id,
  };
}

function waitForEvent(emitter, eventName, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for socket event: ${eventName}`));
    }, timeoutMs);
    emitter.once(eventName, (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

describe('Phase 8 Integration: Threaded Comments, Durable Activities, Notifications, Preferences & Authenticated Socket.IO', () => {
  beforeEach(async () => {
    clearTestOutbox();
    await resetTestDatabase();
  });

  afterAll(async () => {
    await closeTestAdminDb();
    await sequelize.close();
  });

  it('delivers authenticated real-time Socket.IO comments, durable activities, and preference-aware notifications while blocking unauthorized rooms', async () => {
    const server = http.createServer(app);
    const io = initializeSocketServer(server);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;

    let empSocket = null;
    let outsiderSocket = null;

    try {
      const orgA = await setupOrgAndOwner('collab-org', 'owner@collab.local');
      const orgB = await setupOrgAndOwner('collab-org-b', 'owner@collabb.local');
      const manager = await inviteEmployee(orgA.token, 'mgr@collab.local', 'line_manager', 'Line Manager');
      const emp = await inviteEmployee(orgA.token, 'emp@collab.local', 'employee', 'Task Assignee');
      const outsider = await inviteEmployee(orgA.token, 'other@collab.local', 'employee', 'Outsider Emp');

      const taskRes = await request(app)
        .post('/api/v1/tasks')
        .set('Authorization', `Bearer ${manager.token}`)
        .send({
          title: 'Launch Readiness Checklist',
          assignedTo: emp.employeeId,
          visibility: 'private',
        });
      const taskId = taskRes.body.data.id;

      // Accept task -> generates durable activity + notification for manager
      const acceptRes = await request(app)
        .post(`/api/v1/tasks/${taskId}/accept`)
        .set('Authorization', `Bearer ${emp.token}`)
        .send({});
      expect(acceptRes.status).toBe(200);

      // 1. Unauthenticated socket rejected
      await expect(
        new Promise((resolve, reject) => {
          const s = createSocketClient(baseUrl, { transports: ['websocket'] });
          s.on('connect', () => {
            s.close();
            resolve('connected');
          });
          s.on('connect_error', (err) => {
            s.close();
            reject(err);
          });
        })
      ).rejects.toThrow();

      // 2. Cross-organization socket handshake rejected
      await expect(
        new Promise((resolve, reject) => {
          const s = createSocketClient(baseUrl, {
            transports: ['websocket'],
            auth: { token: orgB.token, organizationId: orgA.orgId },
          });
          s.on('connect', () => {
            s.close();
            resolve('connected');
          });
          s.on('connect_error', (err) => {
            s.close();
            reject(err);
          });
        })
      ).rejects.toThrow(/Organization access denied/i);

      // 3. Same-org non-assigned outsider cannot join private task room
      outsiderSocket = createSocketClient(baseUrl, {
        transports: ['websocket'],
        auth: { token: outsider.token, organizationId: orgA.orgId },
      });
      await waitForEvent(outsiderSocket, 'connect');
      const outsiderJoin = await new Promise((resolve) => {
        outsiderSocket.emit('task:join', { taskId }, resolve);
      });
      expect(outsiderJoin.ok).toBe(false);

      // 4. Assigned employee joins task room and receives live comment + activity + notification events
      empSocket = createSocketClient(baseUrl, {
        transports: ['websocket'],
        auth: { token: emp.token, organizationId: orgA.orgId },
      });
      await waitForEvent(empSocket, 'connect');
      const empJoin = await new Promise((resolve) => {
        empSocket.emit('task:join', { taskId }, resolve);
      });
      expect(empJoin.ok).toBe(true);

      const commentPromise = waitForEvent(empSocket, 'comment:created');
      const activityPromise = waitForEvent(empSocket, 'activity:created');
      const notifPromise = waitForEvent(empSocket, 'notification:new');

      const rootCommentRes = await request(app)
        .post(`/api/v1/tasks/${taskId}/comments`)
        .set('Authorization', `Bearer ${manager.token}`)
        .send({
          body: 'Please verify final metrics before 5pm.',
          mentionEmployeeIds: [emp.employeeId],
        });
      expect(rootCommentRes.status).toBe(201);
      const rootCommentId = rootCommentRes.body.data.id;

      const [liveComment, liveActivity, liveNotif] = await Promise.all([
        commentPromise,
        activityPromise,
        notifPromise,
      ]);
      expect(liveComment.id).toBe(rootCommentId);
      expect(liveActivity.activityType).toBe('comment.created');
      expect(liveNotif.eventType).toBe('comment.created');

      // Threaded reply + edit + soft delete
      const replyRes = await request(app)
        .post(`/api/v1/tasks/${taskId}/comments`)
        .set('Authorization', `Bearer ${emp.token}`)
        .send({
          body: 'Confirmed, verifying now.',
          parentCommentId: rootCommentId,
        });
      expect(replyRes.status).toBe(201);
      const replyId = replyRes.body.data.id;

      // Outsider or non-author manager cannot edit emp's comment (403)
      const unauthorizedEdit = await request(app)
        .patch(`/api/v1/tasks/${taskId}/comments/${replyId}`)
        .set('Authorization', `Bearer ${manager.token}`)
        .send({ body: 'Tampered' });
      expect(unauthorizedEdit.status).toBe(403);

      const empEdit = await request(app)
        .patch(`/api/v1/tasks/${taskId}/comments/${replyId}`)
        .set('Authorization', `Bearer ${emp.token}`)
        .send({ body: 'Confirmed, final checks complete.' });
      expect(empEdit.status).toBe(200);
      expect(empEdit.body.data.editedAt).toBeTruthy();

      const empDelete = await request(app)
        .delete(`/api/v1/tasks/${taskId}/comments/${rootCommentId}`)
        .set('Authorization', `Bearer ${manager.token}`);
      expect(empDelete.status).toBe(200);

      const listCommentsRes = await request(app)
        .get(`/api/v1/tasks/${taskId}/comments`)
        .set('Authorization', `Bearer ${emp.token}`);
      expect(listCommentsRes.status).toBe(200);
      expect(listCommentsRes.body.data).toHaveLength(2);
      expect(listCommentsRes.body.data[0].isDeleted).toBe(true);
      expect(listCommentsRes.body.data[0].body).toBe('[deleted]');

      // Durable activity log contains task.created, task.accept, comment.created
      const activitiesRes = await request(app)
        .get(`/api/v1/tasks/${taskId}/activities`)
        .set('Authorization', `Bearer ${emp.token}`);
      expect(activitiesRes.status).toBe(200);
      const actTypes = activitiesRes.body.data.map((a) => a.activityType);
      expect(actTypes).toContain('task.created');
      expect(actTypes).toContain('task.accept');
      expect(actTypes).toContain('comment.created');

      // Notification center read/unread + muted preferences
      const myNotifs = await request(app)
        .get('/api/v1/notifications')
        .set('Authorization', `Bearer ${emp.token}`);
      expect(myNotifs.status).toBe(200);
      expect(myNotifs.body.data.unreadCount).toBeGreaterThanOrEqual(1);
      const firstNotifId = myNotifs.body.data.items[0].id;

      const markOne = await request(app)
        .patch(`/api/v1/notifications/${firstNotifId}/read`)
        .set('Authorization', `Bearer ${emp.token}`);
      expect(markOne.status).toBe(200);
      expect(markOne.body.data.isRead).toBe(true);

      const mutePref = await request(app)
        .put('/api/v1/notifications/preferences')
        .set('Authorization', `Bearer ${emp.token}`)
        .send({ mutedEventTypes: ['comment.created'] });
      expect(mutePref.status).toBe(200);

      const beforeMutedCount = (
        await request(app).get('/api/v1/notifications').set('Authorization', `Bearer ${emp.token}`)
      ).body.data.items.length;

      await request(app)
        .post(`/api/v1/tasks/${taskId}/comments`)
        .set('Authorization', `Bearer ${manager.token}`)
        .send({ body: 'Muted notification check', mentionEmployeeIds: [emp.employeeId] });

      const afterMutedCount = (
        await request(app).get('/api/v1/notifications').set('Authorization', `Bearer ${emp.token}`)
      ).body.data.items.length;
      expect(afterMutedCount).toBe(beforeMutedCount);

      // Cross-org isolation & Postgres RLS checks
      const crossComments = await request(app)
        .get(`/api/v1/tasks/${taskId}/comments`)
        .set('Authorization', `Bearer ${orgB.token}`);
      expect(crossComments.status).toBe(404);

      await withTenantTransaction(orgB.orgId, async (transaction) => {
        const [cRows] = await sequelize.query(
          'SELECT id FROM task_comments WHERE task_id = :taskId',
          { replacements: { taskId }, transaction }
        );
        const [aRows] = await sequelize.query(
          'SELECT id FROM task_activities WHERE task_id = :taskId',
          { replacements: { taskId }, transaction }
        );
        const [nRows] = await sequelize.query(
          'SELECT id FROM notifications WHERE resource_id = :taskId',
          { replacements: { taskId }, transaction }
        );
        expect(cRows).toHaveLength(0);
        expect(aRows).toHaveLength(0);
        expect(nRows).toHaveLength(0);
      });
    } finally {
      empSocket?.close();
      outsiderSocket?.close();
      await new Promise((resolve) => io.close(resolve));
      server.close();
    }
  }, 30000);
});
