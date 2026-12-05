import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { sequelize } from '../../src/database/models/index.js';
import { withTenantTransaction } from '../../src/database/rlsContext.js';
import { clearTestOutbox, getTestOutbox } from '../../src/utils/mailer.js';
import { closeTestAdminDb, resetTestDatabase } from '../setup/testDb.js';

const app = createApp();

function extractTokenFromEmail(emailText) {
  const match = emailText.match(/token=([a-f0-9]+)/i);
  return match ? match[1] : null;
}

function extractCookies(setCookieHeaders = []) {
  const map = {};
  for (const raw of setCookieHeaders) {
    const [pair] = raw.split(';');
    const idx = pair.indexOf('=');
    if (idx > 0) {
      map[pair.slice(0, idx).trim()] = pair.slice(idx + 1).trim();
    }
  }
  return map;
}

function buildCookieHeader(cookieMap) {
  return Object.entries(cookieMap)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

async function registerAndVerifyOrg({
  organizationName,
  slug,
  organizationEmail,
  ownerName,
  ownerEmail,
  password = 'Password123!',
}) {
  const regRes = await request(app).post('/api/v1/auth/register-organization').send({
    organizationName,
    slug,
    organizationEmail,
    ownerName,
    ownerEmail,
    password,
  });
  expect(regRes.status).toBe(201);

  const outbox = getTestOutbox();
  const verificationMail = [...outbox].reverse().find((m) => m.to === ownerEmail.toLowerCase());
  expect(verificationMail).toBeTruthy();
  const token = extractTokenFromEmail(verificationMail.text);
  expect(token).toBeTruthy();

  const verifyRes = await request(app).post('/api/v1/auth/verify-email').send({ token });
  expect(verifyRes.status).toBe(200);
  expect(verifyRes.body.data.verified).toBe(true);

  return {
    org: regRes.body.data.organization,
    user: verifyRes.body.data.user,
    verificationToken: token,
  };
}

describe('Phase 1 Integration: Org Registration, Auth, Refresh Rotation, Invitations & RLS Isolation', () => {
  beforeEach(async () => {
    clearTestOutbox();
    await resetTestDatabase();
  });

  afterAll(async () => {
    await closeTestAdminDb();
    await sequelize.close();
  });

  it('registers an organization, blocks unverified login, verifies email, and logs in', async () => {
    const regRes = await request(app).post('/api/v1/auth/register-organization').send({
      organizationName: 'Acme Corp',
      slug: 'acme-corp',
      organizationEmail: 'contact@acme.local',
      ownerName: 'Alice Owner',
      ownerEmail: 'Alice@acme.local',
      password: 'Password123!',
    });

    expect(regRes.status).toBe(201);
    expect(regRes.body.data.emailVerificationRequired).toBe(true);
    expect(regRes.body.data.organization.slug).toBe('acme-corp');
    expect(regRes.body.data.user.email).toBe('alice@acme.local');

    // Login must be blocked before email verification
    const blockedLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'alice@acme.local',
      password: 'Password123!',
    });
    expect(blockedLogin.status).toBe(403);
    expect(blockedLogin.body.error.code).toBe('EMAIL_NOT_VERIFIED');

    // Verify email using token from test outbox
    const emailMsg = getTestOutbox().find((m) => m.to === 'alice@acme.local');
    const token = extractTokenFromEmail(emailMsg.text);
    const verifyRes = await request(app).post('/api/v1/auth/verify-email').send({ token });
    expect(verifyRes.status).toBe(200);

    // Token cannot be reused
    const reuseVerify = await request(app).post('/api/v1/auth/verify-email').send({ token });
    expect(reuseVerify.status).toBe(400);

    // Login succeeds after verification
    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: 'alice@acme.local',
      password: 'Password123!',
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.accessToken).toBeTruthy();
    expect(loginRes.body.data.activeOrganization.role).toBe('organization_owner');
    const cookies = extractCookies(loginRes.headers['set-cookie']);
    expect(cookies.wm_refresh_token).toBeTruthy();
    expect(cookies.wm_csrf).toBeTruthy();
  });

  it('enforces CSRF on refresh/logout, rotates refresh tokens, and revokes family on token reuse', async () => {
    await registerAndVerifyOrg({
      organizationName: 'Security Labs',
      slug: 'security-labs',
      organizationEmail: 'sec@labs.local',
      ownerName: 'Bob Owner',
      ownerEmail: 'bob@labs.local',
    });

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: 'bob@labs.local',
      password: 'Password123!',
    });
    expect(loginRes.status).toBe(200);

    const cookies1 = extractCookies(loginRes.headers['set-cookie']);
    const originalAccessToken = loginRes.body.data.accessToken;

    // Missing CSRF header must be rejected
    const csrfFail = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', buildCookieHeader(cookies1));
    expect(csrfFail.status).toBe(403);
    expect(csrfFail.body.error.code).toBe('CSRF_INVALID');

    // Valid refresh rotates refresh token
    const refresh1 = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', buildCookieHeader(cookies1))
      .set('X-CSRF-Token', cookies1.wm_csrf);
    expect(refresh1.status).toBe(200);
    const cookies2 = extractCookies(refresh1.headers['set-cookie']);
    expect(cookies2.wm_refresh_token).toBeTruthy();
    expect(cookies2.wm_refresh_token).not.toBe(cookies1.wm_refresh_token);

    // Wait: reuse of ALREADY ROTATED cookies1.wm_refresh_token must detect theft & revoke entire family!
    const reuseAttempt = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', buildCookieHeader({ wm_refresh_token: cookies1.wm_refresh_token, wm_csrf: cookies2.wm_csrf }))
      .set('X-CSRF-Token', cookies2.wm_csrf);
    expect(reuseAttempt.status).toBe(401);
    expect(reuseAttempt.body.error.code).toBe('TOKEN_REUSE_DETECTED');

    // Even the legitimate newer token (cookies2) in the compromised family is now revoked!
    const familyRevoked = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', buildCookieHeader(cookies2))
      .set('X-CSRF-Token', cookies2.wm_csrf);
    expect(familyRevoked.status).toBe(401);

    // And the access token from that revoked session is immediately rejected
    const meAttempt = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${refresh1.body.data.accessToken}`);
    expect(meAttempt.status).toBe(401);

    // Original access token session was also rotated/revoked
    const oldMeAttempt = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${originalAccessToken}`);
    expect(oldMeAttempt.status).toBe(401);
  });

  it('handles password reset and revokes all active sessions', async () => {
    await registerAndVerifyOrg({
      organizationName: 'Reset Org',
      slug: 'reset-org',
      organizationEmail: 'reset@org.local',
      ownerName: 'Carol Admin',
      ownerEmail: 'carol@org.local',
    });

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: 'carol@org.local',
      password: 'Password123!',
    });
    const activeToken = loginRes.body.data.accessToken;

    const forgotRes = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'carol@org.local' });
    expect(forgotRes.status).toBe(200);

    const resetEmail = [...getTestOutbox()].reverse().find((m) => m.subject.includes('Reset'));
    const resetToken = extractTokenFromEmail(resetEmail.text);
    expect(resetToken).toBeTruthy();

    const resetRes = await request(app).post('/api/v1/auth/reset-password').send({
      token: resetToken,
      newPassword: 'NewPassword456!',
    });
    expect(resetRes.status).toBe(200);

    // Existing session access token must now be invalid
    const oldMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${activeToken}`);
    expect(oldMe.status).toBe(401);

    // Old password fails, new password works
    const oldPassLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'carol@org.local',
      password: 'Password123!',
    });
    expect(oldPassLogin.status).toBe(401);

    const newPassLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'carol@org.local',
      password: 'NewPassword456!',
    });
    expect(newPassLogin.status).toBe(200);
  });

  it('supports invitations, multi-organization memberships, org switching, and last-owner protection', async () => {
    const orgA = await registerAndVerifyOrg({
      organizationName: 'Alpha Inc',
      slug: 'alpha-inc',
      organizationEmail: 'ops@alpha.local',
      ownerName: 'Alpha Owner',
      ownerEmail: 'owner@alpha.local',
    });

    const orgB = await registerAndVerifyOrg({
      organizationName: 'Beta LLC',
      slug: 'beta-llc',
      organizationEmail: 'ops@beta.local',
      ownerName: 'Beta Owner',
      ownerEmail: 'owner@beta.local',
    });

    // Alpha Owner invites dev@shared.local as employee
    const loginAlpha = await request(app).post('/api/v1/auth/login').send({
      email: 'owner@alpha.local',
      password: 'Password123!',
    });
    const alphaToken = loginAlpha.body.data.accessToken;

    const inviteA = await request(app)
      .post('/api/v1/memberships/invitations')
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({ email: 'dev@shared.local', role: 'employee', designation: 'Backend Engineer' });
    expect(inviteA.status).toBe(201);

    const inviteMailA = [...getTestOutbox()].reverse().find((m) => m.to === 'dev@shared.local');
    const inviteTokenA = extractTokenFromEmail(inviteMailA.text);

    const previewA = await request(app)
      .get(`/api/v1/memberships/invitations/preview?token=${inviteTokenA}`);
    expect(previewA.status).toBe(200);
    expect(previewA.body.data.organizationName).toBe('Alpha Inc');
    expect(previewA.body.data.accountExists).toBe(false);

    const acceptA = await request(app).post('/api/v1/memberships/invitations/accept').send({
      token: inviteTokenA,
      name: 'Shared User',
      newPassword: 'Password123!',
    });
    expect(acceptA.status).toBe(200);

    // Beta Owner invites the SAME user as line_manager in Beta LLC
    const loginBeta = await request(app).post('/api/v1/auth/login').send({
      email: 'owner@beta.local',
      password: 'Password123!',
    });
    const betaToken = loginBeta.body.data.accessToken;

    const inviteB = await request(app)
      .post('/api/v1/memberships/invitations')
      .set('Authorization', `Bearer ${betaToken}`)
      .send({ email: 'dev@shared.local', role: 'line_manager' });
    expect(inviteB.status).toBe(201);

    const inviteMailB = [...getTestOutbox()].reverse().find((m) => m.to === 'dev@shared.local');
    const inviteTokenB = extractTokenFromEmail(inviteMailB.text);

    // Accepting without password must fail because account exists
    const acceptBNoPass = await request(app).post('/api/v1/memberships/invitations/accept').send({
      token: inviteTokenB,
    });
    expect(acceptBNoPass.status).toBe(400);

    const acceptB = await request(app).post('/api/v1/memberships/invitations/accept').send({
      token: inviteTokenB,
      password: 'Password123!',
    });
    expect(acceptB.status).toBe(200);

    // Multi-org user logs in and checks roles across both organizations
    const devLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'dev@shared.local',
      password: 'Password123!',
    });
    expect(devLogin.status).toBe(200);
    expect(devLogin.body.data.organizations).toHaveLength(2);
    expect(devLogin.body.data.activeOrganization.organizationId).toBe(orgA.org.id);
    expect(devLogin.body.data.activeOrganization.role).toBe('employee');

    // Employee in Alpha cannot update organization settings
    const forbiddenSettings = await request(app)
      .patch('/api/v1/organizations/current/settings')
      .set('Authorization', `Bearer ${devLogin.body.data.accessToken}`)
      .send({ workingHoursPerDay: 7 });
    expect(forbiddenSettings.status).toBe(403);

    // Switch to Beta LLC where the same user is line_manager
    const switchRes = await request(app)
      .post('/api/v1/auth/switch-organization')
      .set('Authorization', `Bearer ${devLogin.body.data.accessToken}`)
      .send({ organizationId: orgB.org.id });
    expect(switchRes.status).toBe(200);
    expect(switchRes.body.data.activeOrganization.organizationId).toBe(orgB.org.id);
    expect(switchRes.body.data.activeOrganization.role).toBe('line_manager');

    // Last owner cannot be demoted in Alpha
    const alphaMembers = await request(app)
      .get('/api/v1/memberships')
      .set('Authorization', `Bearer ${alphaToken}`);
    const alphaOwnerMember = alphaMembers.body.data.find((m) => m.role === 'organization_owner');
    const demoteRes = await request(app)
      .patch(`/api/v1/memberships/${alphaOwnerMember.id}`)
      .set('Authorization', `Bearer ${alphaToken}`)
      .send({ role: 'organization_admin' });
    expect(demoteRes.status).toBe(400);
    expect(demoteRes.body.error.code).toBe('LAST_OWNER_PROTECTED');
  });

  it('enforces strict cross-organization HTTP and PostgreSQL Row-Level Security isolation', async () => {
    const orgA = await registerAndVerifyOrg({
      organizationName: 'Tenant One',
      slug: 'tenant-one',
      organizationEmail: 'one@t1.local',
      ownerName: 'Owner One',
      ownerEmail: 'owner1@t1.local',
    });

    const orgB = await registerAndVerifyOrg({
      organizationName: 'Tenant Two',
      slug: 'tenant-two',
      organizationEmail: 'two@t2.local',
      ownerName: 'Owner Two',
      ownerEmail: 'owner2@t2.local',
    });

    const loginA = await request(app).post('/api/v1/auth/login').send({
      email: 'owner1@t1.local',
      password: 'Password123!',
    });
    const tokenA = loginA.body.data.accessToken;

    // 1. HTTP layer rejects forged X-Organization-Id pointing to Tenant Two
    const forgedHeaderRes = await request(app)
      .get('/api/v1/organizations/current')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Organization-Id', orgB.org.id);
    expect(forgedHeaderRes.status).toBe(403);
    expect(forgedHeaderRes.body.error.code).toBe('ORG_ACCESS_DENIED');

    const forgedMembersRes = await request(app)
      .get('/api/v1/memberships')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Organization-Id', orgB.org.id);
    expect(forgedMembersRes.status).toBe(403);

    // 2. Database RLS layer under wm_app_user (NOBYPASSRLS) cannot read Tenant Two rows when scoped to Tenant One
    await withTenantTransaction(orgA.org.id, async (transaction) => {
      const [orgRows] = await sequelize.query(
        'SELECT id FROM organizations WHERE id = :orgBId',
        { replacements: { orgBId: orgB.org.id }, transaction }
      );
      expect(orgRows).toHaveLength(0);

      const [settingsRows] = await sequelize.query(
        'SELECT id FROM organization_settings WHERE organization_id = :orgBId',
        { replacements: { orgBId: orgB.org.id }, transaction }
      );
      expect(settingsRows).toHaveLength(0);

      const [memberRows] = await sequelize.query(
        'SELECT id FROM organization_members WHERE organization_id = :orgBId',
        { replacements: { orgBId: orgB.org.id }, transaction }
      );
      expect(memberRows).toHaveLength(0);

      const [sessionRows] = await sequelize.query(
        'SELECT id FROM user_sessions WHERE organization_id = :orgBId',
        { replacements: { orgBId: orgB.org.id }, transaction }
      );
      expect(sessionRows).toHaveLength(0);
    });
  });
});
