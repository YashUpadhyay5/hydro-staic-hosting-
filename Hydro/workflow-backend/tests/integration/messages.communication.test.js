import http from 'node:http';
import { io as createSocketClient } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { initializeSocketServer } from '../../src/sockets/index.js';
import { clearTestOutbox, getTestOutbox } from '../../src/utils/mailer.js';
import { closeTestAdminDb, resetTestDatabase } from '../setup/testDb.js';

const app = createApp();

function extractToken(text) {
  const match = text.match(/token=([a-f0-9]+)/i);
  return match ? match[1] : null;
}

async function setupOrgAndOwner(slug, ownerEmail, ownerName = 'Owner') {
  await request(app).post('/api/v1/auth/register-organization').send({
    organizationName: `Org ${slug}`,
    slug,
    organizationEmail: `ops@${slug}.local`,
    ownerName,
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

async function inviteEmployee(ownerToken, email, role, name, departmentId = null) {
  await request(app)
    .post('/api/v1/memberships/invitations')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ email, role, departmentId: departmentId || undefined });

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

function waitForEvent(emitter, eventName, predicate = () => true, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      emitter.off(eventName, handler);
      reject(new Error(`Timed out waiting for socket event: ${eventName}`));
    }, timeoutMs);

    function handler(payload) {
      if (!predicate(payload)) return;
      clearTimeout(timer);
      emitter.off(eventName, handler);
      resolve(payload);
    }

    emitter.on(eventName, handler);
  });
}

describe('Organization Messaging: Broadcast, Departments, Private DMs, Read Receipts, Socket.IO & RLS', () => {
  beforeEach(async () => {
    clearTestOutbox();
    await resetTestDatabase();
  });

  afterAll(async () => {
    await closeTestAdminDb();
  });

  it('supports org-wide channel, department chat, private 1:1 DMs, read receipts, and real-time Socket.IO events', async () => {
    const owner = await setupOrgAndOwner('chat-acme', 'anshup@chat.local', 'Anshup');
    const deptRes = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'Operations Engineering' });
    const deptId = deptRes.body.data.id;

    const aman = await inviteEmployee(owner.token, 'aman@chat.local', 'employee', 'Aman', deptId);
    const kajal = await inviteEmployee(owner.token, 'kajal@chat.local', 'employee', 'Kajal', deptId);

    const server = http.createServer(app);
    initializeSocketServer(server);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;

    const amanSocket = createSocketClient(baseUrl, {
      auth: { token: aman.token, organizationId: owner.orgId },
      transports: ['websocket'],
    });
    const kajalSocket = createSocketClient(baseUrl, {
      auth: { token: kajal.token, organizationId: owner.orgId },
      transports: ['websocket'],
    });

    await Promise.all([
      waitForEvent(amanSocket, 'connect'),
      waitForEvent(kajalSocket, 'connect'),
    ]);

    try {
      // 1. Organization-wide broadcast message + live presence visible in conversations
      const orgMsgPromise = waitForEvent(
        amanSocket,
        'chat:message',
        (p) => p.channelType === 'organization'
      );
      const sendOrgRes = await request(app)
        .post('/api/v1/messages')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          channelType: 'organization',
          body: 'Welcome everyone to our workspace!',
        });
      expect(sendOrgRes.status).toBe(201);
      expect(sendOrgRes.body.data.createdAt).toBeTruthy();

      const orgSocketMsg = await orgMsgPromise;
      expect(orgSocketMsg.body).toBe('Welcome everyone to our workspace!');

      // 2. Private 1:1 DM between Aman and Kajal + read receipt + notification
      const dmSocketPromise = waitForEvent(
        kajalSocket,
        'chat:message',
        (p) => p.channelType === 'direct'
      );
      const dmRes = await request(app)
        .post('/api/v1/messages')
        .set('Authorization', `Bearer ${aman.token}`)
        .send({
          channelType: 'direct',
          recipientEmployeeId: kajal.employeeId,
          body: 'Hi Kajal, sharing the revenue sheet update now.',
        });
      expect(dmRes.status).toBe(201);
      expect(dmRes.body.data.isRead).toBe(false);

      const receivedDm = await dmSocketPromise;
      expect(receivedDm.id).toBe(dmRes.body.data.id);

      // Owner must NOT see private messages between Aman & Kajal (when querying Owner <-> Kajal)
      const ownerDmRes = await request(app)
        .get('/api/v1/messages')
        .query({ channelType: 'direct', recipientEmployeeId: kajal.employeeId })
        .set('Authorization', `Bearer ${owner.token}`);
      expect(ownerDmRes.status).toBe(200);
      expect(ownerDmRes.body.data).toHaveLength(0);

      // Kajal sees unread counts in conversations list before reading
      const kajalConvsBefore = await request(app)
        .get('/api/v1/messages/conversations')
        .set('Authorization', `Bearer ${kajal.token}`);
      expect(kajalConvsBefore.status).toBe(200);
      expect(kajalConvsBefore.body.data.totalUnread).toBeGreaterThanOrEqual(2);
      const amanChatRow = kajalConvsBefore.body.data.directChats.find(
        (d) => d.recipientEmployeeId === aman.employeeId
      );
      expect(amanChatRow.unreadCount).toBe(1);
      expect(amanChatRow.isOnline).toBe(true);

      // Kajal marks DM as read -> triggers live chat:read for Aman
      const readReceiptPromise = waitForEvent(
        amanSocket,
        'chat:read',
        (p) => p.readerEmployeeId === kajal.employeeId
      );
      const markReadRes = await request(app)
        .post('/api/v1/messages/read')
        .set('Authorization', `Bearer ${kajal.token}`)
        .send({ channelType: 'direct', recipientEmployeeId: aman.employeeId });
      expect(markReadRes.status).toBe(200);
      expect(markReadRes.body.data.markedDirectCount).toBe(1);

      const receipt = await readReceiptPromise;
      expect(receipt.readAt).toBeTruthy();

      const dmListAfterRead = await request(app)
        .get('/api/v1/messages')
        .query({ channelType: 'direct', recipientEmployeeId: kajal.employeeId })
        .set('Authorization', `Bearer ${aman.token}`);
      expect(dmListAfterRead.status).toBe(200);
      expect(dmListAfterRead.body.data[0].isRead).toBe(true);

      // 3. Reply + Department channel + soft delete
      const deptMsgRes = await request(app)
        .post('/api/v1/messages')
        .set('Authorization', `Bearer ${aman.token}`)
        .send({
          channelType: 'department',
          departmentId: deptId,
          body: 'Ops deploy checklist complete.',
        });
      expect(deptMsgRes.status).toBe(201);

      const replyRes = await request(app)
        .post('/api/v1/messages')
        .set('Authorization', `Bearer ${kajal.token}`)
        .send({
          channelType: 'department',
          departmentId: deptId,
          replyToMessageId: deptMsgRes.body.data.id,
          body: 'Thanks, reviewed!',
        });
      expect(replyRes.status).toBe(201);
      expect(replyRes.body.data.replyTo.body).toBe('Ops deploy checklist complete.');

      // Non-author cannot delete someone else's message
      const badDeleteRes = await request(app)
        .delete(`/api/v1/messages/${deptMsgRes.body.data.id}`)
        .set('Authorization', `Bearer ${kajal.token}`);
      expect(badDeleteRes.status).toBe(403);

      // Author can soft-delete
      const deleteRes = await request(app)
        .delete(`/api/v1/messages/${deptMsgRes.body.data.id}`)
        .set('Authorization', `Bearer ${aman.token}`);
      expect(deleteRes.status).toBe(200);
    } finally {
      amanSocket.disconnect();
      kajalSocket.disconnect();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('enforces cross-organization tenant isolation on messaging endpoints', async () => {
    const orgA = await setupOrgAndOwner('chat-a', 'a@chata.local', 'Alice');
    const orgB = await setupOrgAndOwner('chat-b', 'b@chatb.local', 'Bob');
    const empA2 = await inviteEmployee(orgA.token, 'emp@chata.local', 'employee', 'Emp A');

    await request(app)
      .post('/api/v1/messages')
      .set('Authorization', `Bearer ${orgA.token}`)
      .send({
        channelType: 'organization',
        body: 'Confidential Org A strategy',
      });

    // Org B cannot read Org A general messages or message Org A employees
    const orgBList = await request(app)
      .get('/api/v1/messages')
      .query({ channelType: 'organization' })
      .set('Authorization', `Bearer ${orgB.token}`);
    expect(orgBList.status).toBe(200);
    expect(orgBList.body.data).toHaveLength(0);

    const crossDm = await request(app)
      .post('/api/v1/messages')
      .set('Authorization', `Bearer ${orgB.token}`)
      .send({
        channelType: 'direct',
        recipientEmployeeId: empA2.employeeId,
        body: 'Cross-tenant probe',
      });
    expect(crossDm.status).toBe(404);
  });
});
