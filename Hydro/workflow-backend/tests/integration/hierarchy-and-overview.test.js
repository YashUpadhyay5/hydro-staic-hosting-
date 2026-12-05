import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { sequelize } from '../../src/database/models/index.js';
import { closeAllQueues } from '../../src/queues/index.js';
import { clearTestOutbox, getTestOutbox } from '../../src/utils/mailer.js';
import { closeTestAdminDb, resetTestDatabase } from '../setup/testDb.js';

const app = createApp();

function extractToken(text) {
  const match = text.match(/token=([a-f0-9]+)/i);
  return match ? match[1] : null;
}

async function setupOrgAndOwner(slug, ownerName, ownerEmail) {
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
  const token = loginRes.body.data.accessToken;
  const meRes = await request(app).get('/api/v1/employees/me').set('Authorization', `Bearer ${token}`);
  return {
    token,
    employeeId: meRes.body.data.id,
    orgId: loginRes.body.data.activeOrganization.organizationId,
  };
}

async function inviteEmployee(ownerToken, email, role, name, managerId = null) {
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
  const meRes = await request(app).get('/api/v1/employees/me').set('Authorization', `Bearer ${token}`);
  const employeeId = meRes.body.data.id;

  if (managerId) {
    const patchRes = await request(app)
      .patch(`/api/v1/employees/${employeeId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ managerId });
    expect(patchRes.status).toBe(200);
  }

  return { token, employeeId };
}

async function uploadBufferViaApi(token, taskId, { buffer, filename, mimeType, ...confirmFields }) {
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  const initRes = await request(app)
    .post(`/api/v1/tasks/${taskId}/files/initiate-upload`)
    .set('Authorization', `Bearer ${token}`)
    .send({
      taskFileId: confirmFields.taskFileId,
      title: confirmFields.title,
      category: confirmFields.category,
      filename,
      mimeType,
      fileSize: buffer.length,
    });
  expect(initRes.status).toBe(200);

  const putRes = await fetch(initRes.body.data.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': mimeType },
    body: buffer,
  });
  expect(putRes.ok).toBe(true);

  const confirmRes = await request(app)
    .post(`/api/v1/tasks/${taskId}/files/confirm-upload`)
    .set('Authorization', `Bearer ${token}`)
    .send({
      ...confirmFields,
      storageKey: initRes.body.data.storageKey,
      filename,
      mimeType,
      expectedSha256: sha256,
    });
  expect(confirmRes.status).toBe(201);
  return confirmRes.body.data;
}

describe('Cross-Manager Employee Assignment & Manager Dashboard Overview', () => {
  beforeEach(async () => {
    clearTestOutbox();
    await resetTestDatabase();
  });

  afterAll(async () => {
    await closeAllQueues();
    await closeTestAdminDb();
    await sequelize.close();
  });

  it('allows any manager to assign and reassign tasks to any employee while blocking upward and peer-manager assignments', async () => {
    const anshup = await setupOrgAndOwner('hier-org', 'Anshup', 'anshup@hier.local');
    const udhaya = await inviteEmployee(anshup.token, 'udhaya@hier.local', 'line_manager', 'Udhaya Sankar');
    const aman = await inviteEmployee(anshup.token, 'aman@hier.local', 'employee', 'Aman', anshup.employeeId);
    const kajal = await inviteEmployee(anshup.token, 'kajal@hier.local', 'employee', 'Kajal Singh', udhaya.employeeId);

    // Both managers see all active employees across the organization regardless of reporting links
    const anshupAssignable = await request(app)
      .get('/api/v1/employees/assignable')
      .set('Authorization', `Bearer ${anshup.token}`);
    expect(anshupAssignable.status).toBe(200);
    expect(anshupAssignable.body.data.map((e) => e.user.name)).toEqual(['Aman', 'Kajal Singh']);

    const udhayaAssignable = await request(app)
      .get('/api/v1/employees/assignable')
      .set('Authorization', `Bearer ${udhaya.token}`);
    expect(udhayaAssignable.status).toBe(200);
    expect(udhayaAssignable.body.data.map((e) => e.user.name)).toEqual(['Aman', 'Kajal Singh']);

    // Anshup can assign to Aman AND to Kajal Singh
    const okAssign = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${anshup.token}`)
      .send({ title: 'Daily Operations Update', assignedTo: aman.employeeId });
    expect(okAssign.status).toBe(201);
    const taskId = okAssign.body.data.id;

    const crossAssignAnshup = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${anshup.token}`)
      .send({ title: 'Cross Manager Task by Anshup', assignedTo: kajal.employeeId });
    expect(crossAssignAnshup.status).toBe(201);

    // Udhaya Sankar can assign to Kajal Singh AND to Aman
    const crossAssignUdhaya = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${udhaya.token}`)
      .send({ title: 'Cross Manager Task by Udhaya', assignedTo: aman.employeeId });
    expect(crossAssignUdhaya.status).toBe(201);

    // Both managers can reassign tasks across any employee
    const crossReassign = await request(app)
      .post(`/api/v1/tasks/${taskId}/assign`)
      .set('Authorization', `Bearer ${anshup.token}`)
      .send({ assignedTo: kajal.employeeId, reason: 'Cross-team coverage' });
    expect(crossReassign.status).toBe(200);
    expect(crossReassign.body.data.assignedToId).toBe(kajal.employeeId);

    const peerReassign = await request(app)
      .post(`/api/v1/tasks/${crossAssignUdhaya.body.data.id}/assign`)
      .set('Authorization', `Bearer ${udhaya.token}`)
      .send({ assignedTo: kajal.employeeId, reason: 'Rebalanced across employees' });
    expect(peerReassign.status).toBe(200);
    expect(peerReassign.body.data.assignedToId).toBe(kajal.employeeId);

    // Peer-manager assignment (Udhaya Sankar -> Anshup) must still be rejected
    const peerManager = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${udhaya.token}`)
      .send({ title: 'Peer Task', assignedTo: anshup.employeeId });
    expect(peerManager.status).toBe(403);
    expect(peerManager.body.error.code).toBe('HIERARCHY_ASSIGNMENT_DENIED');

    // Employee upward attempt fails permission & hierarchy guard
    const empAssign = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${aman.token}`)
      .send({ title: 'Upward Task', assignedTo: anshup.employeeId });
    expect(empAssign.status).toBe(403);
  });

  it('filters createdByMe and hydrates latestFile, latestComparison, and latestComment summaries', async () => {
    const anshup = await setupOrgAndOwner('sum-org', 'Anshup', 'anshup@sum.local');
    const udhaya = await inviteEmployee(anshup.token, 'udhaya@sum.local', 'line_manager', 'Udhaya Sankar');
    const aman = await inviteEmployee(anshup.token, 'aman@sum.local', 'employee', 'Aman', anshup.employeeId);
    const kajal = await inviteEmployee(anshup.token, 'kajal@sum.local', 'employee', 'Kajal Singh', udhaya.employeeId);

    const anshupTask = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${anshup.token}`)
      .send({ title: 'Anshup Assigned Task', assignedTo: aman.employeeId });
    expect(anshupTask.status).toBe(201);
    const taskId = anshupTask.body.data.id;

    // Udhaya creates a separate task so createdByMe must exclude it for Anshup
    await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${udhaya.token}`)
      .send({ title: 'Udhaya Assigned Task', assignedTo: kajal.employeeId });

    // Aman accepts, starts, uploads v1 + v2, adds a comment, and submits
    await request(app).post(`/api/v1/tasks/${taskId}/accept`).set('Authorization', `Bearer ${aman.token}`);
    await request(app).post(`/api/v1/tasks/${taskId}/start`).set('Authorization', `Bearer ${aman.token}`);

    const v1 = await uploadBufferViaApi(aman.token, taskId, {
      buffer: Buffer.from('metric,value\norders,10\n', 'utf8'),
      filename: 'daily-report-v1.csv',
      mimeType: 'text/csv',
      title: 'Daily Work Report',
      category: 'employee_working',
      changeDescription: 'Initial yesterday baseline',
    });

    await uploadBufferViaApi(aman.token, taskId, {
      taskFileId: v1.taskFile.id,
      buffer: Buffer.from('metric,value\norders,25\ncompleted,18\n', 'utf8'),
      filename: 'daily-report-v2.csv',
      mimeType: 'text/csv',
      changeDescription: 'Updated today with final completed counts',
    });

    await request(app)
      .post(`/api/v1/tasks/${taskId}/comments`)
      .set('Authorization', `Bearer ${aman.token}`)
      .send({ body: 'Updated orders count and added completed metric row for review.' });

    await request(app).post(`/api/v1/tasks/${taskId}/submit`).set('Authorization', `Bearer ${aman.token}`);

    const summaryRes = await request(app)
      .get('/api/v1/tasks?createdByMe=true&includeSummary=true')
      .set('Authorization', `Bearer ${anshup.token}`);

    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.data).toHaveLength(1);
    const card = summaryRes.body.data[0];
    expect(card.title).toBe('Anshup Assigned Task');
    expect(card.status).toBe('submitted');
    expect(card.assignee.name).toBe('Aman');
    expect(card.summary.fileCount).toBe(1);
    expect(card.summary.versionCount).toBe(2);
    expect(card.summary.latestFile.versionNumber).toBe(2);
    expect(card.summary.latestFile.originalFilename).toBe('daily-report-v2.csv');
    expect(card.summary.comparisonCount).toBe(1);
    expect(card.summary.latestComparison.comparisonType).toBe('previous_vs_latest');
    expect(card.summary.latestComparison.sourceVersion.versionNumber).toBe(1);
    expect(card.summary.latestComparison.targetVersion.versionNumber).toBe(2);
    expect(card.summary.commentCount).toBe(1);
    expect(card.summary.latestComment.body).toContain('Updated orders count');
    expect(card.summary.latestComment.author.name).toBe('Aman');

    // Manager requests revision with comment -> visible in task approvals, task comments, and dashboard summaries
    await request(app).post(`/api/v1/tasks/${taskId}/review`).set('Authorization', `Bearer ${anshup.token}`);
    const revRes = await request(app)
      .post(`/api/v1/tasks/${taskId}/reject`)
      .set('Authorization', `Bearer ${anshup.token}`)
      .send({ comments: 'Please verify West region totals in v2' });
    expect(revRes.status).toBe(200);
    expect(revRes.body.data.status).toBe('revision_requested');
    expect(revRes.body.data.approvals[0].comments).toBe('Please verify West region totals in v2');

    const empCommentsRes = await request(app)
      .get(`/api/v1/tasks/${taskId}/comments`)
      .set('Authorization', `Bearer ${aman.token}`);
    expect(empCommentsRes.status).toBe(200);
    expect(
      empCommentsRes.body.data.some((c) => c.body.includes('Please verify West region totals in v2'))
    ).toBe(true);

    const empDashRes = await request(app)
      .get('/api/v1/tasks?mine=true&includeSummary=true')
      .set('Authorization', `Bearer ${aman.token}`);
    expect(empDashRes.status).toBe(200);
    expect(empDashRes.body.data[0].summary.latestReview.comments).toBe(
      'Please verify West region totals in v2'
    );
    expect(empDashRes.body.data[0].summary.latestComment.body).toContain(
      'Please verify West region totals in v2'
    );
  });
});
