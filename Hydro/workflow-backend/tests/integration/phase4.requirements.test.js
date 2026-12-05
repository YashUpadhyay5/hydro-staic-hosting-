import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { sequelize } from '../../src/database/models/index.js';
import { withTenantTransaction } from '../../src/database/rlsContext.js';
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
  return {
    token: loginRes.body.data.accessToken,
    orgId: loginRes.body.data.activeOrganization.organizationId,
  };
}

async function inviteEmployee(ownerToken, email, role, name, departmentId = null) {
  await request(app)
    .post('/api/v1/memberships/invitations')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ email, role, departmentId });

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
  const meRes = await request(app).get('/api/v1/employees/me').set('Authorization', `Bearer ${token}`);
  return {
    token,
    employeeId: meRes.body.data.id,
  };
}

describe('Phase 4 Integration: Requirements Workflow, Recipients, Waiting Periods, S3 Attachments & RLS', () => {
  beforeEach(async () => {
    clearTestOutbox();
    await resetTestDatabase();
  });

  afterAll(async () => {
    await closeTestAdminDb();
    await sequelize.close();
  });

  it('supports department-wide & employee requirements, clarification loops, fulfilment, waiting tracking, and authorization', async () => {
    const { token: ownerToken } = await setupOrgAndOwner('req-org', 'owner@req.local');

    const financeDept = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Finance' });

    const engEmp = await inviteEmployee(ownerToken, 'eng@req.local', 'employee', 'Eng Requester');
    const finEmp = await inviteEmployee(
      ownerToken,
      'fin@req.local',
      'employee',
      'Finance Specialist',
      financeDept.body.data.id
    );
    const outsiderEmp = await inviteEmployee(ownerToken, 'other@req.local', 'employee', 'Unrelated Emp');

    // Create private task for Eng Requester
    const taskRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ title: 'Vendor Onboarding', assignedTo: engEmp.employeeId, visibility: 'private' });
    const taskId = taskRes.body.data.id;

    // Eng Requester raises a blocking requirement to Finance department
    const reqCreate = await request(app)
      .post(`/api/v1/tasks/${taskId}/requirements`)
      .set('Authorization', `Bearer ${engEmp.token}`)
      .send({
        title: 'Provide signed tax compliance certificate',
        description: 'Need verified W-9 or local equivalent',
        requestType: 'department',
        targetDepartmentId: financeDept.body.data.id,
        priority: 'high',
        isBlocking: true,
      });
    expect(reqCreate.status).toBe(201);
    const reqId = reqCreate.body.data.id;
    expect(reqCreate.body.data.recipients).toHaveLength(1);
    expect(reqCreate.body.data.recipients[0].recipientEmployeeId).toBe(finEmp.employeeId);
    expect(reqCreate.body.data.waitingPeriods).toHaveLength(1);
    expect(reqCreate.body.data.waitingPeriods[0].endedAt).toBeNull();

    // Unrelated outsider cannot view or respond to requirement
    const outsiderGet = await request(app)
      .get(`/api/v1/requirements/${reqId}`)
      .set('Authorization', `Bearer ${outsiderEmp.token}`);
    expect(outsiderGet.status).toBe(403);
    expect(outsiderGet.body.error.code).toBe('REQUIREMENT_ACCESS_DENIED');

    // Finance recipient CAN view and request clarification
    const finClarify = await request(app)
      .post(`/api/v1/requirements/${reqId}/respond`)
      .set('Authorization', `Bearer ${finEmp.token}`)
      .send({ responseType: 'clarification_request', message: 'Which fiscal year is needed?' });
    expect(finClarify.status).toBe(200);
    expect(finClarify.body.data.status).toBe('clarification_requested');

    // Eng Requester replies to clarification
    const engReply = await request(app)
      .post(`/api/v1/requirements/${reqId}/respond`)
      .set('Authorization', `Bearer ${engEmp.token}`)
      .send({ responseType: 'clarification_reply', message: 'FY 2026 please.' });
    expect(engReply.status).toBe(200);
    expect(engReply.body.data.responses).toHaveLength(2);

    // Finance fulfils requirement -> waiting period closes automatically
    const fulfilRes = await request(app)
      .post(`/api/v1/requirements/${reqId}/fulfil`)
      .set('Authorization', `Bearer ${finEmp.token}`)
      .send({ message: 'Certificate uploaded and verified.' });
    expect(fulfilRes.status).toBe(200);
    expect(fulfilRes.body.data.status).toBe('fulfilled');
    expect(fulfilRes.body.data.fulfilledAt).toBeTruthy();
    expect(fulfilRes.body.data.waitingPeriods[0].endedAt).toBeTruthy();
  });

  it('uploads verified attachments to local MinIO S3, blocks spoofed executables/malware, and restricts signed downloads', async () => {
    const { token: ownerToken } = await setupOrgAndOwner('req-s3', 'owner@reqs3.local');
    const requester = await inviteEmployee(ownerToken, 'req@reqs3.local', 'employee', 'Req User');
    const recipient = await inviteEmployee(ownerToken, 'rec@reqs3.local', 'employee', 'Rec User');
    const outsider = await inviteEmployee(ownerToken, 'out@reqs3.local', 'employee', 'Out User');

    const taskRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ title: 'Contract Prep', assignedTo: requester.employeeId });

    const reqRes = await request(app)
      .post(`/api/v1/tasks/${taskRes.body.data.id}/requirements`)
      .set('Authorization', `Bearer ${requester.token}`)
      .send({
        title: 'Provide signed NDA PDF',
        requestType: 'employee',
        recipientEmployeeIds: [recipient.employeeId],
      });
    const reqId = reqRes.body.data.id;

    // 1. Valid PDF upload via MinIO presigned PUT URL
    const pdfPayload = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
    const pdfSha = crypto.createHash('sha256').update(pdfPayload).digest('hex');

    const initValid = await request(app)
      .post(`/api/v1/requirements/${reqId}/attachments/initiate-upload`)
      .set('Authorization', `Bearer ${recipient.token}`)
      .send({ filename: 'signed-nda.pdf', mimeType: 'application/pdf', fileSize: pdfPayload.length });
    expect(initValid.status).toBe(200);

    const putRes = await fetch(initValid.body.data.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/pdf' },
      body: pdfPayload,
    });
    expect(putRes.ok).toBe(true);

    const confirmValid = await request(app)
      .post(`/api/v1/requirements/${reqId}/attachments/confirm-upload`)
      .set('Authorization', `Bearer ${recipient.token}`)
      .send({
        storageKey: initValid.body.data.storageKey,
        filename: 'signed-nda.pdf',
        mimeType: 'application/pdf',
        expectedSha256: pdfSha,
      });
    expect(confirmValid.status).toBe(201);
    expect(confirmValid.body.data.sha256Hash).toBe(pdfSha);
    expect(confirmValid.body.data.scanStatus).toBe('clean');
    const attachmentId = confirmValid.body.data.id;

    // Authorized requester can get signed download URL and read exact bytes
    const dlRes = await request(app)
      .get(`/api/v1/requirements/${reqId}/attachments/${attachmentId}/download`)
      .set('Authorization', `Bearer ${requester.token}`);
    expect(dlRes.status).toBe(200);
    const downloadedBuf = Buffer.from(await (await fetch(dlRes.body.data.downloadUrl)).arrayBuffer());
    expect(downloadedBuf.equals(pdfPayload)).toBe(true);

    // Outsider cannot download
    const outsiderDl = await request(app)
      .get(`/api/v1/requirements/${reqId}/attachments/${attachmentId}/download`)
      .set('Authorization', `Bearer ${outsider.token}`);
    expect(outsiderDl.status).toBe(403);

    // 2. Spoofed PE executable disguised as .pdf is rejected
    const fakeExe = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]);
    const initExe = await request(app)
      .post(`/api/v1/requirements/${reqId}/attachments/initiate-upload`)
      .set('Authorization', `Bearer ${recipient.token}`)
      .send({ filename: 'malware.pdf', mimeType: 'application/pdf', fileSize: fakeExe.length });
    await fetch(initExe.body.data.uploadUrl, { method: 'PUT', body: fakeExe });

    const confirmExe = await request(app)
      .post(`/api/v1/requirements/${reqId}/attachments/confirm-upload`)
      .set('Authorization', `Bearer ${recipient.token}`)
      .send({
        storageKey: initExe.body.data.storageKey,
        filename: 'malware.pdf',
        mimeType: 'application/pdf',
      });
    expect(confirmExe.status).toBe(400);
    expect(confirmExe.body.error.code).toBe('BLOCKED_FILE_TYPE');
  });

  it('enforces cross-organization RLS isolation on requirements and waiting periods', async () => {
    const orgA = await setupOrgAndOwner('req-rls-a', 'a@reqrls.local');
    const orgB = await setupOrgAndOwner('req-rls-b', 'b@reqrls.local');
    const empA = await inviteEmployee(orgA.token, 'emp@reqrls.local', 'employee', 'Emp A');

    const taskA = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${orgA.token}`)
      .send({ title: 'Task A', assignedTo: empA.employeeId });

    const reqA = await request(app)
      .post(`/api/v1/tasks/${taskA.body.data.id}/requirements`)
      .set('Authorization', `Bearer ${empA.token}`)
      .send({
        title: 'Secret Org A Requirement',
        requestType: 'manager',
      });
    expect(reqA.status).toBe(201);
    const reqAId = reqA.body.data.id;

    const crossGet = await request(app)
      .get(`/api/v1/requirements/${reqAId}`)
      .set('Authorization', `Bearer ${orgB.token}`);
    expect(crossGet.status).toBe(404);

    await withTenantTransaction(orgB.orgId, async (transaction) => {
      const [rows] = await sequelize.query(
        'SELECT id FROM task_requirements WHERE id = :reqId',
        { replacements: { reqId: reqAId }, transaction }
      );
      expect(rows).toHaveLength(0);
    });
  });

  it('allows employees to raise standalone data/file requests tagging any teammate, surfaces on recipient dashboard, and hydrates attachments/responses', async () => {
    const { token: ownerToken } = await setupOrgAndOwner('req-direct', 'owner@reqdirect.local');
    const requester = await inviteEmployee(ownerToken, 'aman@reqdirect.local', 'employee', 'Aman');
    const taggedColleague = await inviteEmployee(ownerToken, 'kajal@reqdirect.local', 'employee', 'Kajal Singh');
    const unrelatedEmp = await inviteEmployee(ownerToken, 'other@reqdirect.local', 'employee', 'Other Emp');

    // Employee raises a standalone request tagging Kajal (without requiring a taskId)
    const createRes = await request(app)
      .post('/api/v1/requirements')
      .set('Authorization', `Bearer ${requester.token}`)
      .send({
        title: 'Need Q3 revenue CSV figures',
        description: 'Please share the updated revenue sheet.',
        requestType: 'employee',
        recipientEmployeeIds: [taggedColleague.employeeId],
        priority: 'high',
      });
    expect(createRes.status).toBe(201);
    expect(createRes.body.data.taskId).toBeNull();
    const reqId = createRes.body.data.id;

    // Tagged recipient sees it on their dashboard (scope=assigned_to_me) and receives an in-app notification
    const recipientInbox = await request(app)
      .get('/api/v1/requirements?scope=assigned_to_me')
      .set('Authorization', `Bearer ${taggedColleague.token}`);
    expect(recipientInbox.status).toBe(200);
    expect(recipientInbox.body.data).toHaveLength(1);
    expect(recipientInbox.body.data[0].id).toBe(reqId);
    expect(recipientInbox.body.data[0].requester.name).toBe('Aman');

    const notifsRes = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${taggedColleague.token}`);
    expect(notifsRes.status).toBe(200);
    expect(notifsRes.body.data.items.some((n) => n.resourceId === reqId)).toBe(true);

    // Unrelated colleague cannot see it
    const otherInbox = await request(app)
      .get('/api/v1/requirements?scope=assigned_to_me')
      .set('Authorization', `Bearer ${unrelatedEmp.token}`);
    expect(otherInbox.status).toBe(200);
    expect(otherInbox.body.data).toHaveLength(0);

    // Tagged recipient attaches the requested CSV file and fulfills the request
    const csvPayload = Buffer.from('region,revenue\nNorth,485000\n', 'utf8');
    const csvSha = crypto.createHash('sha256').update(csvPayload).digest('hex');

    const initUp = await request(app)
      .post(`/api/v1/requirements/${reqId}/attachments/initiate-upload`)
      .set('Authorization', `Bearer ${taggedColleague.token}`)
      .send({ filename: 'q3_revenue.csv', mimeType: 'text/csv', fileSize: csvPayload.length });
    expect(initUp.status).toBe(200);

    const putRes = await fetch(initUp.body.data.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'text/csv' },
      body: csvPayload,
    });
    expect(putRes.ok).toBe(true);

    const confirmUp = await request(app)
      .post(`/api/v1/requirements/${reqId}/attachments/confirm-upload`)
      .set('Authorization', `Bearer ${taggedColleague.token}`)
      .send({
        storageKey: initUp.body.data.storageKey,
        filename: 'q3_revenue.csv',
        mimeType: 'text/csv',
        expectedSha256: csvSha,
      });
    expect(confirmUp.status).toBe(201);

    const fulfilRes = await request(app)
      .post(`/api/v1/requirements/${reqId}/fulfil`)
      .set('Authorization', `Bearer ${taggedColleague.token}`)
      .send({ message: 'Uploaded q3_revenue.csv as requested.' });
    expect(fulfilRes.status).toBe(200);
    expect(fulfilRes.body.data.status).toBe('fulfilled');

    // Requester sees hydrated attachments & responses in raised_by_me list and can download the file
    const requesterList = await request(app)
      .get('/api/v1/requirements?scope=raised_by_me')
      .set('Authorization', `Bearer ${requester.token}`);
    expect(requesterList.status).toBe(200);
    expect(requesterList.body.data).toHaveLength(1);
    expect(requesterList.body.data[0].attachments).toHaveLength(1);
    expect(requesterList.body.data[0].attachments[0].filename).toBe('q3_revenue.csv');
    expect(requesterList.body.data[0].responses).toHaveLength(1);
    expect(requesterList.body.data[0].responses[0].message).toBe('Uploaded q3_revenue.csv as requested.');

    const dlRes = await request(app)
      .get(`/api/v1/requirements/${reqId}/attachments/${requesterList.body.data[0].attachments[0].id}/download`)
      .set('Authorization', `Bearer ${requester.token}`);
    expect(dlRes.status).toBe(200);
    const downloadedBuf = Buffer.from(await (await fetch(dlRes.body.data.downloadUrl)).arrayBuffer());
    expect(downloadedBuf.equals(csvPayload)).toBe(true);
  });
});
