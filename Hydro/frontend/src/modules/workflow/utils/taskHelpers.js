import { taskApi } from '../services/taskApi.js';

export const HUB_STATUS_STYLE = {
  assigned: {
    label: 'Assigned',
    dotClass: 'bg-slate-500',
    pillClass: 'bg-slate-100 text-slate-700',
  },
  accepted: {
    label: 'Accepted',
    dotClass: 'bg-sky-600/80',
    pillClass: 'bg-sky-50/80 text-sky-800',
  },
  in_progress: {
    label: 'In Progress',
    dotClass: 'bg-sky-600/80',
    pillClass: 'bg-sky-50/80 text-sky-800',
  },
  blocked: {
    label: 'Blocked',
    dotClass: 'bg-rose-600/80',
    pillClass: 'bg-rose-50/80 text-rose-800',
  },
  submitted: {
    label: 'Ready for Review',
    dotClass: 'bg-amber-600/80',
    pillClass: 'bg-amber-50/80 text-amber-800',
  },
  under_review: {
    label: 'Under Review',
    dotClass: 'bg-amber-600/80',
    pillClass: 'bg-amber-50/80 text-amber-800',
  },
  revision_requested: {
    label: 'Revision Requested',
    dotClass: 'bg-rose-600/80',
    pillClass: 'bg-rose-50/80 text-rose-800',
  },
  completed: {
    label: 'Approved',
    dotClass: 'bg-emerald-600/80',
    pillClass: 'bg-emerald-50/80 text-emerald-800',
  },
  cancelled: {
    label: 'Cancelled',
    dotClass: 'bg-slate-400',
    pillClass: 'bg-slate-100 text-slate-500',
  },
};

export const PRIORITY_PILL_STYLE = {
  low: 'bg-slate-100 text-slate-700',
  medium: 'bg-amber-50/80 text-amber-800',
  high: 'bg-rose-50/80 text-rose-800',
  urgent: 'bg-rose-100/80 text-rose-900',
};

export const REVISION_FEEDBACK_PRESETS = [
  'Please verify the updated figures in the latest sheet and re-upload.',
  'Formulas or column totals do not match baseline expectations.',
  'Incomplete deliverable — please finish missing sections and resubmit.',
  'Formatting or naming needs cleanup before final sign-off.',
];

/**
 * Advance an employee-executable task step-by-step according to backend transitions
 * until it reaches targetStatus ('in_progress' or 'submitted').
 */
export async function advanceEmployeeTaskToStatus(taskId, currentStatus, targetStatus) {
  let status = currentStatus;

  if (targetStatus === 'submitted' && status === 'submitted') {
    return status;
  }
  if (targetStatus === 'in_progress' && status === 'in_progress') {
    return status;
  }

  if (status === 'assigned') {
    const res = await taskApi.runLifecycleAction(taskId, 'accept');
    status = res.status || 'accepted';
  }
  if (status === 'blocked') {
    const res = await taskApi.runLifecycleAction(taskId, 'unblock');
    status = res.status || 'in_progress';
  }
  if (status === 'accepted' || status === 'revision_requested') {
    const res = await taskApi.runLifecycleAction(taskId, 'start');
    status = res.status || 'in_progress';
  }
  if (targetStatus === 'submitted' && status === 'in_progress') {
    const res = await taskApi.runLifecycleAction(taskId, 'submit');
    status = res.status || 'submitted';
  }

  return status;
}

/**
 * Execute Manager review decision ('approve' or 'reject'), moving 'submitted' -> 'under_review' first
 * so the backend transition state machine accepts final approval or revision request cleanly.
 */
export async function runManagerReviewDecision(taskId, currentStatus, decision, comments = '') {
  if (currentStatus === 'submitted') {
    await taskApi.runLifecycleAction(taskId, 'review');
  }
  return taskApi.runLifecycleAction(taskId, decision, {
    comments: comments?.trim() || undefined,
  });
}

/**
 * Extract the latest manager revision feedback entry from task approvals.
 */
export function findLatestRevisionNote(task) {
  if (!task?.approvals?.length) return null;
  const rev = [...task.approvals]
    .filter((item) => item.status === 'revision_requested' && item.comments?.trim())
    .sort((a, b) => new Date(b.reviewedAt || 0) - new Date(a.reviewedAt || 0))[0];
  return rev || null;
}

/**
 * Merge task comments with any manager review approvals whose comments aren't already mirrored,
 * ordered chronologically from oldest to newest.
 */
export function mergeTaskComments(comments = [], approvals = []) {
  const normalizedComments = comments.map((c) => ({
    id: `comment-${c.id}`,
    rawId: c.id,
    body: c.body,
    createdAt: c.createdAt,
    authorEmployeeId: c.authorEmployeeId || c.author?.id || null,
    author: c.author,
    kind: c.body?.startsWith('Revision requested:') ? 'revision' : 'comment',
    isDeleted: Boolean(c.isDeleted),
  }));

  const existingBodies = new Set(
    normalizedComments.map((item) => String(item.body || '').trim().toLowerCase())
  );

  const extraApprovals = (approvals || [])
    .filter((a) => a.comments && String(a.comments).trim())
    .filter((a) => {
      const raw = String(a.comments).trim().toLowerCase();
      return !existingBodies.has(raw) && !existingBodies.has(`revision requested: ${raw}`);
    })
    .map((a) => ({
      id: `approval-${a.id}`,
      rawId: a.id,
      body:
        a.status === 'revision_requested'
          ? `Revision requested: ${a.comments}`
          : `Approved: ${a.comments}`,
      createdAt: a.reviewedAt,
      author: a.reviewer,
      kind: a.status === 'revision_requested' ? 'revision' : 'approval',
      isDeleted: false,
    }));

  return [...normalizedComments, ...extraApprovals].sort(
    (a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0)
  );
}
