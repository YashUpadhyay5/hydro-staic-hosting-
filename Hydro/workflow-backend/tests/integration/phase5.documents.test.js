import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { sequelize } from '../../src/database/models/index.js';
import { withTenantTransaction } from '../../src/database/rlsContext.js';
import { clearTestOutbox, getTestOutbox } from '../../src/utils/mailer.js';
import { processMalwareScanJob } from '../../src/workers/malwareScanWorker.js';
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

  if (!initRes.ok) {
    return { initRes, putRes: null, confirmRes: null, sha256 };
  }

  const putRes = await fetch(initRes.body.data.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': mimeType },
    body: buffer,
  });

  const confirmRes = await request(app)
    .post(`/api/v1/tasks/${taskId}/files/confirm-upload`)
    .set('Authorization', `Bearer ${token}`)
    .send({
      ...confirmFields,
      storageKey: initRes.body.data.storageKey,
      filename,
      mimeType,
      expectedSha256: confirmFields.expectedSha256 ?? sha256,
    });

  return { initRes, putRes, confirmRes, sha256 };
}

describe('Phase 5 Integration: Document Versioning, Reference Designation, Immutability & Malware Security', () => {
  beforeEach(async () => {
    clearTestOutbox();
    await resetTestDatabase();
  });

  afterAll(async () => {
    await closeTestAdminDb();
    await sequelize.close();
  });

  it('creates immutable sequential file versions, enforces manager reference designation, and blocks DB tampering', async () => {
    const owner = await setupOrgAndOwner('doc-org', 'owner@doc.local');
    const manager = await inviteEmployee(owner.token, 'mgr@doc.local', 'line_manager', 'Line Manager');
    const assignee = await inviteEmployee(owner.token, 'emp@doc.local', 'employee', 'Task Assignee');

    const taskRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${manager.token}`)
      .send({
        title: 'Quarterly Financial Model',
        assignedTo: assignee.employeeId,
        visibility: 'private',
      });
    expect(taskRes.status).toBe(201);
    const taskId = taskRes.body.data.id;

    // 1. Manager creates a manager_reference document -> auto-designates v1 as reference
    const refBuf = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');
    const refUpload = await uploadBufferViaApi(manager.token, taskId, {
      buffer: refBuf,
      filename: 'template-spec.pdf',
      mimeType: 'application/pdf',
      title: 'Financial Spec Reference',
      category: 'manager_reference',
      changeDescription: 'Initial specification PDF',
    });
    expect(refUpload.initRes.status).toBe(200);
    expect(refUpload.putRes.ok).toBe(true);
    expect(refUpload.confirmRes.status).toBe(201);
    expect(refUpload.confirmRes.body.data.version.versionNumber).toBe(1);
    expect(refUpload.confirmRes.body.data.taskFile.referenceVersionId).toBe(
      refUpload.confirmRes.body.data.version.id
    );

    // 2. Employee cannot create a manager_reference document (403)
    const empForbiddenRefCreate = await request(app)
      .post(`/api/v1/tasks/${taskId}/files/initiate-upload`)
      .set('Authorization', `Bearer ${assignee.token}`)
      .send({
        title: 'Unauthorized Ref',
        category: 'manager_reference',
        filename: 'unauth.txt',
        mimeType: 'text/plain',
        fileSize: 20,
      });
    expect(empForbiddenRefCreate.status).toBe(403);

    // 3. Employee uploads v1 of employee_working document, then appends v2
    const v1Buf = Buffer.from('row,amount\nrevenue,100\n');
    const v1Upload = await uploadBufferViaApi(assignee.token, taskId, {
      buffer: v1Buf,
      filename: 'draft.csv',
      mimeType: 'text/csv',
      title: 'Budget Calculations',
      category: 'employee_working',
      changeDescription: 'First employee draft',
    });
    expect(v1Upload.confirmRes.status).toBe(201);
    const workingFileId = v1Upload.confirmRes.body.data.taskFile.id;
    const v1Id = v1Upload.confirmRes.body.data.version.id;

    const v2Buf = Buffer.from('row,amount\nrevenue,125\ncost,40\n');
    const v2Upload = await uploadBufferViaApi(assignee.token, taskId, {
      buffer: v2Buf,
      filename: 'draft-updated.csv',
      mimeType: 'text/csv',
      taskFileId: workingFileId,
      changeDescription: 'Added cost line item',
    });
    expect(v2Upload.confirmRes.status).toBe(201);
    const v2Id = v2Upload.confirmRes.body.data.version.id;
    expect(v2Upload.confirmRes.body.data.version.versionNumber).toBe(2);

    // Version history contains both v2 and v1 intact
    const historyRes = await request(app)
      .get(`/api/v1/tasks/${taskId}/files/${workingFileId}/versions`)
      .set('Authorization', `Bearer ${manager.token}`);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.data.versionCount).toBe(2);
    expect(historyRes.body.data.versions.map((v) => v.versionNumber)).toEqual([2, 1]);
    expect(historyRes.body.data.versions[1].sha256Hash).toBe(v1Upload.sha256);

    // 4. Employee cannot designate reference version (403); manager can (200)
    const empDesignate = await request(app)
      .post(`/api/v1/tasks/${taskId}/files/${workingFileId}/reference`)
      .set('Authorization', `Bearer ${assignee.token}`)
      .send({ versionId: v1Id });
    expect(empDesignate.status).toBe(403);

    const mgrDesignate = await request(app)
      .post(`/api/v1/tasks/${taskId}/files/${workingFileId}/reference`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ versionId: v2Id });
    expect(mgrDesignate.status).toBe(200);
    expect(mgrDesignate.body.data.referenceVersionId).toBe(v2Id);

    // 5. Postgres immutability trigger blocks UPDATE and DELETE on clean historical versions
    await expect(
      withTenantTransaction(owner.orgId, async (transaction) => {
        await sequelize.query(
          `UPDATE file_versions SET sha256_hash = :tampered WHERE id = :id`,
          {
            replacements: { tampered: 'a'.repeat(64), id: v1Id },
            transaction,
          }
        );
      })
    ).rejects.toThrow(/immutable/i);

    await expect(
      withTenantTransaction(owner.orgId, async (transaction) => {
        await sequelize.query(`DELETE FROM file_versions WHERE id = :id`, {
          replacements: { id: v1Id },
          transaction,
        });
      })
    ).rejects.toThrow(/immutable/i);
  });

  it('supports async BullMQ malware worker transition from pending -> clean and blocks unverified/infected downloads', async () => {
    const owner = await setupOrgAndOwner('scan-org', 'owner@scan.local');
    const assignee = await inviteEmployee(owner.token, 'emp@scan.local', 'employee', 'Worker Emp');

    const taskRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Scan Pipeline Check', assignedTo: assignee.employeeId });
    const taskId = taskRes.body.data.id;

    // 1. Async scan path creates pending version; download & reference designation blocked until clean
    const asyncBuf = Buffer.from('Clean markdown deliverable\n# Heading\n');
    const asyncUpload = await uploadBufferViaApi(assignee.token, taskId, {
      buffer: asyncBuf,
      filename: 'notes.md',
      mimeType: 'text/markdown',
      title: 'Markdown Notes',
      category: 'final_submission',
      asyncScan: true,
    });
    expect(asyncUpload.confirmRes.status).toBe(201);
    const asyncFileId = asyncUpload.confirmRes.body.data.taskFile.id;
    const asyncVerId = asyncUpload.confirmRes.body.data.version.id;
    expect(asyncUpload.confirmRes.body.data.version.scanStatus).toBe('pending');
    expect(asyncUpload.confirmRes.body.data.queuedForMalwareScan).toBe(true);

    const pendingDl = await request(app)
      .get(`/api/v1/tasks/${taskId}/files/${asyncFileId}/versions/${asyncVerId}/download`)
      .set('Authorization', `Bearer ${assignee.token}`);
    expect(pendingDl.status).toBe(400);
    expect(pendingDl.body.error.code).toBe('FILE_SCAN_PENDING');

    const pendingRef = await request(app)
      .post(`/api/v1/tasks/${taskId}/files/${asyncFileId}/reference`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ versionId: asyncVerId });
    expect(pendingRef.status).toBe(400);
    expect(pendingRef.body.error.code).toBe('FILE_NOT_SCANNED_CLEAN');

    // Run worker handler directly -> trigger permits pending -> clean transition
    await processMalwareScanJob({
      organizationId: owner.orgId,
      taskId,
      taskFileId: asyncFileId,
      fileVersionId: asyncVerId,
      storageKey: asyncUpload.initRes.body.data.storageKey,
    });

    const cleanDl = await request(app)
      .get(`/api/v1/tasks/${taskId}/files/${asyncFileId}/versions/${asyncVerId}/download`)
      .set('Authorization', `Bearer ${assignee.token}`);
    expect(cleanDl.status).toBe(200);
    const downloadedBytes = Buffer.from(
      await (await fetch(cleanDl.body.data.downloadUrl)).arrayBuffer()
    );
    expect(downloadedBytes.equals(asyncBuf)).toBe(true);

    // 2. Executable magic-byte spoof (.exe bytes disguised as .pdf) rejected
    const fakePdf = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]);
    const spoofRes = await uploadBufferViaApi(assignee.token, taskId, {
      buffer: fakePdf,
      filename: 'payload.pdf',
      mimeType: 'application/pdf',
      title: 'Spoofed Binary',
      category: 'supporting',
    });
    expect(spoofRes.confirmRes.status).toBe(400);
    expect(spoofRes.confirmRes.body.error.code).toBe('BLOCKED_FILE_TYPE');

    // 3. EICAR virus signature rejected with MALWARE_DETECTED
    const eicar = Buffer.from(
      'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'
    );
    const eicarRes = await uploadBufferViaApi(assignee.token, taskId, {
      buffer: eicar,
      filename: 'virus.txt',
      mimeType: 'text/plain',
      title: 'EICAR File',
      category: 'supporting',
    });
    expect(eicarRes.confirmRes.status).toBe(400);
    expect(eicarRes.confirmRes.body.error.code).toBe('MALWARE_DETECTED');

    // 4. SHA-256 mismatch rejected
    const goodTxt = Buffer.from('valid plain text content');
    const badShaRes = await uploadBufferViaApi(assignee.token, taskId, {
      buffer: goodTxt,
      filename: 'valid.txt',
      mimeType: 'text/plain',
      title: 'Hash Test',
      category: 'supporting',
      expectedSha256: '0'.repeat(64),
    });
    expect(badShaRes.confirmRes.status).toBe(400);
    expect(badShaRes.confirmRes.body.error.code).toBe('CHECKSUM_MISMATCH');
  });

  it('enforces task access authorization and cross-organization RLS isolation on documents', async () => {
    const orgA = await setupOrgAndOwner('doc-rls-a', 'a@docrls.local');
    const orgB = await setupOrgAndOwner('doc-rls-b', 'b@docrls.local');
    const empA = await inviteEmployee(orgA.token, 'emp@docrls.local', 'employee', 'Emp A');
    const outsiderA = await inviteEmployee(orgA.token, 'other@docrls.local', 'employee', 'Outsider A');

    const taskA = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${orgA.token}`)
      .send({
        title: 'Confidential Strategy',
        assignedTo: empA.employeeId,
        visibility: 'private',
      });
    const taskAId = taskA.body.data.id;

    const uploadRes = await uploadBufferViaApi(empA.token, taskAId, {
      buffer: Buffer.from('Secret Org A roadmap\n'),
      filename: 'roadmap.txt',
      mimeType: 'text/plain',
      title: 'Strategy Draft',
      category: 'employee_working',
    });
    expect(uploadRes.confirmRes.status).toBe(201);
    const fileId = uploadRes.confirmRes.body.data.taskFile.id;
    const versionId = uploadRes.confirmRes.body.data.version.id;

    // Non-assigned same-org employee blocked from listing or downloading private task files
    const outsiderList = await request(app)
      .get(`/api/v1/tasks/${taskAId}/files`)
      .set('Authorization', `Bearer ${outsiderA.token}`);
    expect(outsiderList.status).toBe(403);

    const outsiderDl = await request(app)
      .get(`/api/v1/tasks/${taskAId}/files/${fileId}/versions/${versionId}/download`)
      .set('Authorization', `Bearer ${outsiderA.token}`);
    expect(outsiderDl.status).toBe(403);

    // Cross-organization HTTP and DB RLS checks return 404 and 0 rows
    const crossList = await request(app)
      .get(`/api/v1/tasks/${taskAId}/files`)
      .set('Authorization', `Bearer ${orgB.token}`);
    expect(crossList.status).toBe(404);

    await withTenantTransaction(orgB.orgId, async (transaction) => {
      const [fileRows] = await sequelize.query(
        'SELECT id FROM task_files WHERE id = :fileId',
        { replacements: { fileId }, transaction }
      );
      const [verRows] = await sequelize.query(
        'SELECT id FROM file_versions WHERE id = :versionId',
        { replacements: { versionId }, transaction }
      );
      expect(fileRows).toHaveLength(0);
      expect(verRows).toHaveLength(0);
    });
  });
});
