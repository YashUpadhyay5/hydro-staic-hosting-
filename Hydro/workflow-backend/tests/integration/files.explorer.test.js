import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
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

async function uploadTaskFileWithPath(token, taskId, { buffer, filename, mimeType, sourceFolderPath }) {
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

  const initRes = await request(app)
    .post(`/api/v1/tasks/${taskId}/files/initiate-upload`)
    .set('Authorization', `Bearer ${token}`)
    .send({
      title: sourceFolderPath || filename,
      category: 'employee_working',
      filename,
      mimeType,
      fileSize: buffer.length,
    });

  await fetch(initRes.body.data.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': mimeType },
    body: buffer,
  });

  return request(app)
    .post(`/api/v1/tasks/${taskId}/files/confirm-upload`)
    .set('Authorization', `Bearer ${token}`)
    .send({
      title: sourceFolderPath || filename,
      category: 'employee_working',
      storageKey: initRes.body.data.storageKey,
      filename,
      mimeType,
      expectedSha256: sha256,
      sourceFolderPath,
    });
}

describe('Organization Files & Folder Explorer + Working Folder Path Tracking', () => {
  beforeEach(async () => {
    clearTestOutbox();
    await resetTestDatabase();
  });

  afterAll(async () => {
    await closeTestAdminDb();
  });

  it('aggregates task folder uploads, request attachments, and chat attachments with sourceFolderPath & privacy enforcement', async () => {
    const owner = await setupOrgAndOwner('files-acme', 'owner@files.local');
    const deptRes = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'Engineering' });
    const deptId = deptRes.body.data.id;

    const aman = await inviteEmployee(owner.token, 'aman@files.local', 'employee', 'Aman', deptId);
    const kajal = await inviteEmployee(owner.token, 'kajal@files.local', 'employee', 'Kajal', deptId);

    // Task assigned to Aman (organization visibility) + Private task for Kajal only
    const sharedTaskRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        title: 'API Latency Benchmark',
        assignedTo: aman.employeeId,
        departmentId: deptId,
        visibility: 'organization',
      });
    const sharedTask = sharedTaskRes.body.data;

    const privateTaskRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        title: 'Confidential Payroll Audit',
        assignedTo: kajal.employeeId,
        departmentId: deptId,
        visibility: 'private',
      });
    const privateTask = privateTaskRes.body.data;

    // 1. Aman uploads a working folder file with subfolder path
    const uploadRes = await uploadTaskFileWithPath(aman.token, sharedTask.id, {
      buffer: Buffer.from('endpoint,ms\n/health,12\n', 'utf8'),
      filename: 'latency.csv',
      mimeType: 'text/csv',
      sourceFolderPath: 'q4-benchmarks/sub/latency.csv',
    });
    expect(uploadRes.status).toBe(201);
    expect(uploadRes.body.data.version.sourceFolderPath).toBe('q4-benchmarks/sub/latency.csv');

    // 2. Kajal uploads a file into her private task
    const privUploadRes = await uploadTaskFileWithPath(kajal.token, privateTask.id, {
      buffer: Buffer.from('secret,amount\nbonus,5000\n', 'utf8'),
      filename: 'private-payroll.csv',
      mimeType: 'text/csv',
      sourceFolderPath: 'payroll/private-payroll.csv',
    });
    expect(privUploadRes.status).toBe(201);

    // 3. Aman attaches a file inside All Team chat
    const chatBuf = Buffer.from('Team meeting agenda notes\n', 'utf8');
    const chatSha = crypto.createHash('sha256').update(chatBuf).digest('hex');
    const chatInit = await request(app)
      .post('/api/v1/messages/attachments/initiate-upload')
      .set('Authorization', `Bearer ${aman.token}`)
      .send({ filename: 'agenda.txt', mimeType: 'text/plain', fileSize: chatBuf.length });

    await fetch(chatInit.body.data.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'text/plain' },
      body: chatBuf,
    });

    await request(app)
      .post('/api/v1/messages')
      .set('Authorization', `Bearer ${aman.token}`)
      .send({
        channelType: 'organization',
        body: 'Attached today agenda',
        attachmentKey: chatInit.body.data.storageKey,
        attachmentName: 'agenda.txt',
        attachmentMime: 'text/plain',
        expectedSha256: chatSha,
      });

    // 4. Aman attaches a file in a missing-info request to Kajal
    const reqCreate = await request(app)
      .post('/api/v1/requirements')
      .set('Authorization', `Bearer ${aman.token}`)
      .send({
        taskId: sharedTask.id,
        title: 'Need updated tariff sheet',
        requestType: 'employee',
        recipientEmployeeIds: [kajal.employeeId],
      });
    const reqId = reqCreate.body.data.id;

    const reqBuf = Buffer.from('item,rate\nserver,99\n', 'utf8');
    const reqSha = crypto.createHash('sha256').update(reqBuf).digest('hex');
    const reqInit = await request(app)
      .post(`/api/v1/requirements/${reqId}/attachments/initiate-upload`)
      .set('Authorization', `Bearer ${kajal.token}`)
      .send({ filename: 'tariff.csv', mimeType: 'text/csv', fileSize: reqBuf.length });

    await fetch(reqInit.body.data.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'text/csv' },
      body: reqBuf,
    });

    await request(app)
      .post(`/api/v1/requirements/${reqId}/attachments/confirm-upload`)
      .set('Authorization', `Bearer ${kajal.token}`)
      .send({
        storageKey: reqInit.body.data.storageKey,
        filename: 'tariff.csv',
        mimeType: 'text/csv',
        expectedSha256: reqSha,
      });

    // Owner sees all 4 authorized items
    const ownerExplorer = await request(app)
      .get('/api/v1/files')
      .set('Authorization', `Bearer ${owner.token}`);
    expect(ownerExplorer.status).toBe(200);
    const ownerNames = ownerExplorer.body.data.map((i) => i.filename);
    expect(ownerNames).toEqual(
      expect.arrayContaining(['latency.csv', 'private-payroll.csv', 'agenda.txt', 'tariff.csv'])
    );

    const latencyItem = ownerExplorer.body.data.find((i) => i.filename === 'latency.csv');
    expect(latencyItem.logicalPath).toBe(
      `Engineering/${sharedTask.taskNumber}/q4-benchmarks/sub/latency.csv`
    );

    // Aman MUST NOT see Kajal's private task file
    const amanExplorer = await request(app)
      .get('/api/v1/files')
      .set('Authorization', `Bearer ${aman.token}`);
    expect(amanExplorer.status).toBe(200);
    const amanNames = amanExplorer.body.data.map((i) => i.filename);
    expect(amanNames).toContain('latency.csv');
    expect(amanNames).toContain('agenda.txt');
    expect(amanNames).toContain('tariff.csv');
    expect(amanNames).not.toContain('private-payroll.csv');

    // Source filtering & search query work cleanly
    const chatOnlyRes = await request(app)
      .get('/api/v1/files')
      .query({ source: 'message', search: 'agenda' })
      .set('Authorization', `Bearer ${aman.token}`);
    expect(chatOnlyRes.status).toBe(200);
    expect(chatOnlyRes.body.data).toHaveLength(1);
    expect(chatOnlyRes.body.data[0].sourceType).toBe('message_attachment');
  });
});
