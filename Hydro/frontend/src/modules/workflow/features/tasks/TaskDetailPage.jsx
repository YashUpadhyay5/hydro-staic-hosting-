import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, RotateCcw, XCircle } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Alert } from '../../components/common/Alert.jsx';
import { Button } from '../../components/common/Button.jsx';
import { Card } from '../../components/common/Card.jsx';
import { LoadingSpinner } from '../../components/common/LoadingSpinner.jsx';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { TASK_PRIORITY_META, TASK_STATUS_META } from '../../constants/tasks.js';
import { useOrganization } from '../../hooks/useOrganization.js';
import { extractApiError } from '../../services/apiClient.js';
import { taskApi } from '../../services/taskApi.js';
import { formatPersonName } from '../../utils/fileHelpers.js';
import { REVISION_FEEDBACK_PRESETS, runManagerReviewDecision } from '../../utils/taskHelpers.js';
import { TaskOverviewWorkspace } from './TaskOverviewWorkspace.jsx';

export function TaskDetailPage() {
  const { taskId } = useParams();
  const { activeOrganization, currentEmployeeId, hasPermission } = useOrganization();
  const orgId = activeOrganization?.organizationId;
  const queryClient = useQueryClient();

  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [reviewComments, setReviewComments] = useState('');
  const [showRevisionPrompt, setShowRevisionPrompt] = useState(false);

  const taskQuery = useQuery({
    queryKey: ['tasks', orgId, taskId],
    queryFn: () => taskApi.getTask(taskId),
  });

  const invalidateTask = async () => {
    await queryClient.invalidateQueries({ queryKey: ['tasks', orgId, taskId] });
    await queryClient.invalidateQueries({ queryKey: ['tasks', orgId] });
    await queryClient.invalidateQueries({ queryKey: ['task-comments', orgId, taskId] });
  };

  const lifecycleMutation = useMutation({
    mutationFn: async ({ action, comments }) => {
      if (action === 'approve' || action === 'reject') {
        return runManagerReviewDecision(taskId, taskQuery.data?.status, action, comments);
      }
      return taskApi.runLifecycleAction(taskId, action);
    },
    onSuccess: async () => {
      setFeedback({ type: 'success', text: 'Task status updated.' });
      setShowRevisionPrompt(false);
      setReviewComments('');
      await invalidateTask();
    },
    onError: (err) => setFeedback({ type: 'error', text: extractApiError(err) }),
  });

  if (taskQuery.isLoading) return <LoadingSpinner label="Loading task..." />;
  if (taskQuery.isError) {
    return (
      <div className="space-y-4">
        <Link to="/workflow/dashboard" className="inline-flex items-center gap-1.5 text-sm text-indigo-600 hover:underline">
          <ArrowLeft className="h-4 w-4" />
          Back to Dashboard
        </Link>
        <Alert variant="error">{extractApiError(taskQuery.error)}</Alert>
      </div>
    );
  }

  const task = taskQuery.data;
  const statusMeta = TASK_STATUS_META[task.status] || { label: task.status, variant: 'neutral' };
  const prioMeta = TASK_PRIORITY_META[task.priority] || { label: task.priority, variant: 'neutral' };
  const isAssignee = Boolean(currentEmployeeId && task.assignedToId === currentEmployeeId);
  const isAssigner = Boolean(currentEmployeeId && task.createdById === currentEmployeeId);
  const isManagerView = hasPermission('task:create') || hasPermission('task:approve');
  const canReview =
    hasPermission('task:approve') &&
    isAssigner &&
    ['submitted', 'under_review'].includes(task.status);
  const canCancel = isManagerView && ['assigned', 'accepted'].includes(task.status);
  const isAwaitingAssignerReview =
    isManagerView &&
    !isAssigner &&
    ['submitted', 'under_review'].includes(task.status);

  return (
    <div className="min-w-0 space-y-4">
      {/* Hydro Frosted Detail Header */}
      <header className="min-w-0 rounded-2xl border border-slate-200/90 bg-white px-5 py-3.5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
            <Link
              to="/workflow/dashboard"
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-medium text-slate-500 transition hover:bg-slate-100/80 hover:text-slate-900"
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
              Back to Dashboard
            </Link>
            <span className="text-slate-300">/</span>
            <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
              {task.taskNumber}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge label={prioMeta.label} variant={prioMeta.variant} />
            <StatusBadge label={statusMeta.label} variant={statusMeta.variant} />
          </div>
        </div>

        <div className="mt-2.5 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <h1 className="break-words text-lg font-bold tracking-tight text-slate-900 [overflow-wrap:anywhere] sm:text-xl">
              {task.title}
            </h1>
            {task.description && (
              <p className="mt-1 max-w-3xl whitespace-pre-wrap break-words text-[13px] leading-relaxed text-slate-600 [overflow-wrap:anywhere]">
                {task.description}
              </p>
            )}
          </div>

          {(canReview || canCancel || isAwaitingAssignerReview) && (
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {isAwaitingAssignerReview && (
                <span className="rounded-lg border border-amber-200 bg-amber-50/75 px-3 py-1.5 text-xs font-medium text-amber-800">
                  Only {task.creator ? formatPersonName(task.creator) : 'the task assigner'} can
                  approve or reject
                </span>
              )}
              {canReview && (
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setShowRevisionPrompt((v) => !v)}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Request Revision
                  </Button>
                  <Button
                    size="sm"
                    loading={lifecycleMutation.isPending}
                    onClick={() =>
                      lifecycleMutation.mutate({ action: 'approve', comments: 'Approved' })
                    }
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Approve Work
                  </Button>
                </>
              )}
              {canCancel && (
                <Button
                  size="sm"
                  variant="danger"
                  loading={lifecycleMutation.isPending}
                  onClick={() => lifecycleMutation.mutate({ action: 'cancel' })}
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Cancel Task
                </Button>
              )}
            </div>
          )}
        </div>
      </header>

      {feedback.text && (
        <Alert variant={feedback.type === 'error' ? 'error' : 'success'}>{feedback.text}</Alert>
      )}

      {showRevisionPrompt && isManagerView && (
        <Card title="Request Revision" subtitle="Pick a quick suggestion or describe the required changes.">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              lifecycleMutation.mutate({ action: 'reject', comments: reviewComments });
            }}
            className="space-y-3"
          >
            <div className="flex flex-wrap gap-1.5">
              {REVISION_FEEDBACK_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setReviewComments(preset)}
                  className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs text-slate-700 transition hover:bg-slate-100"
                >
                  + {preset}
                </button>
              ))}
            </div>
            <textarea
              required
              minLength={3}
              rows={3}
              placeholder="Describe what needs to be revised..."
              value={reviewComments}
              onChange={(e) => setReviewComments(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none"
            />
            <div className="flex gap-2">
              <Button type="submit" variant="danger" size="sm" loading={lifecycleMutation.isPending}>
                Send Revision Request
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setShowRevisionPrompt(false)}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}

      <TaskOverviewWorkspace
        task={task}
        isAssignee={isAssignee}
        isManager={isManagerView}
      />
    </div>
  );
}
