import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { sequelize } from '../../src/database/models/index.js';
import { withTenantTransaction } from '../../src/database/rlsContext.js';
import { closeAllQueues, getQueue } from '../../src/queues/index.js';
import { QUEUE_NAMES } from '../../src/queues/queueNames.js';
import { clearTestOutbox, getTestOutbox } from '../../src/utils/mailer.js';
import {
  closeComparisonResultWorker,
  startComparisonResultWorker,
} from '../../src/workers/comparisonResultWorker.js';
import { closeTestAdminDb, resetTestDatabase } from '../setup/testDb.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');
const pythonExe = path.join(repoRoot, 'comparison-worker', '.venv', 'Scripts', 'python.exe');
const pythonWorkerDir = path.join(repoRoot, 'comparison-worker');

const app = createApp();

function makePngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcVal = zlib.crc32(Buffer.concat([typeBuf, data])) >>> 0;
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crcVal, 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function makeTestPng(width, height, bgRgb, box = null) {
  const stride = 1 + width * 3;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter type None
    for (let x = 0; x < width; x += 1) {
      const inBox =
        box && x >= box.x && x < box.x + box.w && y >= box.y && y < box.y + box.h;
      const [r, g, b] = inBox ? box.rgb : bgRgb;
      const idx = rowStart + 1 + x * 3;
      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB color type
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', zlib.deflateSync(raw)),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const PNG_REF = makeTestPng(64, 64, [245, 247, 250]);
const PNG_V1 = makeTestPng(64, 64, [245, 247, 250], { x: 8, y: 8, w: 20, h: 20, rgb: [30, 90, 220] });
const PNG_V2 = makeTestPng(64, 64, [245, 247, 250], { x: 32, y: 28, w: 22, h: 22, rgb: [16, 185, 129] });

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

async function waitForCondition(checkFn, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const val = await checkFn();
    if (val) return val;
    await new Promise((r) => setTimeout(r, 350));
  }
  throw new Error(`Condition not met within ${timeoutMs}ms`);
}

describe('Phase 6 Integration: Automatic Reference & Previous Comparisons + Python Worker Round-Trip', () => {
  beforeEach(async () => {
    clearTestOutbox();
    await resetTestDatabase();
    await getQueue(QUEUE_NAMES.FILE_COMPARISONS).obliterate({ force: true }).catch(() => {});
    await getQueue(QUEUE_NAMES.FILE_COMPARISON_RESULTS).obliterate({ force: true }).catch(() => {});
  });

  afterAll(async () => {
    await closeComparisonResultWorker();
    await closeAllQueues();
    await closeTestAdminDb();
    await sequelize.close();
  });

  it('triggers reference_vs_latest on first employee submission and adds previous_vs_latest on v2, processed end-to-end by Python worker', async () => {
    const owner = await setupOrgAndOwner('cmp-org', 'owner@cmp.local');
    const manager = await inviteEmployee(owner.token, 'mgr@cmp.local', 'line_manager', 'Line Manager');
    const assignee = await inviteEmployee(owner.token, 'emp@cmp.local', 'employee', 'Task Assignee');

    const taskRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${manager.token}`)
      .send({
        title: 'UI Banner Review',
        assignedTo: assignee.employeeId,
        visibility: 'private',
      });
    const taskId = taskRes.body.data.id;

    // 1. Manager uploads designated manager_reference image baseline
    const refRes = await uploadBufferViaApi(manager.token, taskId, {
      buffer: PNG_REF,
      filename: 'baseline.png',
      mimeType: 'image/png',
      title: 'Reference Design Spec',
      category: 'manager_reference',
    });
    expect(refRes.comparisonsTriggered).toEqual([]);
    const refVersionId = refRes.version.id;

    // 2. First employee submission triggers ONLY Comparison A (reference_vs_latest)
    const empV1 = await uploadBufferViaApi(assignee.token, taskId, {
      buffer: PNG_V1,
      filename: 'submission_v1.png',
      mimeType: 'image/png',
      title: 'Employee Banner Deliverable',
      category: 'employee_working',
    });
    expect(empV1.comparisonsTriggered).toHaveLength(1);
    expect(empV1.comparisonsTriggered[0].comparisonType).toBe('reference_vs_latest');
    expect(empV1.comparisonsTriggered[0].sourceVersionId).toBe(refVersionId);
    const workingFileId = empV1.taskFile.id;
    const empV1Id = empV1.version.id;

    // 3. Second employee submission triggers BOTH reference_vs_latest AND previous_vs_latest
    const empV2 = await uploadBufferViaApi(assignee.token, taskId, {
      buffer: PNG_V2,
      filename: 'submission_v2.png',
      mimeType: 'image/png',
      taskFileId: workingFileId,
      changeDescription: 'Tweaked color palette',
    });
    expect(empV2.comparisonsTriggered).toHaveLength(2);
    const types = empV2.comparisonsTriggered.map((c) => c.comparisonType).sort();
    expect(types).toEqual(['previous_vs_latest', 'reference_vs_latest']);
    const prevComp = empV2.comparisonsTriggered.find(
      (c) => c.comparisonType === 'previous_vs_latest'
    );
    expect(prevComp.sourceVersionId).toBe(empV1Id);

    // 4. Start Node result consumer & live Python comparison worker process to complete all 3 jobs
    startComparisonResultWorker();
    const pyProc = spawn(pythonExe, ['-u', '-m', 'src.worker'], {
      cwd: pythonWorkerDir,
      stdio: 'pipe',
    });
    let pyOutput = '';
    pyProc.stdout.on('data', (d) => {
      pyOutput += d.toString();
    });
    pyProc.stderr.on('data', (d) => {
      pyOutput += d.toString();
    });

    let lastObserved = [];
    try {
      const completedList = await waitForCondition(async () => {
        const res = await request(app)
          .get(`/api/v1/tasks/${taskId}/comparisons`)
          .set('Authorization', `Bearer ${manager.token}`);
        const items = res.body.data || [];
        lastObserved = items.map((c) => ({
          id: c.id,
          status: c.status,
          errorMessage: c.errorMessage,
          artifacts: c.artifacts?.length,
        }));
        return items.length === 3 && items.every((c) => c.status === 'completed') ? items : null;
      }, 25000).catch((err) => {
        throw new Error(
          `${err.message}\nLast comparisons: ${JSON.stringify(lastObserved)}\nPython worker output:\n${pyOutput}`
        );
      });

      const refComp = completedList.find(
        (c) =>
          c.comparisonType === 'reference_vs_latest' &&
          c.targetVersionId === empV2.version.id
      );
      expect(refComp.engineUsed).toBe('image');
      expect(refComp.modifiedCount).toBeGreaterThanOrEqual(1);
      expect(refComp.artifacts).toHaveLength(1);

      const detailRes = await request(app)
        .get(`/api/v1/tasks/${taskId}/comparisons/${refComp.id}`)
        .set('Authorization', `Bearer ${assignee.token}`);
      expect(detailRes.status).toBe(200);
      expect(detailRes.body.data.resultJson.changedPixels).toBeGreaterThan(0);

      const artifactId = refComp.artifacts[0].id;
      const dlRes = await request(app)
        .get(`/api/v1/tasks/${taskId}/comparisons/${refComp.id}/artifacts/${artifactId}/download`)
        .set('Authorization', `Bearer ${manager.token}`);
      expect(dlRes.status).toBe(200);
      const pngBytes = Buffer.from(await (await fetch(dlRes.body.data.downloadUrl)).arrayBuffer());
      expect(pngBytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);

      // Verify both employee and line manager received comparison notification emails
      const outbox = getTestOutbox();
      expect(outbox.some((m) => m.to === 'emp@cmp.local' && m.subject.includes('Comparison Completed'))).toBe(true);
      expect(outbox.some((m) => m.to === 'mgr@cmp.local' && m.subject.includes('Comparison Completed'))).toBe(true);
    } finally {
      pyProc.kill('SIGTERM');
    }
  }, 35000);

  it('enforces comparison permissions, manual triggers, task authorization, and cross-org RLS', async () => {
    const orgA = await setupOrgAndOwner('cmp-rls-a', 'a@cmprls.local');
    const orgB = await setupOrgAndOwner('cmp-rls-b', 'b@cmprls.local');
    const manager = await inviteEmployee(orgA.token, 'mgr@cmprls.local', 'line_manager', 'Mgr A');
    const empA = await inviteEmployee(orgA.token, 'emp@cmprls.local', 'employee', 'Emp A');
    const outsiderA = await inviteEmployee(orgA.token, 'other@cmprls.local', 'employee', 'Outsider A');

    const taskRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${manager.token}`)
      .send({
        title: 'Protected Text Spec',
        assignedTo: empA.employeeId,
        visibility: 'private',
      });
    const taskId = taskRes.body.data.id;

    const v1 = await uploadBufferViaApi(empA.token, taskId, {
      buffer: Buffer.from('line 1\nline 2\n'),
      filename: 'spec.txt',
      mimeType: 'text/plain',
      title: 'Text Deliverable',
      category: 'employee_working',
    });
    const v2 = await uploadBufferViaApi(empA.token, taskId, {
      buffer: Buffer.from('line 1\nline 2 modified\nline 3\n'),
      filename: 'spec.txt',
      mimeType: 'text/plain',
      taskFileId: v1.taskFile.id,
      changeDescription: 'Updated line 2',
    });

    // Employee lacks comparison:run permission -> 403
    const empTrigger = await request(app)
      .post(`/api/v1/tasks/${taskId}/comparisons`)
      .set('Authorization', `Bearer ${empA.token}`)
      .send({
        taskFileId: v1.taskFile.id,
        sourceVersionId: v1.version.id,
        targetVersionId: v2.version.id,
        comparisonType: 'custom',
      });
    expect(empTrigger.status).toBe(403);

    // Line manager can manually queue a custom comparison -> 201
    const mgrTrigger = await request(app)
      .post(`/api/v1/tasks/${taskId}/comparisons`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({
        taskFileId: v1.taskFile.id,
        sourceVersionId: v1.version.id,
        targetVersionId: v2.version.id,
        comparisonType: 'custom',
      });
    expect(mgrTrigger.status).toBe(201);
    const compId = mgrTrigger.body.data.id;

    // Outsider in same org blocked -> 403
    const outsiderRead = await request(app)
      .get(`/api/v1/tasks/${taskId}/comparisons`)
      .set('Authorization', `Bearer ${outsiderA.token}`);
    expect(outsiderRead.status).toBe(403);

    // Cross-organization HTTP returns 404 and Postgres RLS returns 0 rows
    const crossRead = await request(app)
      .get(`/api/v1/tasks/${taskId}/comparisons`)
      .set('Authorization', `Bearer ${orgB.token}`);
    expect(crossRead.status).toBe(404);

    await withTenantTransaction(orgB.orgId, async (transaction) => {
      const [rows] = await sequelize.query(
        'SELECT id FROM file_comparisons WHERE id = :compId',
        { replacements: { compId }, transaction }
      );
      expect(rows).toHaveLength(0);
    });
  });
});
