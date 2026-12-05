import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { sequelize } from '../../src/database/models/index.js';
import { withTenantTransaction } from '../../src/database/rlsContext.js';
import { computeUnionIntervalMinutes } from '../../src/modules/time-tracking/timeTracking.service.js';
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

describe('Phase 7 Integration: Work Timers, Overlaps, Manager Audit Corrections, Waiting Periods & RLS', () => {
  beforeEach(async () => {
    clearTestOutbox();
    await resetTestDatabase();
  });

  afterAll(async () => {
    await closeTestAdminDb();
    await sequelize.close();
  });

  it('merges overlapping waiting intervals accurately without double-counting', () => {
    const mins = computeUnionIntervalMinutes(
      [
        {
          started_at: new Date('2026-12-01T10:00:00Z'),
          ended_at: new Date('2026-12-01T11:00:00Z'),
        },
        {
          started_at: new Date('2026-12-01T10:30:00Z'),
          ended_at: new Date('2026-12-01T11:30:00Z'),
        },
        {
          started_at: new Date('2026-12-01T12:00:00Z'),
          ended_at: new Date('2026-12-01T12:20:00Z'),
        },
      ],
      new Date('2026-12-01T12:30:00Z')
    );
    expect(mins).toBe(110); // [10:00..11:30]=90 + [12:00..12:20]=20
  });

  it('manages timer start/stop, overlap enforcement, settings override, and audited manager corrections', async () => {
    const owner = await setupOrgAndOwner('time-org', 'owner@time.local');
    const manager = await inviteEmployee(owner.token, 'mgr@time.local', 'line_manager', 'Line Mgr');
    const emp = await inviteEmployee(owner.token, 'emp@time.local', 'employee', 'Worker Emp');

    const t1 = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${manager.token}`)
      .send({
        title: 'Build Compliance Report',
        assignedTo: emp.employeeId,
        estimatedMinutes: 60,
        visibility: 'private',
      });
    const t2 = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${manager.token}`)
      .send({
        title: 'Secondary Task',
        assignedTo: emp.employeeId,
        estimatedMinutes: 30,
      });
    const task1Id = t1.body.data.id;
    const task2Id = t2.body.data.id;

    // 1. Start work timer on Task 1
    const start1 = await request(app)
      .post(`/api/v1/tasks/${task1Id}/time-entries/timer/start`)
      .set('Authorization', `Bearer ${emp.token}`)
      .send({ notes: 'Drafting metrics', isBillable: true });
    expect(start1.status).toBe(201);
    expect(start1.body.data.status).toBe('running');
    const timer1Id = start1.body.data.id;

    const activeRes = await request(app)
      .get('/api/v1/time-entries/active')
      .set('Authorization', `Bearer ${emp.token}`);
    expect(activeRes.status).toBe(200);
    expect(activeRes.body.data).toHaveLength(1);
    expect(activeRes.body.data[0].id).toBe(timer1Id);

    // 2. Concurrent timer on Task 2 blocked when allow_overlapping_time_entries=false
    const concurrentStart = await request(app)
      .post(`/api/v1/tasks/${task2Id}/time-entries/timer/start`)
      .set('Authorization', `Bearer ${emp.token}`)
      .send({});
    expect(concurrentStart.status).toBe(409);
    expect(concurrentStart.body.error.code).toBe('ACTIVE_TIMER_EXISTS');

    // Stop timer 1
    const stop1 = await request(app)
      .post(`/api/v1/tasks/${task1Id}/time-entries/${timer1Id}/stop`)
      .set('Authorization', `Bearer ${emp.token}`)
      .send({ notes: 'Finished draft section' });
    expect(stop1.status).toBe(200);
    expect(stop1.body.data.status).toBe('stopped');
    expect(stop1.body.data.durationMinutes).toBeGreaterThanOrEqual(1);

    // 3. Log manual time entry & verify overlap rejection
    const manual1 = await request(app)
      .post(`/api/v1/tasks/${task1Id}/time-entries/manual`)
      .set('Authorization', `Bearer ${emp.token}`)
      .send({
        startedAt: '2026-12-01T08:00:00.000Z',
        endedAt: '2026-12-01T09:00:00.000Z',
        notes: 'Offline spreadsheet prep',
        isBillable: true,
      });
    expect(manual1.status).toBe(201);
    expect(manual1.body.data.durationMinutes).toBe(60);
    const manualEntryId = manual1.body.data.id;

    const overlapManual = await request(app)
      .post(`/api/v1/tasks/${task2Id}/time-entries/manual`)
      .set('Authorization', `Bearer ${emp.token}`)
      .send({
        startedAt: '2026-12-01T08:30:00.000Z',
        endedAt: '2026-12-01T09:30:00.000Z',
      });
    expect(overlapManual.status).toBe(409);
    expect(overlapManual.body.error.code).toBe('TIME_ENTRY_OVERLAP');

    // Owner enables allow_overlapping_time_entries -> overlap now permitted
    const settingsRes = await request(app)
      .patch('/api/v1/organizations/current/settings')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ allowOverlappingTimeEntries: true });
    expect(settingsRes.status).toBe(200);

    const overlapAllowed = await request(app)
      .post(`/api/v1/tasks/${task2Id}/time-entries/manual`)
      .set('Authorization', `Bearer ${emp.token}`)
      .send({
        startedAt: '2026-12-01T08:30:00.000Z',
        endedAt: '2026-12-01T09:00:00.000Z',
      });
    expect(overlapAllowed.status).toBe(201);

    // 4. Employee cannot correct time entries (403); manager corrects with mandatory reason + audit trail
    const empCorrect = await request(app)
      .patch(`/api/v1/tasks/${task1Id}/time-entries/${manualEntryId}`)
      .set('Authorization', `Bearer ${emp.token}`)
      .send({
        endedAt: '2026-12-01T09:30:00.000Z',
        reason: 'Self edit',
      });
    expect(empCorrect.status).toBe(403);

    const mgrCorrect = await request(app)
      .patch(`/api/v1/tasks/${task1Id}/time-entries/${manualEntryId}`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({
        endedAt: '2026-12-01T09:30:00.000Z',
        reason: 'Adjusted for verified validation review',
      });
    expect(mgrCorrect.status).toBe(200);
    expect(mgrCorrect.body.data.status).toBe('corrected');
    expect(mgrCorrect.body.data.durationMinutes).toBe(90);
    expect(mgrCorrect.body.data.audits).toHaveLength(1);
    expect(mgrCorrect.body.data.audits[0].previousDurationMinutes).toBe(60);
    expect(mgrCorrect.body.data.audits[0].newDurationMinutes).toBe(90);
    expect(mgrCorrect.body.data.audits[0].reason).toBe('Adjusted for verified validation review');

    // 5. Waiting period start/end + overview metrics
    const startWait = await request(app)
      .post(`/api/v1/tasks/${task1Id}/time-entries/waiting-periods`)
      .set('Authorization', `Bearer ${emp.token}`)
      .send({ reason: 'Awaiting external auditor sign-off' });
    expect(startWait.status).toBe(201);
    const waitingId = startWait.body.data.id;

    const endWait = await request(app)
      .post(`/api/v1/tasks/${task1Id}/time-entries/waiting-periods/${waitingId}/end`)
      .set('Authorization', `Bearer ${emp.token}`)
      .send({});
    expect(endWait.status).toBe(200);
    expect(endWait.body.data.isActive).toBe(false);

    const overview = await request(app)
      .get(`/api/v1/tasks/${task1Id}/time-entries`)
      .set('Authorization', `Bearer ${manager.token}`);
    expect(overview.status).toBe(200);
    expect(overview.body.data.summary.estimatedMinutes).toBe(60);
    expect(overview.body.data.summary.totalActiveMinutes).toBe(90 + stop1.body.data.durationMinutes);
    expect(overview.body.data.waitingPeriods).toHaveLength(1);
  });

  it('enforces task access authorization and cross-organization RLS on time entries and audits', async () => {
    const orgA = await setupOrgAndOwner('time-rls-a', 'a@timerls.local');
    const orgB = await setupOrgAndOwner('time-rls-b', 'b@timerls.local');
    const empA = await inviteEmployee(orgA.token, 'emp@timerls.local', 'employee', 'Emp A');
    const outsiderA = await inviteEmployee(orgA.token, 'other@timerls.local', 'employee', 'Outsider A');

    const taskA = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${orgA.token}`)
      .send({ title: 'Confidential Timed Task', assignedTo: empA.employeeId, visibility: 'private' });
    const taskId = taskA.body.data.id;

    const entryRes = await request(app)
      .post(`/api/v1/tasks/${taskId}/time-entries/manual`)
      .set('Authorization', `Bearer ${empA.token}`)
      .send({
        startedAt: '2026-12-01T10:00:00.000Z',
        endedAt: '2026-12-01T10:45:00.000Z',
      });
    expect(entryRes.status).toBe(201);
    const entryId = entryRes.body.data.id;

    const corrRes = await request(app)
      .patch(`/api/v1/tasks/${taskId}/time-entries/${entryId}`)
      .set('Authorization', `Bearer ${orgA.token}`)
      .send({
        endedAt: '2026-12-01T11:00:00.000Z',
        reason: 'Owner audit adjustment',
      });
    expect(corrRes.status).toBe(200);
    const auditId = corrRes.body.data.audits[0].id;

    // Non-assigned same-org employee cannot view or log time -> 403
    const outsiderGet = await request(app)
      .get(`/api/v1/tasks/${taskId}/time-entries`)
      .set('Authorization', `Bearer ${outsiderA.token}`);
    expect(outsiderGet.status).toBe(403);

    // Cross-org HTTP 404 & RLS returns 0 rows
    const crossGet = await request(app)
      .get(`/api/v1/tasks/${taskId}/time-entries`)
      .set('Authorization', `Bearer ${orgB.token}`);
    expect(crossGet.status).toBe(404);

    await withTenantTransaction(orgB.orgId, async (transaction) => {
      const [entries] = await sequelize.query(
        'SELECT id FROM task_time_entries WHERE id = :entryId',
        { replacements: { entryId }, transaction }
      );
      const [audits] = await sequelize.query(
        'SELECT id FROM task_time_entry_audits WHERE id = :auditId',
        { replacements: { auditId }, transaction }
      );
      expect(entries).toHaveLength(0);
      expect(audits).toHaveLength(0);
    });
  });
});
