import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { sequelize } from '../../src/database/models/index.js';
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
  const meRes = await request(app)
    .get('/api/v1/employees/me')
    .set('Authorization', `Bearer ${token}`);

  return {
    token,
    employeeId: meRes.body.data.id,
  };
}

describe('Phases 9 & 10 Integration: Manager Analytics, Employee Productivity, Audit Explorer & Hardening', () => {
  beforeEach(async () => {
    clearTestOutbox();
    await resetTestDatabase();
  });

  afterAll(async () => {
    await closeTestAdminDb();
    await sequelize.close();
  });

  it('aggregates manager workload, bottlenecks, time variance, employee productivity, and tenant-isolated audit logs', async () => {
    const ownerA = await setupOrgAndOwner('ana-a', 'owner@anaa.local');
    const ownerB = await setupOrgAndOwner('ana-b', 'owner@anab.local');

    const engDept = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ name: 'Engineering' });
    const finDept = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ name: 'Finance' });

    const manager = await inviteEmployee(
      ownerA.token,
      'mgr@anaa.local',
      'line_manager',
      'Eng Lead',
      engDept.body.data.id
    );
    const emp1 = await inviteEmployee(
      ownerA.token,
      'emp1@anaa.local',
      'employee',
      'Alice Dev',
      engDept.body.data.id
    );
    const emp2 = await inviteEmployee(
      ownerA.token,
      'emp2@anaa.local',
      'employee',
      'Bob Analyst',
      finDept.body.data.id
    );

    // Create completed task + overdue blocked task
    const task1Res = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${manager.token}`)
      .send({
        title: 'API Integration',
        assignedTo: emp1.employeeId,
        departmentId: engDept.body.data.id,
        estimatedMinutes: 120,
        priority: 'high',
        milestones: [{ title: 'Deliver', weight: 100 }],
      });
    const t1Id = task1Res.body.data.id;
    const m1Id = task1Res.body.data.milestones[0].id;

    await request(app).post(`/api/v1/tasks/${t1Id}/accept`).set('Authorization', `Bearer ${emp1.token}`).send({});
    await request(app).post(`/api/v1/tasks/${t1Id}/start`).set('Authorization', `Bearer ${emp1.token}`).send({});
    await request(app)
      .post(`/api/v1/tasks/${t1Id}/time-entries/manual`)
      .set('Authorization', `Bearer ${emp1.token}`)
      .send({
        startedAt: '2026-12-01T08:00:00.000Z',
        endedAt: '2026-12-01T09:30:00.000Z',
        isBillable: true,
      });
    await request(app)
      .post(`/api/v1/tasks/${t1Id}/milestones/${m1Id}/complete`)
      .set('Authorization', `Bearer ${emp1.token}`)
      .send({});
    const submitRes = await request(app).post(`/api/v1/tasks/${t1Id}/submit`).set('Authorization', `Bearer ${emp1.token}`).send({});
    expect(submitRes.status).toBe(200);
    const reviewRes = await request(app).post(`/api/v1/tasks/${t1Id}/review`).set('Authorization', `Bearer ${manager.token}`).send({});
    expect(reviewRes.status).toBe(200);
    const approveRes = await request(app).post(`/api/v1/tasks/${t1Id}/approve`).set('Authorization', `Bearer ${manager.token}`).send({});
    expect(approveRes.status).toBe(200);

    const task2Res = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${manager.token}`)
      .send({
        title: 'Overdue Audit Prep',
        assignedTo: emp1.employeeId,
        departmentId: engDept.body.data.id,
        dueDate: '2025-01-01T00:00:00.000Z',
        estimatedMinutes: 60,
        priority: 'urgent',
      });
    const t2Id = task2Res.body.data.id;

    // Blocking requirement targeting Finance dept
    await request(app)
      .post(`/api/v1/tasks/${t2Id}/requirements`)
      .set('Authorization', `Bearer ${emp1.token}`)
      .send({
        title: 'Need Q4 Ledger',
        requestType: 'department',
        targetDepartmentId: finDept.body.data.id,
        isBlocking: true,
      });

    // Org B task (must never appear in Org A reports or audit logs)
    await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${ownerB.token}`)
      .send({ title: 'Org B Isolated Task' });

    // 1. Employee cannot access manager analytics or audit explorer
    const empMgrRes = await request(app)
      .get('/api/v1/analytics/manager')
      .set('Authorization', `Bearer ${emp1.token}`);
    expect(empMgrRes.status).toBe(403);

    const empAuditRes = await request(app)
      .get('/api/v1/analytics/audit-logs')
      .set('Authorization', `Bearer ${emp1.token}`);
    expect(empAuditRes.status).toBe(403);

    // 2. Line manager lacks audit:read -> 403 on audit-logs, 200 on manager analytics
    const mgrAuditRes = await request(app)
      .get('/api/v1/analytics/audit-logs')
      .set('Authorization', `Bearer ${manager.token}`);
    expect(mgrAuditRes.status).toBe(403);

    const mgrAnalyticsRes = await request(app)
      .get('/api/v1/analytics/manager')
      .set('Authorization', `Bearer ${manager.token}`);
    expect(mgrAnalyticsRes.status).toBe(200);
    const mgrData = mgrAnalyticsRes.body.data;
    expect(mgrData.kpis.totalTasks).toBe(2);
    expect(mgrData.kpis.completedTasks).toBe(1);
    expect(mgrData.kpis.overdueTasks).toBe(1);
    expect(mgrData.kpis.blockedTasks).toBe(1);
    expect(mgrData.kpis.totalLoggedMinutes).toBe(90);
    expect(mgrData.kpis.totalEstimatedMinutes).toBe(180);
    expect(mgrData.dependencyHeatmap.some((d) => d.departmentId === finDept.body.data.id && d.pendingIncoming === 1)).toBe(true);
    expect(mgrData.workloadByEmployee.find((w) => w.employeeId === emp1.employeeId).loggedMinutes).toBe(90);

    // 3. Employee productivity report works for self and blocks reading another employee
    const empSelfProd = await request(app)
      .get('/api/v1/analytics/employee')
      .set('Authorization', `Bearer ${emp1.token}`);
    expect(empSelfProd.status).toBe(200);
    expect(empSelfProd.body.data.summary.assignedTotal).toBe(2);
    expect(empSelfProd.body.data.summary.completedCount).toBe(1);
    expect(empSelfProd.body.data.summary.loggedMinutes).toBe(90);
    expect(empSelfProd.body.data.summary.milestonesCompletedCount).toBe(1);

    const empOtherProd = await request(app)
      .get(`/api/v1/analytics/employee?employeeId=${emp2.employeeId}`)
      .set('Authorization', `Bearer ${emp1.token}`);
    expect(empOtherProd.status).toBe(403);

    // 4. Organization Owner inspects tenant-isolated audit logs + OpenAPI /api/docs.json works
    const ownerAuditRes = await request(app)
      .get('/api/v1/analytics/audit-logs?limit=20')
      .set('Authorization', `Bearer ${ownerA.token}`);
    expect(ownerAuditRes.status).toBe(200);
    expect(ownerAuditRes.body.data.length).toBeGreaterThan(0);
    expect(ownerAuditRes.body.data.every((a) => a.organizationId === ownerA.orgId)).toBe(true);

    const swaggerJsonRes = await request(app).get('/api/docs.json');
    expect(swaggerJsonRes.status).toBe(200);
    expect(swaggerJsonRes.body.openapi).toBe('3.0.3');
    expect(swaggerJsonRes.body.paths['/analytics/manager']).toBeTruthy();
  });
});
