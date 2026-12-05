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
  const meRes = await request(app).get('/api/v1/employees/me').set('Authorization', `Bearer ${token}`);
  return {
    token,
    employeeId: meRes.body.data.id,
  };
}

describe('Phase 3 Integration: Task Lifecycle, Weighted Milestones, Assignment History & RLS', () => {
  beforeEach(async () => {
    clearTestOutbox();
    await resetTestDatabase();
  });

  afterAll(async () => {
    await closeTestAdminDb();
    await sequelize.close();
  });

  it('enforces milestone weights summing to 100, rejects direct progress tampering, and never auto-approves at 100%', async () => {
    const { token: ownerToken } = await setupOrgAndOwner('tasks-core', 'owner@tasks.local');
    const mgr = await inviteEmployee(ownerToken, 'mgr@tasks.local', 'line_manager', 'Line Manager');
    const emp = await inviteEmployee(ownerToken, 'emp@tasks.local', 'employee', 'Worker Emp');

    // Direct progress tampering rejected
    const tamperRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${mgr.token}`)
      .send({ title: 'Tampered Task', progress: 100 });
    expect(tamperRes.status).toBe(400);

    // Invalid milestone weight total (80) rejected
    const badWeightsRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${mgr.token}`)
      .send({
        title: 'Bad Weights Task',
        assignedTo: emp.employeeId,
        milestones: [
          { title: 'Step 1', weight: 30 },
          { title: 'Step 2', weight: 50 },
        ],
      });
    expect(badWeightsRes.status).toBe(400);
    expect(badWeightsRes.body.error.code).toBe('MILESTONE_WEIGHTS_MUST_EQUAL_100');

    // Create valid task with 20 + 30 + 50 = 100
    const createRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${mgr.token}`)
      .send({
        title: 'Quarterly Financial Audit',
        description: 'Prepare Q3 audit package',
        assignedTo: emp.employeeId,
        priority: 'high',
        milestones: [
          { title: 'Gather ledgers', weight: 20, sequence: 1 },
          { title: 'Reconcile accounts', weight: 30, sequence: 2 },
          { title: 'Draft final report', weight: 50, sequence: 3 },
        ],
      });
    expect(createRes.status).toBe(201);
    const task = createRes.body.data;
    expect(task.taskNumber).toBe('TSK-0001');
    expect(task.status).toBe('assigned');
    expect(task.progress).toBe(0);
    expect(task.assignmentHistory).toHaveLength(1);

    // Accept and Start task
    expect(
      (await request(app).post(`/api/v1/tasks/${task.id}/accept`).set('Authorization', `Bearer ${emp.token}`)).status
    ).toBe(200);
    expect(
      (await request(app).post(`/api/v1/tasks/${task.id}/start`).set('Authorization', `Bearer ${emp.token}`)).status
    ).toBe(200);

    // Complete 20% milestone -> progress 20
    const m1 = await request(app)
      .post(`/api/v1/tasks/${task.id}/milestones/${task.milestones[0].id}/complete`)
      .set('Authorization', `Bearer ${emp.token}`);
    expect(m1.status).toBe(200);
    expect(m1.body.data.progress).toBe(20);

    // Mark task blocked; unaffected milestone can still progress per Section 13!
    const blk = await request(app)
      .post(`/api/v1/tasks/${task.id}/block`)
      .set('Authorization', `Bearer ${emp.token}`);
    expect(blk.status).toBe(200);

    const m2 = await request(app)
      .post(`/api/v1/tasks/${task.id}/milestones/${task.milestones[1].id}/complete`)
      .set('Authorization', `Bearer ${emp.token}`);
    expect(m2.status).toBe(200);
    expect(m2.body.data.progress).toBe(50);

    // Unblock and complete final 50% milestone -> progress 100, status STILL in_progress (no auto-approve!)
    await request(app).post(`/api/v1/tasks/${task.id}/unblock`).set('Authorization', `Bearer ${emp.token}`);
    const m3 = await request(app)
      .post(`/api/v1/tasks/${task.id}/milestones/${task.milestones[2].id}/complete`)
      .set('Authorization', `Bearer ${emp.token}`);
    expect(m3.status).toBe(200);
    expect(m3.body.data.progress).toBe(100);
    expect(m3.body.data.taskStatus).toBe('in_progress');

    // Reopen milestone -> progress drops back to 80
    const reopen = await request(app)
      .post(`/api/v1/tasks/${task.id}/milestones/${task.milestones[0].id}/reopen`)
      .set('Authorization', `Bearer ${emp.token}`);
    expect(reopen.status).toBe(200);
    expect(reopen.body.data.progress).toBe(80);
  });

  it('validates strict task lifecycle transitions, revision loops, approvals, and assignment history', async () => {
    const { token: ownerToken } = await setupOrgAndOwner('tasks-flow', 'owner@flow.local');
    const mgr = await inviteEmployee(ownerToken, 'mgr@flow.local', 'line_manager', 'Manager Flow');
    const emp1 = await inviteEmployee(ownerToken, 'e1@flow.local', 'employee', 'Emp One');
    const emp2 = await inviteEmployee(ownerToken, 'e2@flow.local', 'employee', 'Emp Two');

    const createRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${mgr.token}`)
      .send({ title: 'API Spec Review', assignedTo: emp1.employeeId });
    const taskId = createRes.body.data.id;

    // Arbitrary transition assigned -> completed must fail
    const badJump = await request(app)
      .post(`/api/v1/tasks/${taskId}/approve`)
      .set('Authorization', `Bearer ${mgr.token}`);
    expect(badJump.status).toBe(400);
    expect(badJump.body.error.code).toBe('INVALID_TASK_TRANSITION');

    // Reassign to emp2 and record assignment history
    const reassign = await request(app)
      .post(`/api/v1/tasks/${taskId}/assign`)
      .set('Authorization', `Bearer ${mgr.token}`)
      .send({ assignedTo: emp2.employeeId, reason: 'Workload balancing' });
    expect(reassign.status).toBe(200);
    expect(reassign.body.data.assignmentHistory).toHaveLength(2);
    expect(reassign.body.data.assignmentHistory[0].reason).toBe('Workload balancing');

    // emp2 accepts -> starts -> submits
    await request(app).post(`/api/v1/tasks/${taskId}/accept`).set('Authorization', `Bearer ${emp2.token}`);
    await request(app).post(`/api/v1/tasks/${taskId}/start`).set('Authorization', `Bearer ${emp2.token}`);
    await request(app).post(`/api/v1/tasks/${taskId}/submit`).set('Authorization', `Bearer ${emp2.token}`);

    // Strictly enforce assigner-only approval/rejection: neither Owner nor another manager can approve/reject mgr's task
    const otherMgr = await inviteEmployee(
      ownerToken,
      'other-mgr@flow.local',
      'department_manager',
      'Other Manager'
    );
    const ownerReviewFail = await request(app)
      .post(`/api/v1/tasks/${taskId}/review`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(ownerReviewFail.status).toBe(403);
    expect(ownerReviewFail.body.error.code).toBe('NOT_TASK_ASSIGNER');

    const otherMgrRejectFail = await request(app)
      .post(`/api/v1/tasks/${taskId}/reject`)
      .set('Authorization', `Bearer ${otherMgr.token}`)
      .send({ comments: 'Unauthorized revision attempt' });
    expect(otherMgrRejectFail.status).toBe(403);
    expect(otherMgrRejectFail.body.error.code).toBe('NOT_TASK_ASSIGNER');

    const otherMgrApproveFail = await request(app)
      .post(`/api/v1/tasks/${taskId}/approve`)
      .set('Authorization', `Bearer ${otherMgr.token}`);
    expect(otherMgrApproveFail.status).toBe(403);
    expect(otherMgrApproveFail.body.error.code).toBe('NOT_TASK_ASSIGNER');

    // Manager moves to under_review -> requests revision -> emp2 restarts -> submits -> manager reviews & approves
    const review1 = await request(app).post(`/api/v1/tasks/${taskId}/review`).set('Authorization', `Bearer ${mgr.token}`);
    expect(review1.status).toBe(200);
    expect(review1.body.data.status).toBe('under_review');

    const ownerApproveUnderReviewFail = await request(app)
      .post(`/api/v1/tasks/${taskId}/approve`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(ownerApproveUnderReviewFail.status).toBe(403);
    expect(ownerApproveUnderReviewFail.body.error.code).toBe('NOT_TASK_ASSIGNER');

    const revReq = await request(app)
      .post(`/api/v1/tasks/${taskId}/reject`)
      .set('Authorization', `Bearer ${mgr.token}`)
      .send({ comments: 'Please add section 4 benchmarks' });
    expect(revReq.status).toBe(200);
    expect(revReq.body.data.status).toBe('revision_requested');

    await request(app).post(`/api/v1/tasks/${taskId}/start`).set('Authorization', `Bearer ${emp2.token}`);
    await request(app).post(`/api/v1/tasks/${taskId}/submit`).set('Authorization', `Bearer ${emp2.token}`);
    await request(app).post(`/api/v1/tasks/${taskId}/review`).set('Authorization', `Bearer ${mgr.token}`);

    const approve = await request(app)
      .post(`/api/v1/tasks/${taskId}/approve`)
      .set('Authorization', `Bearer ${mgr.token}`)
      .send({ comments: 'Looks solid, approved!' });
    expect(approve.status).toBe(200);
    expect(approve.body.data.status).toBe('completed');
    expect(approve.body.data.completedAt).toBeTruthy();
    expect(approve.body.data.approvals).toHaveLength(2);

    // Self-approval check: manager cannot approve a task assigned to themselves
    const selfTask = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ title: 'Self Assigned Task', assignedTo: mgr.employeeId });
    const selfId = selfTask.body.data.id;
    await request(app).post(`/api/v1/tasks/${selfId}/accept`).set('Authorization', `Bearer ${mgr.token}`);
    await request(app).post(`/api/v1/tasks/${selfId}/start`).set('Authorization', `Bearer ${mgr.token}`);
    await request(app).post(`/api/v1/tasks/${selfId}/submit`).set('Authorization', `Bearer ${mgr.token}`);
    await request(app).post(`/api/v1/tasks/${selfId}/review`).set('Authorization', `Bearer ${mgr.token}`);

    const selfApproveFail = await request(app)
      .post(`/api/v1/tasks/${selfId}/approve`)
      .set('Authorization', `Bearer ${mgr.token}`);
    expect(selfApproveFail.status).toBe(403);
  });

  it('restricts private employee task visibility and enforces cross-organization RLS isolation', async () => {
    const orgA = await setupOrgAndOwner('tasks-org-a', 'a@torg.local');
    const orgB = await setupOrgAndOwner('tasks-org-b', 'b@torg.local');

    const emp1 = await inviteEmployee(orgA.token, 'emp1@torg.local', 'employee', 'Emp One');
    const emp2 = await inviteEmployee(orgA.token, 'emp2@torg.local', 'employee', 'Emp Two');

    const privateTask = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${orgA.token}`)
      .send({ title: 'Confidential Task', assignedTo: emp1.employeeId, visibility: 'private' });
    const privateTaskId = privateTask.body.data.id;

    // Emp Two cannot see Emp One's private task
    const listForEmp2 = await request(app).get('/api/v1/tasks').set('Authorization', `Bearer ${emp2.token}`);
    expect(listForEmp2.status).toBe(200);
    expect(listForEmp2.body.data).toHaveLength(0);

    const detailForEmp2 = await request(app)
      .get(`/api/v1/tasks/${privateTaskId}`)
      .set('Authorization', `Bearer ${emp2.token}`);
    expect(detailForEmp2.status).toBe(403);

    // Org B cannot access Org A task via API or PostgreSQL RLS
    const crossOrgGet = await request(app)
      .get(`/api/v1/tasks/${privateTaskId}`)
      .set('Authorization', `Bearer ${orgB.token}`);
    expect(crossOrgGet.status).toBe(404);

    await withTenantTransaction(orgB.orgId, async (transaction) => {
      const [rows] = await sequelize.query('SELECT id FROM tasks WHERE id = :taskId', {
        replacements: { taskId: privateTaskId },
        transaction,
      });
      expect(rows).toHaveLength(0);
    });
  });
});
