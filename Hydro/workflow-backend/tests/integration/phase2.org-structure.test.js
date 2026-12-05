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

async function createOrgAndLogin({ orgName, slug, ownerEmail, ownerName }) {
  await request(app).post('/api/v1/auth/register-organization').send({
    organizationName: orgName,
    slug,
    organizationEmail: `ops@${slug}.local`,
    ownerName,
    ownerEmail,
    password: 'Password123!',
  });

  const mail = [...getTestOutbox()].reverse().find((m) => m.to === ownerEmail.toLowerCase());
  const verifyToken = extractToken(mail.text);
  await request(app).post('/api/v1/auth/verify-email').send({ token: verifyToken });

  const loginRes = await request(app).post('/api/v1/auth/login').send({
    email: ownerEmail,
    password: 'Password123!',
  });
  return {
    token: loginRes.body.data.accessToken,
    orgId: loginRes.body.data.activeOrganization.organizationId,
  };
}

async function inviteAndJoin({ ownerToken, email, role, name, designation, departmentId, managerId }) {
  const invRes = await request(app)
    .post('/api/v1/memberships/invitations')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ email, role, designation, departmentId, managerId });
  expect(invRes.status).toBe(201);

  const mail = [...getTestOutbox()].reverse().find((m) => m.to === email.toLowerCase());
  const inviteToken = extractToken(mail.text);

  const acceptRes = await request(app).post('/api/v1/memberships/invitations/accept').send({
    token: inviteToken,
    name,
    newPassword: 'Password123!',
  });
  expect(acceptRes.status).toBe(200);

  const loginRes = await request(app).post('/api/v1/auth/login').send({
    email,
    password: 'Password123!',
  });
  expect(loginRes.status).toBe(200);
  return {
    token: loginRes.body.data.accessToken,
    userId: loginRes.body.data.user.id,
  };
}

describe('Phase 2 Integration: Departments, Employees, Reporting Hierarchy, Multi-Role RBAC & RLS', () => {
  beforeEach(async () => {
    clearTestOutbox();
    await resetTestDatabase();
  });

  afterAll(async () => {
    await closeTestAdminDb();
    await sequelize.close();
  });

  it('supports nested departments, cycle prevention, and deactivation', async () => {
    const { token } = await createOrgAndLogin({
      orgName: 'Tech Division',
      slug: 'tech-division',
      ownerEmail: 'owner@tech.local',
      ownerName: 'Tech Owner',
    });

    const rootDept = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Engineering', description: 'Core product engineering' });
    expect(rootDept.status).toBe(201);

    const childDept = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Platform', parentDepartmentId: rootDept.body.data.id });
    expect(childDept.status).toBe(201);

    const grandChild = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Security Infra', parentDepartmentId: childDept.body.data.id });
    expect(grandChild.status).toBe(201);

    // Prevent circular hierarchy: making rootDept a child of grandChild must fail
    const cycleRes = await request(app)
      .patch(`/api/v1/departments/${rootDept.body.data.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ parentDepartmentId: grandChild.body.data.id });
    expect(cycleRes.status).toBe(400);
    expect(cycleRes.body.error.code).toBe('DEPARTMENT_CYCLE_DETECTED');

    // Tree endpoint returns nested structure
    const treeRes = await request(app)
      .get('/api/v1/departments?tree=true')
      .set('Authorization', `Bearer ${token}`);
    expect(treeRes.status).toBe(200);
    expect(treeRes.body.data).toHaveLength(1);
    expect(treeRes.body.data[0].children[0].children[0].name).toBe('Security Infra');

    // Hard delete of non-empty parent fails; soft deactivate succeeds
    const hardDeleteFail = await request(app)
      .delete(`/api/v1/departments/${rootDept.body.data.id}?hard=true`)
      .set('Authorization', `Bearer ${token}`);
    expect(hardDeleteFail.status).toBe(400);

    const deactivateRes = await request(app)
      .delete(`/api/v1/departments/${grandChild.body.data.id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(deactivateRes.status).toBe(200);
    expect(deactivateRes.body.data.status).toBe('inactive');
  });

  it('maintains employee reporting hierarchy independently of department hierarchy and detects cycles', async () => {
    const { token: ownerToken } = await createOrgAndLogin({
      orgName: 'Matrix Org',
      slug: 'matrix-org',
      ownerEmail: 'ceo@matrix.local',
      ownerName: 'CEO User',
    });

    const engDept = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Engineering' });
    const opsDept = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Operations' });

    const mgr = await inviteAndJoin({
      ownerToken,
      email: 'mgr@matrix.local',
      role: 'line_manager',
      name: 'Manager Ops',
      designation: 'Operations Lead',
      departmentId: opsDept.body.data.id,
    });

    const mgrProfile = await request(app)
      .get('/api/v1/employees/me')
      .set('Authorization', `Bearer ${mgr.token}`);
    expect(mgrProfile.status).toBe(200);
    const mgrEmpId = mgrProfile.body.data.id;

    // Engineer is in Engineering department, yet reports to Manager in Operations department!
    const eng = await inviteAndJoin({
      ownerToken,
      email: 'eng@matrix.local',
      role: 'employee',
      name: 'Engineer Dev',
      designation: 'Senior Engineer',
      departmentId: engDept.body.data.id,
      managerId: mgrEmpId,
    });

    const engProfile = await request(app)
      .get('/api/v1/employees/me')
      .set('Authorization', `Bearer ${eng.token}`);
    const engEmpId = engProfile.body.data.id;
    expect(engProfile.body.data.department.name).toBe('Engineering');
    expect(engProfile.body.data.manager.id).toBe(mgrEmpId);

    // Prevent reporting cycle: making Manager report to Engineer must fail
    const mgrCycle = await request(app)
      .patch(`/api/v1/employees/${mgrEmpId}/manager`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ managerId: engEmpId });
    expect(mgrCycle.status).toBe(400);
    expect(mgrCycle.body.error.code).toBe('MANAGER_CYCLE_DETECTED');

    // Hierarchy endpoint shows Manager -> Engineer
    const treeRes = await request(app)
      .get('/api/v1/employees/hierarchy')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(treeRes.status).toBe(200);
    const mgrNode = treeRes.body.data.find((n) => n.id === mgrEmpId);
    expect(mgrNode.directReports).toHaveLength(1);
    expect(mgrNode.directReports[0].id).toBe(engEmpId);
  });

  it('supports custom roles, multiple roles per employee, and granular permission enforcement', async () => {
    const { token: ownerToken } = await createOrgAndLogin({
      orgName: 'RBAC Corp',
      slug: 'rbac-corp',
      ownerEmail: 'owner@rbac.local',
      ownerName: 'RBAC Owner',
    });

    // Provision employee with baseline employee role
    const empAuth = await inviteAndJoin({
      ownerToken,
      email: 'analyst@rbac.local',
      role: 'employee',
      name: 'Analyst One',
    });

    const empProfile = await request(app)
      .get('/api/v1/employees/me')
      .set('Authorization', `Bearer ${empAuth.token}`);
    const empId = empProfile.body.data.id;

    // Baseline employee does NOT have department:manage permission
    const deniedDeptCreate = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${empAuth.token}`)
      .send({ name: 'Unauthorized Dept' });
    expect(deniedDeptCreate.status).toBe(403);
    expect(deniedDeptCreate.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');

    // Owner creates custom role granting department:manage
    const customRoleRes = await request(app)
      .post('/api/v1/roles')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Dept Coordinator',
        permissionCodes: ['department:read', 'department:manage'],
      });
    expect(customRoleRes.status).toBe(201);
    const customRoleId = customRoleRes.body.data.id;

    // Fetch existing roles to assign BOTH 'employee' and 'Dept Coordinator' to Analyst One
    const rolesList = await request(app)
      .get('/api/v1/roles')
      .set('Authorization', `Bearer ${ownerToken}`);
    const employeeRole = rolesList.body.data.find((r) => r.slug === 'employee');

    const assignRolesRes = await request(app)
      .put(`/api/v1/employees/${empId}/roles`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ roleIds: [employeeRole.id, customRoleId] });
    expect(assignRolesRes.status).toBe(200);
    expect(assignRolesRes.body.data.roles).toHaveLength(2);

    // Analyst One now holds multiple roles and can create departments!
    const allowedDeptCreate = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${empAuth.token}`)
      .send({ name: 'Analytics Dept' });
    expect(allowedDeptCreate.status).toBe(201);

    // System default roles cannot be deleted
    const deleteSysRole = await request(app)
      .delete(`/api/v1/roles/${employeeRole.id}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(deleteSysRole.status).toBe(400);
  });

  it('enforces cross-organization isolation and PostgreSQL RLS on departments, employees, and roles', async () => {
    const orgA = await createOrgAndLogin({
      orgName: 'Org Alpha',
      slug: 'org-alpha-p2',
      ownerEmail: 'a@alpha.local',
      ownerName: 'Alpha Owner',
    });
    const orgB = await createOrgAndLogin({
      orgName: 'Org Beta',
      slug: 'org-beta-p2',
      ownerEmail: 'b@beta.local',
      ownerName: 'Beta Owner',
    });

    const deptB = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${orgB.token}`)
      .send({ name: 'Beta Secret Dept' });
    expect(deptB.status).toBe(201);

    // Org A owner cannot query Org B's department via API or assign Org B's department
    const crossGet = await request(app)
      .get(`/api/v1/departments/${deptB.body.data.id}`)
      .set('Authorization', `Bearer ${orgA.token}`);
    expect(crossGet.status).toBe(404);

    // Direct DB query under wm_app_user with Org A context cannot see Org B's departments, employees, or roles
    await withTenantTransaction(orgA.orgId, async (transaction) => {
      const [deptRows] = await sequelize.query(
        'SELECT id FROM departments WHERE organization_id = :orgBId',
        { replacements: { orgBId: orgB.orgId }, transaction }
      );
      expect(deptRows).toHaveLength(0);

      const [empRows] = await sequelize.query(
        'SELECT id FROM employees WHERE organization_id = :orgBId',
        { replacements: { orgBId: orgB.orgId }, transaction }
      );
      expect(empRows).toHaveLength(0);

      const [roleRows] = await sequelize.query(
        'SELECT id FROM roles WHERE organization_id = :orgBId',
        { replacements: { orgBId: orgB.orgId }, transaction }
      );
      expect(roleRows).toHaveLength(0);
    });
  });
});
