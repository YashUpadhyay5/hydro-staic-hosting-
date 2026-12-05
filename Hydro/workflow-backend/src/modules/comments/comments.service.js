import { Op } from 'sequelize';
import {
  AuditLog,
  Employee,
  TaskActivity,
  TaskComment,
  User,
} from '../../database/models/index.js';
import { withTenantTransaction } from '../../database/rlsContext.js';
import { getSocketServer } from '../../sockets/index.js';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
} from '../../utils/AppError.js';
import {
  appendDeletedForEmployeeId,
  normalizeDeleteScope,
  notDeletedForEmployeeLiteral,
} from '../../utils/chatDeletion.js';
import { buildPaginationMeta, parsePagination } from '../../utils/pagination.js';
import {
  emitTaskActivity,
  notifyOrganizationUsers,
  recordTaskActivity,
} from '../notifications/notifications.service.js';
import { getAuthorizedTask } from '../tasks/tasks.service.js';

const EMPLOYEE_USER_INCLUDE = (alias) => ({
  model: Employee,
  as: alias,
  attributes: ['id', 'user_id', 'employee_code', 'designation'],
  include: [{ model: User, as: 'user', attributes: ['id', 'name', 'email'] }],
});

function toSafeEmployeeSummary(emp) {
  if (!emp) return null;
  return {
    id: emp.id,
    userId: emp.user_id || emp.user?.id || null,
    employeeCode: emp.employee_code,
    designation: emp.designation,
    name: emp.user?.name || null,
    email: emp.user?.email || null,
  };
}

export function toSafeComment(c) {
  const deletedAt = c.deletedAt || c.deleted_at || null;
  const isDeleted = Boolean(deletedAt);
  return {
    id: c.id,
    organizationId: c.organization_id,
    taskId: c.task_id,
    authorEmployeeId: c.author_employee_id,
    author: c.author ? toSafeEmployeeSummary(c.author) : null,
    parentCommentId: c.parent_comment_id,
    body: isDeleted ? '[deleted]' : c.body,
    mentions: Array.isArray(c.mentions) ? c.mentions : [],
    editedAt: c.editedAt || c.edited_at || null,
    deletedAt,
    isDeleted,
    createdAt: c.createdAt || c.created_at || null,
    updatedAt: c.updatedAt || c.updated_at || null,
  };
}

export function toSafeActivity(a) {
  return {
    id: a.id,
    organizationId: a.organization_id,
    taskId: a.task_id,
    actorEmployeeId: a.actor_employee_id,
    actor: a.actor ? toSafeEmployeeSummary(a.actor) : null,
    activityType: a.activity_type,
    entityType: a.entity_type,
    entityId: a.entity_id,
    summary: a.summary,
    metadata: a.metadata || {},
    createdAt: a.createdAt || a.created_at || null,
  };
}

export async function listTaskComments(tenant, taskId, query = {}) {
  return withTenantTransaction(tenant.organizationId, async (transaction) => {
    await getAuthorizedTask(tenant.organizationId, taskId, tenant, transaction, false);

    const { page, limit, offset } = parsePagination({ page: query.page, limit: query.limit || 100 });
    const where = { organization_id: tenant.organizationId, task_id: taskId };
    if (tenant.employeeId) {
      where[Op.and] = [
        notDeletedForEmployeeLiteral('TaskComment', tenant.employeeId, TaskComment.sequelize),
      ];
    }

    const { rows, count } = await TaskComment.findAndCountAll({
      where,
      include: [EMPLOYEE_USER_INCLUDE('author')],
      paranoid: false,
      order: [['created_at', 'ASC']],
      limit,
      offset,
      transaction,
    });

    return {
      items: rows.map(toSafeComment),
      meta: buildPaginationMeta({ page, limit, total: count }),
    };
  });
}

export async function createTaskComment(tenant, auth, taskId, payload, meta = {}) {
  const outcome = await withTenantTransaction(tenant.organizationId, async (transaction) => {
    const task = await getAuthorizedTask(tenant.organizationId, taskId, tenant, transaction, false);

    if (payload.parentCommentId) {
      const parent = await TaskComment.findOne({
        where: {
          id: payload.parentCommentId,
          organization_id: tenant.organizationId,
          task_id: taskId,
        },
        transaction,
      });
      if (!parent) {
        throw new NotFoundError('Parent comment not found for this task');
      }
    }

    const mentionIds = [...new Set(payload.mentionEmployeeIds || [])];
    let mentionedEmployees = [];
    if (mentionIds.length > 0) {
      mentionedEmployees = await Employee.findAll({
        where: { id: mentionIds, organization_id: tenant.organizationId },
        include: [{ model: User, as: 'user', attributes: ['id', 'name', 'email'] }],
        transaction,
      });
      if (mentionedEmployees.length !== mentionIds.length) {
        throw new BadRequestError(
          'One or more mentioned employees do not belong to this organization',
          [],
          'INVALID_MENTION_EMPLOYEE'
        );
      }
    }

    const comment = await TaskComment.create(
      {
        organization_id: tenant.organizationId,
        task_id: taskId,
        author_employee_id: tenant.employeeId,
        parent_comment_id: payload.parentCommentId || null,
        body: payload.body,
        mentions: mentionIds,
      },
      { transaction }
    );

    const activity = await recordTaskActivity({
      organizationId: tenant.organizationId,
      taskId,
      actorEmployeeId: tenant.employeeId,
      activityType: 'comment.created',
      entityType: 'task_comment',
      entityId: comment.id,
      summary: payload.body.slice(0, 140),
      metadata: {
        commentId: comment.id,
        parentCommentId: payload.parentCommentId || null,
        mentionsCount: mentionIds.length,
        mentionEmployeeIds: mentionIds,
      },
      transaction,
    });

    await AuditLog.create(
      {
        organization_id: tenant.organizationId,
        actor_user_id: auth.userId,
        action: 'TASK_COMMENT_CREATED',
        resource_type: 'task_comment',
        resource_id: comment.id,
        ip_address: meta.ip || null,
        user_agent: meta.userAgent || null,
        metadata: { taskId, parentCommentId: payload.parentCommentId || null },
      },
      { transaction }
    );

    const hydrated = await TaskComment.findOne({
      where: { id: comment.id, organization_id: tenant.organizationId },
      include: [EMPLOYEE_USER_INCLUDE('author')],
      transaction,
    });

    const participantIds = [task.assigned_to, task.created_by].filter(
      (id) => id && id !== tenant.employeeId
    );
    const participants = participantIds.length
      ? await Employee.findAll({
          where: { id: participantIds, organization_id: tenant.organizationId },
          include: [{ model: User, as: 'user', attributes: ['id', 'name', 'email'] }],
          transaction,
        })
      : [];

    const recipients = [];
    for (const emp of [...mentionedEmployees, ...participants]) {
      if (emp.id === tenant.employeeId || !emp.user?.id) continue;
      recipients.push({
        userId: emp.user.id,
        employeeId: emp.id,
        email: emp.user.email,
      });
    }

    return {
      comment: toSafeComment(hydrated),
      activity: {
        ...toSafeActivity(activity),
        actor: toSafeComment(hydrated).author,
      },
      taskNumber: task.task_number,
      taskTitle: task.title,
      authorName: hydrated.author?.user?.name || 'Teammate',
      recipients,
    };
  });

  getSocketServer()
    ?.to(`org:${tenant.organizationId}:task:${taskId}`)
    ?.emit('comment:created', outcome.comment);

  emitTaskActivity(tenant.organizationId, taskId, outcome.activity);

  await notifyOrganizationUsers({
    organizationId: tenant.organizationId,
    recipients: outcome.recipients,
    eventType: 'comment.created',
    title: `New message on ${outcome.taskNumber}`,
    body: `${outcome.authorName}: ${outcome.comment.body.slice(0, 140)}`,
    resourceType: 'task',
    resourceId: taskId,
    actionUrl: `/workflow/tasks/${taskId}?tab=comments`,
    metadata: { taskId, commentId: outcome.comment.id, taskNumber: outcome.taskNumber },
    sendEmail: false,
  });

  return outcome.comment;
}

export async function updateTaskComment(tenant, auth, taskId, commentId, body, meta = {}) {
  const updated = await withTenantTransaction(tenant.organizationId, async (transaction) => {
    await getAuthorizedTask(tenant.organizationId, taskId, tenant, transaction, false);

    const comment = await TaskComment.findOne({
      where: {
        id: commentId,
        organization_id: tenant.organizationId,
        task_id: taskId,
      },
      transaction,
    });
    if (!comment) {
      throw new NotFoundError('Comment not found');
    }

    if (comment.author_employee_id !== tenant.employeeId) {
      throw new ForbiddenError('Only the author can edit this comment');
    }

    await comment.update({ body, edited_at: new Date() }, { transaction });

    await AuditLog.create(
      {
        organization_id: tenant.organizationId,
        actor_user_id: auth.userId,
        action: 'TASK_COMMENT_UPDATED',
        resource_type: 'task_comment',
        resource_id: comment.id,
        ip_address: meta.ip || null,
        user_agent: meta.userAgent || null,
        metadata: { taskId },
      },
      { transaction }
    );

    const hydrated = await TaskComment.findOne({
      where: { id: comment.id, organization_id: tenant.organizationId },
      include: [EMPLOYEE_USER_INCLUDE('author')],
      transaction,
    });
    return toSafeComment(hydrated);
  });

  getSocketServer()
    ?.to(`org:${tenant.organizationId}:task:${taskId}`)
    ?.emit('comment:updated', updated);

  return updated;
}

export async function deleteTaskComment(
  tenant,
  auth,
  taskId,
  commentId,
  meta = {},
  rawScope = 'everyone'
) {
  const scope = normalizeDeleteScope(rawScope);

  const result = await withTenantTransaction(tenant.organizationId, async (transaction) => {
    await getAuthorizedTask(tenant.organizationId, taskId, tenant, transaction, false);

    const comment = await TaskComment.findOne({
      where: {
        id: commentId,
        organization_id: tenant.organizationId,
        task_id: taskId,
      },
      paranoid: scope !== 'me',
      transaction,
    });
    if (!comment) {
      throw new NotFoundError('Comment not found');
    }

    if (scope === 'me') {
      if (!tenant.employeeId) {
        throw new ForbiddenError('Active employee profile required to delete for yourself');
      }

      await TaskComment.update(
        {
          deleted_for_employee_ids: appendDeletedForEmployeeId(
            comment.deleted_for_employee_ids,
            tenant.employeeId
          ),
        },
        {
          where: { id: comment.id, organization_id: tenant.organizationId },
          paranoid: false,
          transaction,
        }
      );

      return { id: comment.id, taskId, scope: 'me' };
    }

    if (comment.author_employee_id !== tenant.employeeId) {
      throw new ForbiddenError('Only the sender can delete this message for everyone');
    }

    await comment.destroy({ transaction });

    await AuditLog.create(
      {
        organization_id: tenant.organizationId,
        actor_user_id: auth.userId,
        action: 'TASK_COMMENT_DELETED',
        resource_type: 'task_comment',
        resource_id: comment.id,
        ip_address: meta.ip || null,
        user_agent: meta.userAgent || null,
        metadata: { taskId, scope: 'everyone' },
      },
      { transaction }
    );

    return { id: comment.id, taskId, scope: 'everyone' };
  });

  if (result.scope === 'everyone') {
    getSocketServer()
      ?.to(`org:${tenant.organizationId}:task:${taskId}`)
      ?.emit('comment:deleted', result);
  }

  return result;
}

export async function listTaskActivities(tenant, taskId, query = {}) {
  return withTenantTransaction(tenant.organizationId, async (transaction) => {
    await getAuthorizedTask(tenant.organizationId, taskId, tenant, transaction, false);

    const { page, limit, offset } = parsePagination(query);
    const where = {
      organization_id: tenant.organizationId,
      task_id: taskId,
    };
    if (query.activityType) {
      where.activity_type = query.activityType;
    }

    const { rows, count } = await TaskActivity.findAndCountAll({
      where,
      include: [EMPLOYEE_USER_INCLUDE('actor')],
      order: [['created_at', 'DESC']],
      limit,
      offset,
      transaction,
    });

    return {
      items: rows.map(toSafeActivity),
      meta: buildPaginationMeta({ page, limit, total: count }),
    };
  });
}
