import { Sequelize } from 'sequelize';
import { env } from '../../src/config/env.js';

const adminUser = process.env.DB_MIGRATION_USER || 'postgres';
const adminPass = process.env.DB_MIGRATION_PASSWORD || 'local_pg_admin_change_me';

export const adminTestSequelize = new Sequelize(env.DB_NAME, adminUser, adminPass, {
  host: env.DB_HOST,
  port: env.DB_PORT,
  dialect: 'postgres',
  logging: false,
});

export async function resetTestDatabase() {
  // Keep static permissions catalog intact while truncating tenant/user state
  await adminTestSequelize.query(`
    TRUNCATE TABLE
      org_channel_reads,
      org_messages,
      notification_preferences,
      notifications,
      task_activities,
      task_comments,
      task_time_entry_audits,
      task_time_entries,
      comparison_artifacts,
      file_comparisons,
      file_versions,
      task_files,
      task_waiting_periods,
      requirement_attachments,
      requirement_responses,
      requirement_recipients,
      task_requirements,
      task_approvals,
      task_assignment_history,
      task_milestones,
      tasks,
      employee_roles,
      role_permissions,
      roles,
      employees,
      departments,
      audit_logs,
      password_reset_tokens,
      email_verification_tokens,
      user_sessions,
      organization_invitations,
      organization_members,
      users,
      organization_settings,
      organizations
    RESTART IDENTITY CASCADE;
  `);
}

export async function closeTestAdminDb() {
  await adminTestSequelize.close();
}
