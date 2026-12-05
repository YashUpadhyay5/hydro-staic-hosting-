import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  GitCompareArrows,
  RotateCcw,
  Send,
  UploadCloud,
  UserCheck,
  X,
} from 'lucide-react';
import {
  FILE_CATEGORY_META,
  TASK_PRIORITY_META,
  TASK_STATUS_META,
} from '../../constants/tasks.js';
import { useOrganization } from '../../hooks/useOrganization.js';
import { extractApiError } from '../../services/apiClient.js';
import { collaborationApi } from '../../services/collaborationApi.js';
import { comparisonApi } from '../../services/comparisonApi.js';
import { fileApi } from '../../services/fileApi.js';
import { requirementApi } from '../../services/requirementApi.js';
import { taskApi } from '../../services/taskApi.js';
import { TaskChatTimeline } from '../collaboration/TaskChatTimeline.jsx';
import { TaskRequirementsTab } from '../requirements/TaskRequirementsTab.jsx';
import { TaskTimeTrackingTab } from '../time-tracking/TaskTimeTrackingTab.jsx';
import { Alert } from '../../components/common/Alert.jsx';
import { Button } from '../../components/common/Button.jsx';
import { FilePreviewModal } from '../../components/common/FilePreviewModal.jsx';
import { LoadingSpinner } from '../../components/common/LoadingSpinner.jsx';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import {
  formatBytes,
  formatDateTime,
  formatPersonName,
  formatShortDate,
  getDepartmentPillClass,
  isTaskOverdue,
} from '../../utils/fileHelpers.js';
import {
  advanceEmployeeTaskToStatus,
  findLatestRevisionNote,
  mergeTaskComments,
  REVISION_FEEDBACK_PRESETS,
  runManagerReviewDecision,
} from '../../utils/taskHelpers.js';

/**
 * Right-hand slide-over detail drawer wrapper, keying inner state on taskId
 * so switching tasks resets local tabs and upload drafts without setState-in-effect.
 */
export function TaskDrawerPanel({ taskId, onClose }) {
  if (!taskId) return null;
  return <TaskDrawerContent key={taskId} taskId={taskId} onClose={onClose} />;
}

function TaskDrawerContent({ taskId, onClose }) {
  const queryClient = useQueryClient();
  const fileInputRef = useRef(null);
  const { activeOrganization, currentEmployeeId, hasPermission } = useOrganization();
  const orgId = activeOrganization?.organizationId;
  const isManager = hasPermission('task:create');
  const canApprove = hasPermission('task:approve');

  const [activeTab, setActiveTab] = useState('comments');
  const [selectedFile, setSelectedFile] = useState(null);
  const [changeNote, setChangeNote] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [reviewComments, setReviewComments] = useState('');
  const [feedbackBanner, setFeedbackBanner] = useState(null);
  const [previewTarget, setPreviewTarget] = useState(null);

  useEffect(() => {
    const handleKey = (event) => {
      if (event.key === 'Escape' && !previewTarget) {
        onClose?.();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [previewTarget, onClose]);

  const taskQuery = useQuery({
    queryKey: ['task', orgId, taskId],
    queryFn: () => taskApi.getTask(taskId),
    enabled: Boolean(orgId && taskId),
  });

  const filesQuery = useQuery({
    queryKey: ['task-files', orgId, taskId],
    queryFn: () => fileApi.listTaskFiles(taskId, { limit: 50 }),
    enabled: Boolean(orgId && taskId),
  });

  const commentsQuery = useQuery({
    queryKey: ['task-comments', orgId, taskId],
    queryFn: () => collaborationApi.listComments(taskId, { limit: 50 }),
    enabled: Boolean(orgId && taskId),
  });

  const requirementsQuery = useQuery({
    queryKey: ['requirements', orgId, 'task', taskId],
    queryFn: () => requirementApi.listRequirements({ taskId, limit: 50 }),
    enabled: Boolean(orgId && taskId),
  });

  // Strict Role Separation: comparison queries never execute or render for Employees.
  const comparisonsQuery = useQuery({
    queryKey: ['task-comparisons', orgId, taskId],
    queryFn: () => comparisonApi.listTaskComparisons(taskId, { limit: 20 }),
    enabled: Boolean(orgId && taskId && isManager),
  });

  const task = taskQuery.data;
  const files = useMemo(() => filesQuery.data?.data || [], [filesQuery.data]);
  const comparisons = useMemo(
    () => (isManager ? comparisonsQuery.data?.data || [] : []),
    [isManager, comparisonsQuery.data]
  );

  const preferredComparison = useMemo(() => {
    if (!isManager || !comparisons.length) return null;
    return (
      comparisons.find((c) => c.comparisonType === 'previous_vs_latest' && c.status === 'completed') ||
      comparisons.find((c) => c.status === 'completed') ||
      comparisons[0]
    );
  }, [isManager, comparisons]);

  const comparisonIdByFileId = useMemo(() => {
    const map = new Map();
    if (!isManager) return map;
    for (const cmp of comparisons) {
      if (cmp.status === 'completed' && cmp.taskFileId && !map.has(cmp.taskFileId)) {
        map.set(cmp.taskFileId, cmp.id);
      }
    }
    return map;
  }, [isManager, comparisons]);

  const primaryWorkingFile = useMemo(() => {
    return (
      files.find((f) => f.category === 'employee_working') ||
      files.find((f) => f.category !== 'manager_reference') ||
      null
    );
  }, [files]);

  const revisionNote = useMemo(() => findLatestRevisionNote(task), [task]);
  const mergedComments = useMemo(
    () => mergeTaskComments(commentsQuery.data?.data || [], task?.approvals || []),
    [commentsQuery.data, task?.approvals]
  );

  const invalidateDrawerQueries = () => {
    queryClient.invalidateQueries({ queryKey: ['task', orgId, taskId] });
    queryClient.invalidateQueries({ queryKey: ['tasks', orgId] });
    queryClient.invalidateQueries({ queryKey: ['task-files', orgId, taskId] });
    queryClient.invalidateQueries({ queryKey: ['task-comments', orgId, taskId] });
    if (isManager) {
      queryClient.invalidateQueries({ queryKey: ['task-comparisons', orgId, taskId] });
    }
  };

  const uploadWorkMutation = useMutation({
    mutationFn: async ({ targetStatus }) => {
      if (!selectedFile) {
        throw new Error('Choose a file before uploading.');
      }
      await fileApi.uploadTaskFileVersion(taskId, {
        file: selectedFile,
        taskFileId: primaryWorkingFile?.id,
        title: primaryWorkingFile ? undefined : selectedFile.name,
        category: 'employee_working',
        changeDescription: changeNote.trim() || undefined,
      });
      await advanceEmployeeTaskToStatus(taskId, task.status, targetStatus);
    },
    onSuccess: (_data, variables) => {
      setSelectedFile(null);
      setChangeNote('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      setFeedbackBanner({
        variant: 'success',
        message:
          variables.targetStatus === 'submitted'
            ? 'File uploaded and submitted for Manager review.'
            : 'Working draft version saved.',
      });
      invalidateDrawerQueries();
    },
    onError: (err) => {
      setFeedbackBanner({ variant: 'error', message: extractApiError(err) });
    },
  });

  const reviewMutation = useMutation({
    mutationFn: async ({ decision }) => {
      if (decision === 'reject' && !reviewComments.trim()) {
        throw new Error('Please provide clear revision instructions for the assignee.');
      }
      return runManagerReviewDecision(taskId, task.status, decision, reviewComments);
    },
    onSuccess: (_data, variables) => {
      setReviewComments('');
      setFeedbackBanner({
        variant: 'success',
        message:
          variables.decision === 'approve'
            ? 'Work approved and task marked completed.'
            : 'Revision request sent to assignee with feedback.',
      });
      invalidateDrawerQueries();
    },
    onError: (err) => {
      setFeedbackBanner({ variant: 'error', message: extractApiError(err) });
    },
  });

  const handleDownloadVersion = async (fileItem, version) => {
    try {
      const { downloadUrl } = await fileApi.getVersionDownloadUrl(taskId, fileItem.id, version.id);
      if (downloadUrl) {
        window.open(downloadUrl, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      setFeedbackBanner({ variant: 'error', message: extractApiError(err) });
    }
  };

  if (!taskId) return null;

  const statusMeta = TASK_STATUS_META[task?.status] || {
    label: task?.status || 'Loading',
    variant: 'neutral',
  };
  const priorityMeta = TASK_PRIORITY_META[task?.priority] || {
    label: task?.priority || 'Medium',
    variant: 'neutral',
  };
  const isAssignee = Boolean(task && currentEmployeeId && task.assignedToId === currentEmployeeId);
  const isAssigner = Boolean(task && currentEmployeeId && task.createdById === currentEmployeeId);
  const isClosed = Boolean(task && ['completed', 'cancelled'].includes(task.status));
  const canSubmitWork = Boolean(task && !isClosed && (isAssignee || isManager));
  const canReviewNow = Boolean(
    task && canApprove && isAssigner && ['submitted', 'under_review'].includes(task.status)
  );
  const overdue = isTaskOverdue(task);

  const taskRequirementsCount = (requirementsQuery.data?.data || []).length;

  const tabs = [
    { id: 'files', label: `Files (${files.length})` },
    { id: 'dependencies', label: `Dependencies (${taskRequirementsCount})` },
    { id: 'comments', label: `Chat (${mergedComments.length})` },
    { id: 'time', label: 'Time' },
  ];
  if (canReviewNow) {
    tabs.push({ id: 'review', label: 'Review Decision' });
  }

  return (
    <>
      <div
        className="fixed inset-0 z-40 flex justify-end bg-slate-950/35 backdrop-blur-[1px]"
        role="dialog"
        aria-modal="true"
        aria-label="Task quick details"
        onClick={onClose}
      >
        <aside
          className="flex h-full w-full max-w-2xl flex-col border-l border-slate-200 bg-white shadow-2xl"
          onClick={(event) => event.stopPropagation()}
        >
          {/* Drawer Header */}
          <header className="border-b border-slate-200 bg-slate-50/90 px-6 py-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 font-mono text-xs font-semibold text-slate-700">
                    {task?.taskNumber || 'TASK'}
                  </span>
                  {task && <StatusBadge label={statusMeta.label} variant={statusMeta.variant} />}
                  {task && <StatusBadge label={priorityMeta.label} variant={priorityMeta.variant} />}
                  {task?.department?.name && (
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${getDepartmentPillClass(
                        task.department.name
                      )}`}
                    >
                      {task.department.name}
                    </span>
                  )}
                </div>

                <h2 className="mt-2 truncate text-lg font-semibold text-slate-900">
                  {taskQuery.isLoading ? 'Loading task details...' : task?.title || 'Task Details'}
                </h2>

                {task && (
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1.5">
                      <UserCheck className="h-3.5 w-3.5 text-slate-400" />
                      Assignee: <strong className="font-medium text-slate-800">{formatPersonName(task.assignee)}</strong>
                    </span>
                    <span className="text-slate-500">
                      Assigned: {formatShortDate(task.createdAt)}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 ${
                        overdue ? 'font-medium text-rose-700' : 'text-slate-600'
                      }`}
                    >
                      <CalendarClock className="h-3.5 w-3.5" />
                      Due: {task.dueDate ? formatShortDate(task.dueDate) : 'No due date'}
                      {overdue ? ' (Overdue)' : ''}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {task && (
                  <Link
                    to={`/workflow/tasks/${task.id}`}
                    onClick={onClose}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-xs transition hover:bg-slate-50"
                  >
                    Full Page
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close drawer"
                  className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Tabs */}
            <nav className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-slate-200/80 pt-3">
              {tabs.map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      active
                        ? 'bg-slate-800 text-white shadow-xs'
                        : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}

              {isManager && preferredComparison && (
                <Link
                  to={`/workflow/tasks/${taskId}/analysis/${preferredComparison.id}`}
                  onClick={onClose}
                  className="ml-auto inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 shadow-xs transition hover:bg-slate-100"
                >
                  <GitCompareArrows className="h-3.5 w-3.5 text-slate-600" />
                  Analyze Changes
                </Link>
              )}
            </nav>
          </header>

          {/* Drawer Content */}
          <div className="custom-scrollbar min-w-0 flex-1 space-y-5 overflow-y-auto bg-slate-50/40 p-5 sm:p-6">
            {taskQuery.isLoading && <LoadingSpinner label="Loading task workspace..." />}

            {taskQuery.isError && (
              <Alert variant="error" title="Could not load task">
                {extractApiError(taskQuery.error)}
              </Alert>
            )}

            {feedbackBanner && (
              <Alert variant={feedbackBanner.variant}>{feedbackBanner.message}</Alert>
            )}

            {task && task.description && activeTab === 'files' && (
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                  Task Brief
                </p>
                <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">
                  {task.description}
                </p>
              </div>
            )}

            {task && revisionNote && (
              <Alert
                variant="warning"
                title={`Manager Revision Requested${
                  revisionNote.reviewer ? ` by ${formatPersonName(revisionNote.reviewer)}` : ''
                }`}
              >
                <p className="text-sm leading-relaxed">{revisionNote.comments}</p>
                {revisionNote.reviewedAt && (
                  <p className="mt-1 text-xs opacity-80">
                    {formatDateTime(revisionNote.reviewedAt)}
                  </p>
                )}
              </Alert>
            )}

            {/* FILES & HANDOFF TAB */}
            {task && activeTab === 'files' && (
              <div className="space-y-5">
                {/* Manager-only Quick Delta Card */}
                {isManager && preferredComparison && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                    <div>
                      <p className="text-xs font-semibold text-slate-800">
                        Latest Version Comparison ({preferredComparison.status})
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                        <span className="rounded bg-emerald-50 px-2 py-0.5 font-medium text-emerald-800 ring-1 ring-emerald-200/80">
                          +{preferredComparison.addedCount ?? 0} added
                        </span>
                        <span className="rounded bg-amber-50 px-2 py-0.5 font-medium text-amber-800 ring-1 ring-amber-200/80">
                          ~{preferredComparison.modifiedCount ?? 0} modified
                        </span>
                        <span className="rounded bg-rose-50 px-2 py-0.5 font-medium text-rose-800 ring-1 ring-rose-200/80">
                          -{preferredComparison.removedCount ?? 0} removed
                        </span>
                      </div>
                    </div>
                    <Link
                      to={`/workflow/tasks/${task.id}/analysis/${preferredComparison.id}`}
                      onClick={onClose}
                    >
                      <Button size="sm" variant="primary">
                        <GitCompareArrows className="h-3.5 w-3.5" />
                        Open Visual Analysis
                      </Button>
                    </Link>
                  </div>
                )}

                {/* Upload Dropzone for Employee / Active Execution */}
                {canSubmitWork && (
                  <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-slate-900">
                        {primaryWorkingFile
                          ? `Upload New Version (${primaryWorkingFile.title})`
                          : 'Upload Work Deliverable'}
                      </h3>
                      <span className="text-xs text-slate-500">
                        {task.status === 'revision_requested'
                          ? 'Upload revised file & resubmit'
                          : 'Drag & drop or browse'}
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
                        const dropped = e.dataTransfer?.files?.[0];
                        if (dropped) setSelectedFile(dropped);
                      }}
                      onClick={() => fileInputRef.current?.click()}
                      className={`mt-3 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-5 text-center transition ${
                        isDragging
                          ? 'border-slate-700 bg-slate-100'
                          : 'border-slate-300 bg-slate-50/70 hover:border-slate-400 hover:bg-slate-100/70'
                      }`}
                    >
                      <input
                        ref={fileInputRef}
                        type="file"
                        className="hidden"
                        onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                      />
                      <UploadCloud className="h-6 w-6 text-slate-500" />
                      <p className="mt-2 text-sm font-medium text-slate-800">
                        {selectedFile
                          ? `${selectedFile.name} (${formatBytes(selectedFile.size)})`
                          : 'Drop file here or click to select'}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Excel (.xlsx), CSV, PDF, Word, images, or text documents
                      </p>
                    </div>

                    {selectedFile && (
                      <div className="mt-3 space-y-3">
                        <input
                          type="text"
                          value={changeNote}
                          onChange={(e) => setChangeNote(e.target.value)}
                          placeholder="Short summary of changes in this version..."
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-slate-500 focus:outline-none"
                        />
                        <div className="flex flex-wrap justify-end gap-2">
                          <Button
                            variant="secondary"
                            size="sm"
                            loading={uploadWorkMutation.isPending}
                            onClick={() => uploadWorkMutation.mutate({ targetStatus: 'in_progress' })}
                          >
                            Save Draft
                          </Button>
                          <Button
                            variant="primary"
                            size="sm"
                            loading={uploadWorkMutation.isPending}
                            onClick={() => uploadWorkMutation.mutate({ targetStatus: 'submitted' })}
                          >
                            <Send className="h-3.5 w-3.5" />
                            Upload & Submit for Review
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Existing Work Files & Version History */}
                <div className="space-y-3">
                  <h3 className="text-xs font-semibold tracking-wider text-slate-500 uppercase">
                    Attached Work Files & Versions
                  </h3>

                  {filesQuery.isLoading && <LoadingSpinner label="Loading files..." />}

                  {!filesQuery.isLoading && files.length === 0 && (
                    <div className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-500">
                      No files attached to this task yet.
                    </div>
                  )}

                  {files.map((fileItem) => {
                    const catMeta = FILE_CATEGORY_META[fileItem.category] || {
                      label: fileItem.category || 'Document',
                      variant: 'neutral',
                    };
                    const cmpId = isManager ? comparisonIdByFileId.get(fileItem.id) || null : null;

                    return (
                      <div
                        key={fileItem.id}
                        className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-2.5">
                          <div className="flex min-w-0 items-center gap-2">
                            <FileText className="h-4 w-4 shrink-0 text-slate-500" />
                            <span className="truncate text-sm font-semibold text-slate-800">
                              {fileItem.title}
                            </span>
                            <StatusBadge label={catMeta.label} variant={catMeta.variant} />
                          </div>
                          <span className="text-xs text-slate-500">
                            {fileItem.versionCount || fileItem.versions?.length || 0} version(s)
                          </span>
                        </div>

                        <div className="divide-y divide-slate-100">
                          {(fileItem.versions || []).map((ver) => (
                            <div
                              key={ver.id}
                              className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs hover:bg-slate-50/60"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="rounded bg-slate-200/70 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                                    v{ver.versionNumber}
                                  </span>
                                  <span className="truncate font-medium text-slate-800">
                                    {ver.originalFilename}
                                  </span>
                                  {ver.isReferenceVersion && (
                                    <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 ring-1 ring-amber-200">
                                      Reference
                                    </span>
                                  )}
                                </div>
                                <p className="mt-0.5 text-slate-500">
                                  {formatBytes(ver.fileSize)} • {formatDateTime(ver.uploadedAt)}
                                  {ver.uploader ? ` • ${formatPersonName(ver.uploader)}` : ''}
                                </p>
                                {ver.changeDescription && (
                                  <p className="mt-1 text-slate-600">{ver.changeDescription}</p>
                                )}
                              </div>

                              <div className="flex shrink-0 items-center gap-1.5">
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() =>
                                    setPreviewTarget({
                                      fileItem,
                                      version: ver,
                                      comparisonId: cmpId,
                                    })
                                  }
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                  Preview
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => handleDownloadVersion(fileItem, ver)}
                                  aria-label={`Download ${ver.originalFilename}`}
                                >
                                  <Download className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* DEPENDENCIES TAB */}
            {task && activeTab === 'dependencies' && <TaskRequirementsTab taskId={task.id} />}

            {/* TIME TRACKER TAB */}
            {task && activeTab === 'time' && <TaskTimeTrackingTab taskId={task.id} task={task} />}

            {/* CHAT & UNIFIED EVENT STREAM TAB */}
            {task && activeTab === 'comments' && (
              <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                <TaskChatTimeline
                  variant="drawer"
                  task={task}
                  isManager={isManager}
                  taskFiles={files}
                  comparisons={comparisons}
                  onPreviewVersion={(state) =>
                    setPreviewTarget({
                      fileItem: state.fileItem,
                      version: state.version,
                      comparisonId: state.comparisonId,
                    })
                  }
                  onDownloadVersion={(fileId, versionId) =>
                    handleDownloadVersion({ id: fileId }, { id: versionId })
                  }
                />
              </div>
            )}

            {/* MANAGER REVIEW TAB */}
            {task && activeTab === 'review' && canReviewNow && (
              <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Manager Review & Decision
                  </h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Inspect the submitted file changes before signing off or sending structured
                    revision feedback.
                  </p>
                </div>

                {isManager && preferredComparison && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
                    <div className="flex flex-wrap items-center gap-2 text-slate-700">
                      <span className="font-medium">Comparison Delta:</span>
                      <span className="text-emerald-700 font-medium">
                        +{preferredComparison.addedCount ?? 0} added
                      </span>
                      <span className="text-amber-700 font-medium">
                        ~{preferredComparison.modifiedCount ?? 0} modified
                      </span>
                      <span className="text-rose-700 font-medium">
                        -{preferredComparison.removedCount ?? 0} removed
                      </span>
                    </div>
                    <Link
                      to={`/workflow/tasks/${task.id}/analysis/${preferredComparison.id}`}
                      onClick={onClose}
                      className="font-medium text-slate-800 underline hover:text-slate-950"
                    >
                      Open Visual Analysis
                    </Link>
                  </div>
                )}

                <div>
                  <p className="mb-2 text-xs font-medium text-slate-700">
                    Quick Feedback Presets
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {REVISION_FEEDBACK_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() =>
                          setReviewComments((prev) => (prev.trim() ? `${prev.trim()}\n${preset}` : preset))
                        }
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-left text-xs text-slate-700 transition hover:border-slate-300 hover:bg-slate-100"
                      >
                        + {preset}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    Review Feedback / Sign-off Notes
                  </label>
                  <textarea
                    rows={4}
                    value={reviewComments}
                    onChange={(e) => setReviewComments(e.target.value)}
                    placeholder="Enter revision instructions (required when requesting revision) or optional approval remarks..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-slate-500 focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={reviewMutation.isPending}
                    onClick={() => reviewMutation.mutate({ decision: 'reject' })}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Request Revision
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    loading={reviewMutation.isPending}
                    onClick={() => reviewMutation.mutate({ decision: 'approve' })}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Approve Work
                  </Button>
                </div>

                {!reviewComments.trim() && (
                  <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                    Revision requests require clear feedback so the assignee knows what to fix.
                  </p>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>

      <FilePreviewModal
        isOpen={Boolean(previewTarget)}
        onClose={() => setPreviewTarget(null)}
        taskId={taskId}
        fileItem={previewTarget?.fileItem}
        version={previewTarget?.version}
        isManager={isManager}
        comparisonId={previewTarget?.comparisonId}
      />
    </>
  );
}
