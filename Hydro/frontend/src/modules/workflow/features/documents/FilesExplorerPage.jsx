import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  FolderSync,
  FolderUp,
  GitPullRequest,
  Image as ImageIcon,
  RotateCcw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert } from '../../components/common/Alert.jsx';
import { Button } from '../../components/common/Button.jsx';
import { Card } from '../../components/common/Card.jsx';
import { EmptyState } from '../../components/common/EmptyState.jsx';
import { FilePreviewModal } from '../../components/common/FilePreviewModal.jsx';
import { PageHeader, SegmentedTabs } from '../../components/common/HydroUI.jsx';
import { LoadingSpinner } from '../../components/common/LoadingSpinner.jsx';
import { useOrganization } from '../../hooks/useOrganization.js';
import { extractApiError } from '../../services/apiClient.js';
import { fileApi } from '../../services/fileApi.js';
import { messageApi } from '../../services/messageApi.js';
import { requirementApi } from '../../services/requirementApi.js';
import { taskApi } from '../../services/taskApi.js';
import { formatBytes, formatDateTime, getFileExtension } from '../../utils/fileHelpers.js';
import {
  clearSavedDirectoryHandle,
  filterUploadableFolderFiles,
  getSavedDirectoryHandle,
  isLocalFolderPickerSupported,
  mirrorFileToMappedFolder,
  pickAndSaveDirectoryHandle,
} from '../../utils/localFolderSync.js';
import { runManagerReviewDecision } from '../../utils/taskHelpers.js';
import { RaiseRequirementForm } from '../requirements/RaiseRequirementForm.jsx';
import { FilesTreeSidebar } from './FilesTreeSidebar.jsx';

function getFileVisualStyle(filename = '') {
  const ext = getFileExtension(filename);
  if (['xlsx', 'xls', 'xlsm', 'csv'].includes(ext)) {
    return {
      Icon: FileSpreadsheet,
      boxClass: 'bg-emerald-50 text-emerald-700 ring-emerald-200/80',
    };
  }
  if (['doc', 'docx', 'txt', 'md'].includes(ext)) {
    return {
      Icon: FileText,
      boxClass: 'bg-indigo-50 text-indigo-700 ring-indigo-200/80',
    };
  }
  if (ext === 'pdf') {
    return {
      Icon: FileText,
      boxClass: 'bg-rose-50 text-rose-700 ring-rose-200/80',
    };
  }
  if (['png', 'jpg', 'jpeg', 'webp', 'svg', 'gif'].includes(ext)) {
    return {
      Icon: ImageIcon,
      boxClass: 'bg-amber-50 text-amber-700 ring-amber-200/80',
    };
  }
  return {
    Icon: FileText,
    boxClass: 'bg-slate-100 text-slate-600 ring-slate-200/80',
  };
}

function getFolderBreadcrumb(item, mappedFolderName) {
  const parts = (item.logicalPath || '').split('/').filter(Boolean);
  if (parts.length > 1 && parts[parts.length - 1] === item.filename) {
    parts.pop();
  }
  const base = mappedFolderName ? [mappedFolderName, ...parts] : parts;
  return base.join(' / ');
}

export function FilesExplorerPage() {
  const { activeOrganization, currentEmployeeId, hasPermission } = useOrganization();
  const orgId = activeOrganization?.organizationId;
  const queryClient = useQueryClient();
  const isManager = hasPermission('task:create') || hasPermission('task:approve');
  const canUpload = hasPermission('file:upload');
  const canRequestInfo = hasPermission('requirement:create');

  const [selectedNode, setSelectedNode] = useState({ type: 'all' });
  const [searchTerm, setSearchTerm] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [copiedId, setCopiedId] = useState('');
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  // Upload folder / files panel state
  const [showUploadPanel, setShowUploadPanel] = useState(false);
  const [uploadTaskId, setUploadTaskId] = useState('');
  const [queuedFiles, setQueuedFiles] = useState([]);
  const [uploadNote, setUploadNote] = useState('');
  const [uploadInputKey, setUploadInputKey] = useState(0);

  // Local PC folder handle mapping (Chrome/Edge File System Access API)
  const [mappedFolderName, setMappedFolderName] = useState('');

  // Modal states: File preview & inline missing-info request / manager revision
  const [previewTarget, setPreviewTarget] = useState(null);
  const [requestFileItem, setRequestFileItem] = useState(null);
  const [revisionTaskItem, setRevisionTaskItem] = useState(null);
  const [revisionNote, setRevisionNote] = useState('');

  useEffect(() => {
    if (!orgId) return;
    getSavedDirectoryHandle(orgId).then((handle) => {
      if (handle?.name) setMappedFolderName(handle.name);
    });
  }, [orgId]);

  const filesQuery = useQuery({
    queryKey: ['org-files', orgId],
    queryFn: () => fileApi.listOrganizationFiles({ limit: 200 }),
    enabled: Boolean(orgId),
  });

  const tasksQuery = useQuery({
    queryKey: ['tasks', orgId, 'files-upload-selector'],
    queryFn: () => taskApi.listTasks({ limit: 100 }),
    enabled: Boolean(orgId && canUpload && showUploadPanel),
  });

  const allFiles = useMemo(() => filesQuery.data?.data || [], [filesQuery.data]);
  const availableTasks = useMemo(
    () => (tasksQuery.data?.data || []).filter((t) => !['completed', 'cancelled'].includes(t.status)),
    [tasksQuery.data]
  );

  const visibleFiles = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return allFiles.filter((item) => {
      if (sourceFilter !== 'all') {
        if (sourceFilter === 'task' && item.sourceType !== 'task_version') return false;
        if (sourceFilter === 'requirement' && item.sourceType !== 'requirement_attachment') return false;
        if (sourceFilter === 'message' && item.sourceType !== 'message_attachment') return false;
      }

      if (selectedNode.type === 'department') {
        if ((item.departmentName || 'General') !== selectedNode.departmentName) return false;
      } else if (selectedNode.type === 'folder') {
        if ((item.departmentName || 'General') !== selectedNode.deptName) return false;
        const itemFolderKey = item.taskNumber || item.subfolder || 'General Files';
        if (itemFolderKey !== selectedNode.name) return false;
      }

      if (!q) return true;
      const hay = [
        item.filename,
        item.logicalPath,
        item.taskNumber,
        item.taskTitle,
        item.departmentName,
        item.uploader?.name,
        item.changeDescription,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [allFiles, sourceFilter, selectedNode, searchTerm]);

  const uploadBatchMutation = useMutation({
    mutationFn: async () => {
      const targetTask = availableTasks.find((t) => t.id === uploadTaskId);
      if (!targetTask) throw new Error('Please choose a task to attach this folder/files to.');
      if (queuedFiles.length === 0) throw new Error('Please select at least one file or folder.');

      const existingRes = await fileApi.listTaskFiles(uploadTaskId, { limit: 100 });
      const existingTaskFiles = existingRes?.data || [];

      const uploaded = await fileApi.uploadWorkingBatch(uploadTaskId, {
        files: queuedFiles,
        existingTaskFiles,
        fallbackTitle: `${targetTask.title} Work File`,
        changeDescription: uploadNote.trim() || undefined,
      });

      let mirroredCount = 0;
      for (const f of queuedFiles) {
        const res = await mirrorFileToMappedFolder(orgId, {
          departmentName: targetTask.department?.name || 'General',
          taskNumber: targetTask.taskNumber,
          relativePath: f.webkitRelativePath || null,
          file: f,
        });
        if (res.mirrored) mirroredCount += 1;
      }

      return { uploadedCount: uploaded.length, mirroredCount, taskNumber: targetTask.taskNumber };
    },
    onSuccess: async ({ uploadedCount, mirroredCount, taskNumber }) => {
      const syncMsg = mirroredCount > 0 ? ` and synced ${mirroredCount} to ${mappedFolderName}` : '';
      setFeedback({
        type: 'success',
        text: `Uploaded ${uploadedCount} ${uploadedCount === 1 ? 'file' : 'files'} to ${taskNumber}${syncMsg}.`,
      });
      setQueuedFiles([]);
      setUploadNote('');
      setShowUploadPanel(false);
      setUploadInputKey((k) => k + 1);
      await queryClient.invalidateQueries({ queryKey: ['org-files', orgId] });
      await queryClient.invalidateQueries({ queryKey: ['tasks', orgId] });
      await queryClient.invalidateQueries({ queryKey: ['task-files', orgId] });
    },
    onError: (err) => setFeedback({ type: 'error', text: extractApiError(err) }),
  });

  const reviewMutation = useMutation({
    mutationFn: async ({ taskId, taskStatus, decision, comments }) => {
      return runManagerReviewDecision(taskId, taskStatus, decision, comments);
    },
    onSuccess: async (_data, vars) => {
      setFeedback({
        type: 'success',
        text: vars.decision === 'approve' ? 'Task deliverable approved.' : 'Revision feedback sent.',
      });
      setRevisionTaskItem(null);
      setRevisionNote('');
      await queryClient.invalidateQueries({ queryKey: ['org-files', orgId] });
      await queryClient.invalidateQueries({ queryKey: ['tasks', orgId] });
    },
    onError: (err) => setFeedback({ type: 'error', text: extractApiError(err) }),
  });

  const resolveItemDownload = async (item) => {
    if (item.sourceType === 'task_version') {
      return fileApi.getVersionDownloadUrl(item.taskId, item.taskFileId, item.versionId);
    }
    if (item.sourceType === 'requirement_attachment') {
      return requirementApi.getAttachmentDownloadUrl(item.requirementId, item.attachmentId);
    }
    return messageApi.getAttachmentDownloadUrl(item.messageId);
  };

  const handleDownload = async (item) => {
    try {
      const data = await resolveItemDownload(item);
      if (data?.downloadUrl) {
        window.open(data.downloadUrl, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      setFeedback({ type: 'error', text: extractApiError(err) });
    }
  };

  const handleCopyPath = async (item) => {
    try {
      const pathText = mappedFolderName
        ? `${mappedFolderName}/${item.logicalPath}`
        : item.logicalPath;
      await navigator.clipboard.writeText(pathText);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId(''), 1800);
    } catch {
      setFeedback({ type: 'error', text: 'Unable to copy path to clipboard.' });
    }
  };

  const handleMapPcFolder = async () => {
    try {
      if (!isLocalFolderPickerSupported()) {
        setFeedback({
          type: 'error',
          text: 'Direct PC folder mapping requires Chrome or Edge outside restricted iframes; you can still upload folders using "Upload Folder".',
        });
        return;
      }
      const handle = await pickAndSaveDirectoryHandle(orgId);
      setMappedFolderName(handle.name);
      setFeedback({
        type: 'success',
        text: `Mapped local PC folder "${handle.name}". Uploaded task files will auto-sync under <${handle.name}>/<Department>/<TaskID>/.`,
      });
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setFeedback({ type: 'error', text: err?.message || 'Could not map local folder.' });
      }
    }
  };

  const handleClearPcFolder = async () => {
    await clearSavedDirectoryHandle(orgId);
    setMappedFolderName('');
  };

  const selectedTaskObj = availableTasks.find((t) => t.id === uploadTaskId) || null;
  const suggestedPath = selectedTaskObj
    ? `${mappedFolderName || 'WorkspaceRoot'}/${selectedTaskObj.department?.name || 'General'}/${selectedTaskObj.taskNumber}/`
    : '';

  return (
    <div className="space-y-4">
      <PageHeader
        title="Files & Folders"
        subtitle="Central folder explorer across deliverables, requests, and shared team attachments."
        actions={
          <>
            {mappedFolderName ? (
              <div className="inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-1.5 text-xs font-medium text-emerald-800">
                <FolderSync className="h-3.5 w-3.5" />
                <span>PC Folder: {mappedFolderName}</span>
                <button
                  type="button"
                  onClick={handleClearPcFolder}
                  className="rounded p-0.5 text-emerald-700 hover:bg-emerald-100"
                  title="Unlink local PC folder"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ) : (
              <Button size="sm" variant="secondary" onClick={handleMapPcFolder}>
                <FolderSync className="h-4 w-4" />
                Map PC Folder
              </Button>
            )}

            {canUpload && (
              <Button size="sm" onClick={() => setShowUploadPanel((v) => !v)}>
                <FolderUp className="h-4 w-4" />
                Upload Working Folder
              </Button>
            )}
          </>
        }
      />

      {feedback.text && (
        <Alert variant={feedback.type === 'error' ? 'error' : 'success'}>{feedback.text}</Alert>
      )}

      {/* Collapsible Upload Working Folder Panel */}
      {showUploadPanel && canUpload && (
        <Card
          title="Upload Working Folder or Deliverable Files"
          subtitle="Select a task and upload an entire folder or multiple files — existing filenames automatically bump to the next version."
        >
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="explorer-upload-task"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Target Task *
                </label>
                <select
                  id="explorer-upload-task"
                  value={uploadTaskId}
                  onChange={(e) => setUploadTaskId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  <option value="">Select open task...</option>
                  {availableTasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.taskNumber} — {t.title}
                    </option>
                  ))}
                </select>
                {suggestedPath && (
                  <p className="mt-1 font-mono text-[11px] text-slate-500">
                    Folder target: {suggestedPath}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="explorer-upload-note"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Upload Note (Optional)
                </label>
                <input
                  id="explorer-upload-note"
                  type="text"
                  value={uploadNote}
                  onChange={(e) => setUploadNote(e.target.value)}
                  placeholder="Summary of changes in this folder upload..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border-2 border-dashed border-slate-300 bg-slate-50/70 px-4 py-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <label
                  htmlFor="explorer-folder-picker"
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 shadow-2xs hover:bg-slate-50"
                >
                  <FolderUp className="h-3.5 w-3.5" />
                  Select Working Folder
                </label>
                <label
                  htmlFor="explorer-files-picker"
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 shadow-2xs hover:bg-slate-50"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Select Files
                </label>

                {queuedFiles.length > 0 ? (
                  <span className="text-xs font-medium text-slate-800">
                    {queuedFiles.length} {queuedFiles.length === 1 ? 'file' : 'files'} ready (
                    {formatBytes(queuedFiles.reduce((acc, f) => acc + (f.size || 0), 0))})
                  </span>
                ) : (
                  <span className="text-xs text-slate-500">
                    Supports nested subfolders and common document formats
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {queuedFiles.length > 0 && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setQueuedFiles([]);
                      setUploadInputKey((k) => k + 1);
                    }}
                  >
                    Clear
                  </Button>
                )}
                <Button
                  size="sm"
                  loading={uploadBatchMutation.isPending}
                  disabled={!uploadTaskId || queuedFiles.length === 0}
                  onClick={() => uploadBatchMutation.mutate()}
                >
                  Upload Now
                </Button>
              </div>

              <input
                key={`exp-folder-${uploadInputKey}`}
                id="explorer-folder-picker"
                type="file"
                webkitdirectory=""
                directory=""
                multiple
                onChange={(e) => {
                  const { accepted } = filterUploadableFolderFiles(e.target.files);
                  setQueuedFiles(accepted);
                }}
                className="sr-only"
              />
              <input
                key={`exp-files-${uploadInputKey}`}
                id="explorer-files-picker"
                type="file"
                multiple
                onChange={(e) => {
                  const { accepted } = filterUploadableFolderFiles(e.target.files);
                  setQueuedFiles(accepted);
                }}
                className="sr-only"
              />
            </div>
          </div>
        </Card>
      )}

      {/* Request Missing Info on Specific File Panel */}
      {requestFileItem && canRequestInfo && (
        <Card
          title={`Request Missing Info — ${requestFileItem.filename}`}
          subtitle="Tag any colleague or manager to request missing data or updated files."
        >
          <RaiseRequirementForm
            key={requestFileItem.id}
            fixedTaskId={requestFileItem.taskId || null}
            defaultTitle={`Missing info for ${requestFileItem.filename}`}
            defaultDescription={`Regarding file: ${requestFileItem.logicalPath}`}
            onSuccess={async () => {
              setRequestFileItem(null);
              setFeedback({
                type: 'success',
                text: `Missing-info request sent for ${requestFileItem.filename}.`,
              });
              await queryClient.invalidateQueries({ queryKey: ['requirements', orgId] });
            }}
            onCancel={() => setRequestFileItem(null)}
          />
        </Card>
      )}

      {/* Quick Inline Manager Revision Prompt */}
      {revisionTaskItem && isManager && (
        <Card title={`Request Revision — ${revisionTaskItem.taskNumber}`}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              reviewMutation.mutate({
                taskId: revisionTaskItem.taskId,
                taskStatus: revisionTaskItem.taskStatus,
                decision: 'reject',
                comments: revisionNote,
              });
            }}
            className="space-y-3"
          >
            <input
              type="text"
              required
              minLength={3}
              value={revisionNote}
              onChange={(e) => setRevisionNote(e.target.value)}
              placeholder={`Describe required changes for ${revisionTaskItem.filename}...`}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="flex gap-2">
              <Button type="submit" size="sm" variant="danger" loading={reviewMutation.isPending}>
                Send Revision Request
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setRevisionTaskItem(null)}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Dual Folder Tree + Searchable File Register */}
      {filesQuery.isLoading ? (
        <LoadingSpinner label="Loading workspace files..." />
      ) : filesQuery.isError ? (
        <Alert variant="error">{extractApiError(filesQuery.error)}</Alert>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <FilesTreeSidebar
            items={allFiles}
            selectedNode={selectedNode}
            onSelectNode={setSelectedNode}
          />

          <section className="rounded-xl border border-slate-200 bg-white shadow-xs lg:col-span-9">
            {/* Search & Source Filter Bar */}
            <div className="flex flex-col justify-between gap-3 border-b border-slate-100 px-5 py-3.5 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search filenames, paths, tasks, or uploaders..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50/70 py-1.5 pr-3 pl-9 text-sm text-slate-800 placeholder:text-slate-400 focus:border-slate-400 focus:bg-white focus:outline-none"
                />
              </div>

              <SegmentedTabs
                value={sourceFilter}
                onChange={setSourceFilter}
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'task', label: 'Deliverables' },
                  { value: 'requirement', label: 'Requests' },
                  { value: 'message', label: 'Chat' },
                ]}
              />
            </div>

            {visibleFiles.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={FileText}
                  title="No files in this folder"
                  description="Try clearing search filters or upload a working folder above."
                />
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <span>
                    Files ({visibleFiles.length})
                  </span>
                  <span className="hidden sm:inline">Actions</span>
                </div>

                <div className="divide-y divide-slate-100">
                  {visibleFiles.map((item) => {
                    const canReviewFile =
                      hasPermission('task:approve') &&
                      Boolean(currentEmployeeId && item.taskCreatedById === currentEmployeeId) &&
                      item.sourceType === 'task_version' &&
                      ['submitted', 'under_review'].includes(item.taskStatus);
                    const { Icon: TypeIcon, boxClass } = getFileVisualStyle(item.filename);
                    const folderBreadcrumb = getFolderBreadcrumb(item, mappedFolderName);

                    return (
                      <div
                        key={item.id}
                        className="px-5 py-3.5 transition-colors hover:bg-slate-50/70"
                      >
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                          {/* File Identity & Folder Location */}
                          <div className="flex min-w-0 flex-1 items-start gap-3.5">
                            <div
                              className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset ${boxClass}`}
                            >
                              <TypeIcon className="h-4 w-4" />
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="truncate text-sm font-semibold text-slate-900">
                                  {item.filename}
                                </span>
                                {item.versionNumber && (
                                  <span
                                    className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold ${
                                      item.isLatestVersion
                                        ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80'
                                        : 'bg-slate-100 text-slate-600'
                                    }`}
                                  >
                                    v{item.versionNumber}
                                    {item.isLatestVersion ? ' · Latest' : ''}
                                  </span>
                                )}
                                {canReviewFile && (
                                  <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200/80">
                                    Needs Review
                                  </span>
                                )}
                              </div>

                              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                                <span className="inline-flex items-center gap-1 rounded bg-slate-100/90 px-1.5 py-0.5 font-mono text-[11px] text-slate-600">
                                  <span className="max-w-[260px] truncate">{folderBreadcrumb}</span>
                                  <button
                                    type="button"
                                    onClick={() => handleCopyPath(item)}
                                    className="ml-0.5 inline-flex items-center rounded p-0.5 text-slate-400 transition hover:bg-white hover:text-slate-800"
                                    title="Copy full file path"
                                  >
                                    {copiedId === item.id ? (
                                      <Check className="h-3 w-3 text-emerald-600" />
                                    ) : (
                                      <Copy className="h-3 w-3" />
                                    )}
                                  </button>
                                </span>
                                <span className="text-slate-300">•</span>
                                <span>{formatBytes(item.fileSize)}</span>
                                <span className="text-slate-300">•</span>
                                <span>
                                  <strong className="font-medium text-slate-700">
                                    {item.uploader?.name || 'Team Member'}
                                  </strong>{' '}
                                  · {formatDateTime(item.uploadedAt)}
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* Single-Line Segmented Action Toolbar */}
                          <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
                            <div className="inline-flex h-8 items-center divide-x divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 shadow-2xs">
                              <button
                                type="button"
                                onClick={() => setPreviewTarget(item)}
                                className="inline-flex h-full items-center gap-1.5 px-3 transition hover:bg-slate-50 hover:text-slate-900"
                              >
                                <Eye className="h-3.5 w-3.5 text-slate-500" />
                                Preview
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownload(item)}
                                className="inline-flex h-full items-center px-2.5 transition hover:bg-slate-50 hover:text-slate-900"
                                title="Download file"
                                aria-label={`Download ${item.filename}`}
                              >
                                <Download className="h-3.5 w-3.5 text-slate-500" />
                              </button>
                              {canRequestInfo && (
                                <button
                                  type="button"
                                  onClick={() => setRequestFileItem(item)}
                                  className="inline-flex h-full items-center gap-1 px-2.5 transition hover:bg-indigo-50/70 hover:text-indigo-700"
                                  title="Request Missing Info on This File"
                                >
                                  <GitPullRequest className="h-3.5 w-3.5 text-slate-500" />
                                  <span>Ask</span>
                                </button>
                              )}
                            </div>

                            {isManager && item.comparisonId && (
                              <Link
                                to={`/workflow/tasks/${item.taskId}/analysis/${item.comparisonId}`}
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-medium text-white shadow-2xs transition hover:bg-slate-800"
                              >
                                <BarChart3 className="h-3.5 w-3.5" />
                                Diff
                              </Link>
                            )}
                          </div>
                        </div>

                        {/* Clean Manager Review Strip when awaiting review */}
                        {canReviewFile && (
                          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200/80 bg-amber-50/60 px-3.5 py-2 sm:ml-12">
                            <span className="text-xs font-medium text-amber-900">
                              Submitted deliverable for{' '}
                              <span className="font-mono font-semibold">{item.taskNumber}</span>{' '}
                              awaiting sign-off
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setRevisionTaskItem(item);
                                  setRevisionNote('');
                                }}
                                className="inline-flex h-7 items-center gap-1.5 rounded-md border border-amber-300 bg-white px-2.5 text-xs font-medium text-amber-900 transition hover:bg-amber-50"
                              >
                                <RotateCcw className="h-3 w-3" />
                                Request Revision
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  reviewMutation.mutate({
                                    taskId: item.taskId,
                                    taskStatus: item.taskStatus,
                                    decision: 'approve',
                                    comments: 'Approved from Files Explorer',
                                  })
                                }
                                className="inline-flex h-7 items-center gap-1.5 rounded-md bg-emerald-600 px-2.5 text-xs font-medium text-white shadow-2xs transition hover:bg-emerald-700"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                Approve
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      <FilePreviewModal
        isOpen={Boolean(previewTarget)}
        onClose={() => setPreviewTarget(null)}
        taskId={previewTarget?.taskId || undefined}
        fileItem={
          previewTarget
            ? {
                id: previewTarget.taskFileId || previewTarget.id,
                title: previewTarget.filename,
              }
            : null
        }
        version={
          previewTarget
            ? {
                id: previewTarget.versionId || previewTarget.id,
                versionNumber: previewTarget.versionNumber,
                originalFilename: previewTarget.filename,
                mimeType: previewTarget.mimeType,
                fileSize: previewTarget.fileSize,
                scanStatus: previewTarget.scanStatus,
                uploadedAt: previewTarget.uploadedAt,
                uploader: previewTarget.uploader,
              }
            : null
        }
        isManager={isManager}
        comparisonId={previewTarget?.comparisonId || null}
        resolveDownloadUrl={previewTarget ? () => resolveItemDownload(previewTarget) : null}
      />
    </div>
  );
}
