import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileText,
  FolderUp,
  Layers,
  MessageSquare,
  Paperclip,
  Upload,
} from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Alert } from '../../components/common/Alert.jsx';
import { Button } from '../../components/common/Button.jsx';
import { FilePreviewModal } from '../../components/common/FilePreviewModal.jsx';
import { LoadingSpinner } from '../../components/common/LoadingSpinner.jsx';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { TASK_PRIORITY_META, TASK_STATUS_META } from '../../constants/tasks.js';
import { useOrganization } from '../../hooks/useOrganization.js';
import { extractApiError } from '../../services/apiClient.js';
import { collaborationApi } from '../../services/collaborationApi.js';
import { comparisonApi } from '../../services/comparisonApi.js';
import { fileApi } from '../../services/fileApi.js';
import { requirementApi } from '../../services/requirementApi.js';
import { taskApi } from '../../services/taskApi.js';
import {
  formatBytes,
  formatDateTime,
  formatPersonName,
  formatShortDate,
  getDepartmentPillClass,
  isTaskOverdue,
} from '../../utils/fileHelpers.js';
import {
  filterUploadableFolderFiles,
  mirrorFileToMappedFolder,
} from '../../utils/localFolderSync.js';
import {
  advanceEmployeeTaskToStatus,
  findLatestRevisionNote,
  mergeTaskComments,
} from '../../utils/taskHelpers.js';
import { TaskChatTimeline } from '../collaboration/TaskChatTimeline.jsx';
import { TaskRequirementsTab } from '../requirements/TaskRequirementsTab.jsx';
import { TaskTimeTrackingTab } from '../time-tracking/TaskTimeTrackingTab.jsx';

async function transitionWorkStatus(taskId, currentStatus, targetStatus) {
  if (targetStatus === 'blocked') {
    if (currentStatus === 'assigned') {
      await taskApi.runLifecycleAction(taskId, 'accept');
      await taskApi.runLifecycleAction(taskId, 'block');
    } else if (currentStatus === 'revision_requested') {
      await taskApi.runLifecycleAction(taskId, 'start');
      await taskApi.runLifecycleAction(taskId, 'block');
    } else if (currentStatus === 'accepted' || currentStatus === 'in_progress') {
      await taskApi.runLifecycleAction(taskId, 'block');
    }
    return;
  }
  await advanceEmployeeTaskToStatus(taskId, currentStatus, targetStatus);
}

function getProgressSteps(status) {
  return [
    {
      label: 'Assigned',
      done: status !== 'assigned',
      active: status === 'assigned',
    },
    {
      label: status === 'revision_requested' ? 'Revise & Upload' : 'In Progress',
      done: ['submitted', 'under_review', 'completed'].includes(status),
      active: ['accepted', 'in_progress', 'blocked', 'revision_requested'].includes(status),
    },
    {
      label: status === 'completed' ? 'Approved' : 'In Review',
      done: status === 'completed',
      active: ['submitted', 'under_review'].includes(status),
    },
  ];
}

function ExecutionProgressBar({ status }) {
  const steps = getProgressSteps(status);
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-xs">
      {steps.map((step, index) => (
        <div key={step.label} className="flex min-w-[130px] flex-1 items-center gap-2">
          <div
            className={`flex w-full items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium ${
              step.active
                ? 'border-blue-600 bg-blue-600 text-white'
                : step.done
                  ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800'
                  : 'border-slate-200 bg-slate-50 text-slate-500'
            }`}
          >
            <span
              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                step.active
                  ? 'bg-white text-blue-700'
                  : step.done
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-200 text-slate-600'
              }`}
            >
              {step.done ? <Check className="h-2.5 w-2.5" /> : index + 1}
            </span>
            <span className="truncate">{step.label}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

function TaskDetailsSidebar({
  task,
  isManager,
  allFileVersions,
  latestComparison,
  onOpenAnalysis,
  canExecuteTask,
  workStatus,
  onWorkStatusChange,
  onSaveWorkStatus,
  onSubmitWork,
  isUpdatingWork,
}) {
  const statusMeta = TASK_STATUS_META[task.status] || { label: task.status, variant: 'neutral' };
  const prioMeta = TASK_PRIORITY_META[task.priority] || { label: task.priority, variant: 'neutral' };
  const assigneeName = task.assignee ? formatPersonName(task.assignee) : 'Unassigned';
  const creatorName = task.creator ? formatPersonName(task.creator) : '—';
  const overdue = isTaskOverdue(task);
  const completedComparison = latestComparison?.status === 'completed' ? latestComparison : null;

  return (
    <aside className="min-w-0 space-y-3.5 lg:col-span-4 lg:sticky lg:top-3 lg:self-start">
      {canExecuteTask && (
        <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
          <header className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
            <h2 className="text-sm font-semibold text-slate-900">Work Status</h2>
            <StatusBadge label={statusMeta.label} variant={statusMeta.variant} />
          </header>
          <div className="space-y-3 p-4">
            <select
              id="sidebar-work-status"
              value={workStatus}
              onChange={(e) => onWorkStatusChange(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800"
            >
              <option value="in_progress">In Progress</option>
              <option value="blocked">Blocked</option>
              <option value="submitted">Ready to Submit</option>
            </select>
            <div className="grid grid-cols-2 gap-2">
              <Button
                size="sm"
                variant="secondary"
                className="w-full"
                loading={isUpdatingWork}
                onClick={onSaveWorkStatus}
              >
                Update Status
              </Button>
              <Button
                size="sm"
                className="w-full"
                loading={isUpdatingWork}
                onClick={onSubmitWork}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Submit Work
              </Button>
            </div>
          </div>
        </section>
      )}

      <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
        <header className="border-b border-slate-100 px-5 py-3">
          <h2 className="text-sm font-semibold text-slate-900">Details</h2>
        </header>

        <dl className="divide-y divide-slate-100/80 px-5 text-sm">
          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="text-xs font-medium text-slate-500">Status</dt>
            <dd>
              <StatusBadge label={statusMeta.label} variant={statusMeta.variant} />
            </dd>
          </div>

          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="text-xs font-medium text-slate-500">Priority</dt>
            <dd>
              <StatusBadge label={prioMeta.label} variant={prioMeta.variant} />
            </dd>
          </div>

          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="shrink-0 text-xs font-medium text-slate-500">Assignee</dt>
            <dd className="flex min-w-0 items-center gap-2 font-medium text-slate-900">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[11px] font-semibold text-white">
                {assigneeName.charAt(0).toUpperCase()}
              </span>
              <span className="truncate">{assigneeName}</span>
            </dd>
          </div>

          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="shrink-0 text-xs font-medium text-slate-500">Assigned By</dt>
            <dd className="flex min-w-0 items-center gap-2 font-medium text-slate-800">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[11px] font-semibold text-slate-700">
                {creatorName.charAt(0).toUpperCase()}
              </span>
              <span className="truncate">{creatorName}</span>
            </dd>
          </div>

          {task.department?.name && (
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-xs font-medium text-slate-500">Department</dt>
              <dd>
                <span
                  className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${getDepartmentPillClass(
                    task.department.name
                  )}`}
                >
                  {task.department.name}
                </span>
              </dd>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="text-xs font-medium text-slate-500">Assigned Date</dt>
            <dd className="tabular-nums text-[13px] font-medium text-slate-700">
              {formatShortDate(task.createdAt)}
            </dd>
          </div>

          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="text-xs font-medium text-slate-500">Due Date</dt>
            <dd
              className={`tabular-nums text-[13px] font-medium ${
                overdue ? 'font-semibold text-rose-600' : 'text-slate-700'
              }`}
            >
              {task.dueDate ? formatShortDate(task.dueDate) : 'No deadline'}
              {overdue ? (
                <span className="ml-1.5 rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                  Overdue
                </span>
              ) : null}
            </dd>
          </div>
        </dl>
      </section>

      {isManager && (
        <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
          <header className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-blue-600" />
              <h2 className="text-sm font-semibold text-slate-900">Version Diff</h2>
            </div>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
              {allFileVersions.length} {allFileVersions.length === 1 ? 'file' : 'files'}
            </span>
          </header>

          <div className="space-y-3 p-4">
            {completedComparison ? (
              <>
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>Latest comparison</span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                    v{completedComparison.sourceVersion?.versionNumber || '?'} → v
                    {completedComparison.targetVersion?.versionNumber || '?'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/75 px-2 py-2">
                    <p className="text-sm font-bold tabular-nums text-emerald-700">
                      +{completedComparison.addedCount}
                    </p>
                    <p className="text-[10.5px] font-medium text-emerald-700">Added</p>
                  </div>
                  <div className="rounded-xl border border-amber-200/80 bg-amber-50/75 px-2 py-2">
                    <p className="text-sm font-bold tabular-nums text-amber-700">
                      ~{completedComparison.modifiedCount}
                    </p>
                    <p className="text-[10.5px] font-medium text-amber-700">Modified</p>
                  </div>
                  <div className="rounded-xl border border-rose-200/80 bg-rose-50/75 px-2 py-2">
                    <p className="text-sm font-bold tabular-nums text-rose-700">
                      -{completedComparison.removedCount}
                    </p>
                    <p className="text-[10.5px] font-medium text-rose-700">Removed</p>
                  </div>
                </div>
                <Button
                  size="sm"
                  className="w-full"
                  onClick={() => onOpenAnalysis(completedComparison.id)}
                >
                  <BarChart3 className="h-3.5 w-3.5" />
                  Open Visual Analysis
                </Button>
              </>
            ) : (
              <p className="text-xs leading-relaxed text-slate-500">
                {latestComparison
                  ? `Comparison is ${latestComparison.status}...`
                  : 'Comparison metrics appear automatically after at least two file versions are uploaded.'}
              </p>
            )}
          </div>
        </section>
      )}
    </aside>
  );
}

export function TaskOverviewWorkspace({ task, isAssignee, isManager }) {
  const { activeOrganization } = useOrganization();
  const orgId = activeOrganization?.organizationId;
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [workStatus, setWorkStatus] = useState(() =>
    task.status === 'blocked' ? 'blocked' : 'in_progress'
  );
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [updateNote, setUpdateNote] = useState('');
  const [actionFeedback, setActionFeedback] = useState({ type: '', text: '' });
  const [fileInputKey, setFileInputKey] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [selectedTab, setSelectedTab] = useState('comments');
  const tabParam = searchParams.get('tab');
  const activeTab =
    tabParam === 'time'
      ? 'time'
      : tabParam === 'dependencies'
        ? 'dependencies'
        : tabParam === 'files'
          ? 'files'
          : selectedTab;
  const [previewState, setPreviewState] = useState(null);

  const selectTab = (tabName) => {
    setSelectedTab(tabName);
    if (searchParams.get('tab')) {
      const next = new URLSearchParams(searchParams);
      next.delete('tab');
      setSearchParams(next, { replace: true });
    }
  };

  const filesQuery = useQuery({
    queryKey: ['task-files', orgId, task.id],
    queryFn: () => fileApi.listTaskFiles(task.id, { limit: 50 }),
    enabled: Boolean(orgId && task.id),
  });

  const comparisonsQuery = useQuery({
    queryKey: ['task-comparisons', orgId, task.id, 'overview'],
    queryFn: () => comparisonApi.listTaskComparisons(task.id, { limit: 50 }),
    enabled: Boolean(orgId && task.id && isManager),
    refetchInterval: (query) => {
      if (!isManager) return false;
      const items = query.state.data?.data || [];
      return items.some((c) => c.status === 'queued' || c.status === 'processing') ? 3000 : false;
    },
  });

  const commentsQuery = useQuery({
    queryKey: ['task-comments', orgId, task.id],
    queryFn: () => collaborationApi.listComments(task.id, { limit: 50 }),
    enabled: Boolean(orgId && task.id),
  });

  const reqsQuery = useQuery({
    queryKey: ['requirements', orgId, 'task', task.id],
    queryFn: () => requirementApi.listRequirements({ taskId: task.id, limit: 50 }),
    enabled: Boolean(orgId && task.id),
  });

  const taskFiles = filesQuery.data?.data || [];
  const primaryWorkingFile = taskFiles.find((f) => f.category === 'employee_working') || null;
  const primaryLatestVersionNumber = Math.max(
    0,
    ...((primaryWorkingFile?.versions || []).map((v) => v.versionNumber || 0))
  );

  const allFileVersions = taskFiles
    .flatMap((tf) =>
      (tf.versions || []).map((v) => ({
        ...v,
        taskFileId: tf.id,
        fileTitle: tf.title,
        category: tf.category,
      }))
    )
    .sort((a, b) => new Date(b.uploadedAt || 0).getTime() - new Date(a.uploadedAt || 0).getTime());

  const comparisons = isManager ? comparisonsQuery.data?.data || [] : [];
  const latestOverallComparison =
    comparisons.find((c) => c.comparisonType === 'previous_vs_latest' && c.status === 'completed') ||
    comparisons.find((c) => c.status === 'completed') ||
    comparisons[0] ||
    null;

  const comments = commentsQuery.data?.data || [];
  const mergedComments = mergeTaskComments(comments, task.approvals || []);
  const latestRevision = findLatestRevisionNote(task);
  const requirementsCount = (reqsQuery.data?.data || []).length;

  const isActiveExecutionStatus = [
    'assigned',
    'accepted',
    'in_progress',
    'blocked',
    'revision_requested',
  ].includes(task.status);
  const canExecuteTask = isAssignee && isActiveExecutionStatus;

  const invalidateAll = async () => {
    await queryClient.invalidateQueries({ queryKey: ['tasks', orgId] });
    await queryClient.invalidateQueries({ queryKey: ['task-files', orgId, task.id] });
    await queryClient.invalidateQueries({ queryKey: ['task-comments', orgId, task.id] });
    if (isManager) {
      await queryClient.invalidateQueries({ queryKey: ['task-comparisons', orgId, task.id] });
    }
  };

  const workUpdateMutation = useMutation({
    mutationFn: async ({ targetStatus }) => {
      let uploadedResults = [];
      const trimmedNote = updateNote.trim();

      if (selectedFiles.length > 0) {
        uploadedResults = await fileApi.uploadWorkingBatch(task.id, {
          files: selectedFiles,
          existingTaskFiles: taskFiles,
          fallbackTitle: `${task.title} Work File`,
          changeDescription: trimmedNote || undefined,
          designateAsReference: false,
        });

        for (const f of selectedFiles) {
          await mirrorFileToMappedFolder(orgId, {
            departmentName: task.department?.name || 'General',
            taskNumber: task.taskNumber,
            relativePath: f.webkitRelativePath || null,
            file: f,
          });
        }
      } else if (trimmedNote) {
        await collaborationApi.createComment(task.id, { body: trimmedNote });
      }

      if (targetStatus) {
        await transitionWorkStatus(task.id, task.status, targetStatus);
      }

      return { uploadedResults, targetStatus, trimmedNote };
    },
    onSuccess: async ({ uploadedResults, targetStatus, trimmedNote }) => {
      const msgParts = [];
      if (uploadedResults.length === 1 && uploadedResults[0]?.version) {
        msgParts.push(`Uploaded v${uploadedResults[0].version.versionNumber}`);
      } else if (uploadedResults.length > 1) {
        msgParts.push(`Uploaded ${uploadedResults.length} files`);
      } else if (trimmedNote) {
        msgParts.push('added note');
      }
      if (targetStatus === 'submitted') {
        msgParts.push('submitted work to manager');
      } else if (targetStatus) {
        msgParts.push(`updated status to ${TASK_STATUS_META[targetStatus]?.label || targetStatus}`);
      }

      setActionFeedback({
        type: 'success',
        text: msgParts.length > 0 ? `${msgParts.join(', ')}.` : 'Work update saved.',
      });
      setSelectedFiles([]);
      setUpdateNote('');
      setFileInputKey((k) => k + 1);
      await invalidateAll();
      await queryClient.invalidateQueries({ queryKey: ['org-files', orgId] });
    },
    onError: (err) => {
      setActionFeedback({ type: 'error', text: extractApiError(err) });
    },
  });

  const handleDownloadVersion = async (taskFileId, versionId) => {
    try {
      const data = await fileApi.getVersionDownloadUrl(task.id, taskFileId, versionId);
      if (data?.downloadUrl) {
        window.open(data.downloadUrl, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      setActionFeedback({ type: 'error', text: extractApiError(err) });
    }
  };

  const openComparisonAnalysis = (comparisonId) => {
    navigate(`/workflow/tasks/${task.id}/analysis/${comparisonId}`);
  };

  return (
    <div className="min-w-0 space-y-4">
      {actionFeedback.text && (
        <Alert variant={actionFeedback.type === 'error' ? 'error' : 'success'}>
          {actionFeedback.text}
        </Alert>
      )}

      {task.status === 'revision_requested' && latestRevision && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200/90 border-l-4 border-l-amber-500 bg-amber-50/85 px-4 py-2.5 text-sm text-amber-950 shadow-2xs">
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
            <AlertTriangle className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-amber-900">
                Revision Requested by {formatPersonName(latestRevision.reviewer)}
              </span>
              {latestRevision.reviewedAt && (
                <span className="rounded-full bg-amber-100/80 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                  {formatDateTime(latestRevision.reviewedAt)}
                </span>
              )}
            </div>
            <p className="mt-0.5 whitespace-pre-wrap text-[13px] leading-relaxed text-amber-900">
              {latestRevision.comments}
            </p>
          </div>
        </div>
      )}

      {!isManager && <ExecutionProgressBar status={task.status} />}

      {!isManager && isAssignee && !isActiveExecutionStatus && (
        <Alert variant="info">
          {task.status === 'completed'
            ? 'This task has been approved and marked completed.'
            : `Current status: ${TASK_STATUS_META[task.status]?.label || task.status}. Submitted to your manager for review.`}
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Primary Chat-First Workspace Column */}
        <div className="min-w-0 space-y-4 lg:col-span-8">
          {/* Chat-First Tabbed Workspace Panel */}
          <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
            <div className="flex flex-nowrap items-center gap-5 overflow-x-auto border-b border-slate-200/80 px-5 custom-scrollbar">
              <button
                type="button"
                onClick={() => selectTab('comments')}
                className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-1 py-3 text-sm font-medium transition ${
                  activeTab === 'comments'
                    ? 'border-blue-600 text-blue-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <MessageSquare className="h-4 w-4 shrink-0" />
                Chat
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    activeTab === 'comments'
                      ? 'bg-blue-50 text-blue-700'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {mergedComments.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => selectTab('files')}
                className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-1 py-3 text-sm font-medium transition ${
                  activeTab === 'files'
                    ? 'border-blue-600 text-blue-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <FileText className="h-4 w-4 shrink-0" />
                Files &amp; Versions
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    activeTab === 'files'
                      ? 'bg-blue-50 text-blue-700'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {allFileVersions.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => selectTab('dependencies')}
                className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-1 py-3 text-sm font-medium transition ${
                  activeTab === 'dependencies'
                    ? 'border-blue-600 text-blue-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Paperclip className="h-4 w-4 shrink-0" />
                Dependencies
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    activeTab === 'dependencies'
                      ? 'bg-blue-50 text-blue-700'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {requirementsCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => selectTab('time')}
                className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-1 py-3 text-sm font-medium transition ${
                  activeTab === 'time'
                    ? 'border-blue-600 text-blue-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Clock className="h-4 w-4 shrink-0" />
                Time Tracker
              </button>
            </div>

            <div className={activeTab === 'comments' ? '' : 'p-4 sm:p-5'}>
              {activeTab === 'comments' ? (
                <TaskChatTimeline
                  task={task}
                  isManager={isManager}
                  taskFiles={taskFiles}
                  comparisons={comparisons}
                  onPreviewVersion={(state) => setPreviewState(state)}
                  onDownloadVersion={handleDownloadVersion}
                  highlightedReqId={searchParams.get('req')}
                />
              ) : activeTab === 'files' ? (
                <div className="space-y-5">
                  {canExecuteTask && (
                    <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/40 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-slate-900">
                          {task.status === 'revision_requested'
                            ? 'Upload Revised Deliverable & Resubmit'
                            : 'Upload Deliverable or Working Folder'}
                        </h3>
                        <span className="rounded bg-white px-2 py-0.5 font-mono text-[11px] font-medium text-slate-600 ring-1 ring-slate-200">
                          Next: v{primaryWorkingFile ? primaryLatestVersionNumber + 1 : 1}
                        </span>
                      </div>

                      <div
                        onDragOver={(e) => {
                          e.preventDefault();
                          setIsDragging(true);
                        }}
                        onDragLeave={() => setIsDragging(false)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setIsDragging(false);
                          const { accepted } = filterUploadableFolderFiles(e.dataTransfer?.files);
                          if (accepted.length > 0) setSelectedFiles(accepted);
                        }}
                        className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border-2 border-dashed px-4 py-3 transition ${
                          isDragging
                            ? 'border-slate-700 bg-slate-100'
                            : 'border-slate-300 bg-white hover:border-slate-400'
                        }`}
                      >
                        <div className="flex flex-wrap items-center gap-2.5">
                          <label
                            htmlFor="overview-work-file"
                            className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50"
                          >
                            <Upload className="h-3.5 w-3.5" />
                            Choose File
                          </label>
                          <label
                            htmlFor="overview-work-folder"
                            className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50"
                          >
                            <FolderUp className="h-3.5 w-3.5" />
                            Upload Folder
                          </label>
                          {selectedFiles.length === 1 ? (
                            <div className="text-xs">
                              <span className="font-medium text-slate-900">
                                {selectedFiles[0].webkitRelativePath || selectedFiles[0].name}
                              </span>{' '}
                              <span className="text-slate-500">
                                ({formatBytes(selectedFiles[0].size)})
                              </span>
                            </div>
                          ) : selectedFiles.length > 1 ? (
                            <div className="text-xs">
                              <span className="font-medium text-slate-900">
                                {selectedFiles.length} files queued
                              </span>{' '}
                              <span className="text-slate-500">
                                ({formatBytes(selectedFiles.reduce((sum, f) => sum + (f.size || 0), 0))})
                              </span>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-500">
                              Drag &amp; drop files or pick a working folder
                            </span>
                          )}
                        </div>

                        {selectedFiles.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedFiles([]);
                              setFileInputKey((k) => k + 1);
                            }}
                            className="text-xs font-medium text-slate-500 hover:text-slate-800"
                          >
                            Clear
                          </button>
                        )}

                        <input
                          key={`file-${fileInputKey}`}
                          id="overview-work-file"
                          type="file"
                          multiple
                          onChange={(e) => {
                            const { accepted } = filterUploadableFolderFiles(e.target.files);
                            setSelectedFiles(accepted);
                          }}
                          className="sr-only"
                        />
                        <input
                          key={`folder-${fileInputKey}`}
                          id="overview-work-folder"
                          type="file"
                          webkitdirectory=""
                          directory=""
                          multiple
                          onChange={(e) => {
                            const { accepted } = filterUploadableFolderFiles(e.target.files);
                            setSelectedFiles(accepted);
                          }}
                          className="sr-only"
                        />
                      </div>

                      <div className="grid gap-3 sm:grid-cols-3">
                        <div>
                          <label
                            htmlFor="overview-work-status"
                            className="mb-1 block text-xs font-medium text-slate-600"
                          >
                            Work Status
                          </label>
                          <select
                            id="overview-work-status"
                            value={workStatus}
                            onChange={(e) => setWorkStatus(e.target.value)}
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
                          >
                            <option value="in_progress">In Progress</option>
                            <option value="blocked">Blocked</option>
                            <option value="submitted">Ready to Submit</option>
                          </select>
                        </div>

                        <div className="sm:col-span-2">
                          <label
                            htmlFor="overview-update-note"
                            className="mb-1 block text-xs font-medium text-slate-600"
                          >
                            {selectedFiles.length > 0 ? 'Version Note (Optional)' : 'Update Note (Optional)'}
                          </label>
                          <input
                            id="overview-update-note"
                            type="text"
                            placeholder={
                              selectedFiles.length > 0
                                ? 'Summary of changes in this upload...'
                                : 'Brief note on status or progress...'
                            }
                            value={updateNote}
                            onChange={(e) => setUpdateNote(e.target.value)}
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-200/70 pt-3">
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={workUpdateMutation.isPending}
                          onClick={() => workUpdateMutation.mutate({ targetStatus: workStatus })}
                        >
                          <Upload className="h-3.5 w-3.5" />
                          Save Update
                        </Button>
                        <Button
                          size="sm"
                          loading={workUpdateMutation.isPending}
                          onClick={() => workUpdateMutation.mutate({ targetStatus: 'submitted' })}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Submit Work
                        </Button>
                      </div>
                    </div>
                  )}

                  {filesQuery.isLoading ? (
                    <LoadingSpinner label="Loading files..." />
                  ) : allFileVersions.length === 0 ? (
                    <p className="py-4 text-sm text-slate-500">No files uploaded yet.</p>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-slate-200">
                      <table className="min-w-full divide-y divide-slate-100 text-xs">
                        <thead className="bg-slate-50/70 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          <tr>
                            <th className="px-4 py-2.5">File</th>
                            <th className="px-4 py-2.5">Uploaded</th>
                            {isManager && <th className="px-4 py-2.5">Diff</th>}
                            <th className="px-4 py-2.5 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 bg-white">
                          {allFileVersions.map((ver, idx) => {
                            const verComparisons = isManager
                              ? comparisons.filter((c) => c.targetVersionId === ver.id)
                              : [];
                            const verCmp =
                              verComparisons.find((c) => c.comparisonType === 'previous_vs_latest') ||
                              verComparisons[0] ||
                              null;

                            return (
                              <tr
                                key={ver.id}
                                onClick={
                                  isManager && verCmp
                                    ? () => openComparisonAnalysis(verCmp.id)
                                    : undefined
                                }
                                className={
                                  isManager && verCmp
                                    ? 'cursor-pointer transition-colors hover:bg-slate-50'
                                    : idx === 0
                                      ? 'bg-slate-50/40'
                                      : undefined
                                }
                              >
                                <td className="px-4 py-3">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-800">
                                      v{ver.versionNumber}
                                    </span>
                                    <span className="font-medium text-slate-900">
                                      {ver.originalFilename}
                                    </span>
                                    {idx === 0 && (
                                      <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200/70">
                                        Latest
                                      </span>
                                    )}
                                    <span className="text-[11px] text-slate-400">
                                      {formatBytes(ver.fileSize)}
                                    </span>
                                  </div>
                                  {ver.changeDescription && (
                                    <p className="mt-1 max-w-md truncate text-[11px] text-slate-500">
                                      {ver.changeDescription}
                                    </p>
                                  )}
                                </td>

                                <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                                  <div className="font-medium">{ver.uploader?.name || 'Team Member'}</div>
                                  <div className="text-[11px] text-slate-400">
                                    {formatDateTime(ver.uploadedAt)}
                                  </div>
                                </td>

                                {isManager && (
                                  <td className="whitespace-nowrap px-4 py-3">
                                    {verCmp ? (
                                      <div className="flex items-center gap-2">
                                        {verCmp.status === 'completed' ? (
                                          <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                                            <span className="text-emerald-700">+{verCmp.addedCount}</span>
                                            <span>/</span>
                                            <span className="text-amber-700">~{verCmp.modifiedCount}</span>
                                            <span>/</span>
                                            <span className="text-rose-700">-{verCmp.removedCount}</span>
                                          </span>
                                        ) : (
                                          <span className="text-[11px] text-indigo-600">{verCmp.status}</span>
                                        )}
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            openComparisonAnalysis(verCmp.id);
                                          }}
                                          className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                                        >
                                          <BarChart3 className="h-3 w-3" />
                                          Analysis
                                        </button>
                                      </div>
                                    ) : (
                                      <span className="text-[11px] text-slate-400">Baseline</span>
                                    )}
                                  </td>
                                )}

                                <td className="whitespace-nowrap px-4 py-3 text-right">
                                  <div className="inline-flex items-center justify-end gap-1.5">
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setPreviewState({
                                          fileItem: {
                                            id: ver.taskFileId,
                                            title: ver.fileTitle || ver.originalFilename,
                                            category: ver.category,
                                          },
                                          version: ver,
                                          comparisonId:
                                            isManager && verCmp?.status === 'completed'
                                              ? verCmp.id
                                              : null,
                                        });
                                      }}
                                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
                                    >
                                      <Eye className="h-3.5 w-3.5" />
                                      Preview
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleDownloadVersion(ver.taskFileId, ver.id);
                                      }}
                                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
                                    >
                                      <Download className="h-3.5 w-3.5" />
                                      Download
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              ) : activeTab === 'dependencies' ? (
                <TaskRequirementsTab taskId={task.id} embedded />
              ) : (
                <TaskTimeTrackingTab taskId={task.id} task={task} />
              )}
            </div>
          </section>
        </div>

        {/* Sticky Sidebar Details Column */}
        <TaskDetailsSidebar
          task={task}
          isManager={isManager}
          allFileVersions={allFileVersions}
          latestComparison={latestOverallComparison}
          onOpenAnalysis={openComparisonAnalysis}
          canExecuteTask={canExecuteTask}
          workStatus={workStatus}
          onWorkStatusChange={setWorkStatus}
          onSaveWorkStatus={() => workUpdateMutation.mutate({ targetStatus: workStatus })}
          onSubmitWork={() => workUpdateMutation.mutate({ targetStatus: 'submitted' })}
          isUpdatingWork={workUpdateMutation.isPending}
        />
      </div>

      <FilePreviewModal
        isOpen={Boolean(previewState)}
        onClose={() => setPreviewState(null)}
        taskId={task.id}
        fileItem={previewState?.fileItem}
        version={previewState?.version}
        isManager={isManager}
        comparisonId={previewState?.comparisonId}
      />
    </div>
  );
}
