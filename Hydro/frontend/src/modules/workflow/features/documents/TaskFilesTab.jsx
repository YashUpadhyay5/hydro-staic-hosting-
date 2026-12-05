import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookmarkCheck,
  CheckCircle2,
  Download,
  FileText,
  FileUp,
  History,
  Plus,
  ShieldCheck,
} from 'lucide-react';
import { useState } from 'react';
import { Alert } from '../../components/common/Alert.jsx';
import { Button } from '../../components/common/Button.jsx';
import { Card } from '../../components/common/Card.jsx';
import { EmptyState } from '../../components/common/EmptyState.jsx';
import { LoadingSpinner } from '../../components/common/LoadingSpinner.jsx';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { FormField } from '../../components/forms/FormField.jsx';
import {
  FILE_CATEGORY_META,
  FILE_SCAN_STATUS_BADGES,
} from '../../constants/tasks.js';
import { useOrganization } from '../../hooks/useOrganization.js';
import { extractApiError } from '../../services/apiClient.js';
import { fileApi } from '../../services/fileApi.js';

function formatBytes(bytes) {
  const num = Number(bytes || 0);
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

function TaskFileCard({ taskId, fileItem, canUpload, canDesignateRef, onRefresh }) {
  const [showNewVersion, setShowNewVersion] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);
  const [changeDescription, setChangeDescription] = useState('');
  const [designateAsRef, setDesignateAsRef] = useState(false);
  const [actionError, setActionError] = useState('');

  const uploadVersionMutation = useMutation({
    mutationFn: () =>
      fileApi.uploadTaskFileVersion(taskId, {
        taskFileId: fileItem.id,
        file: selectedFile,
        changeDescription,
        designateAsReference: designateAsRef,
      }),
    onSuccess: async () => {
      setSelectedFile(null);
      setChangeDescription('');
      setDesignateAsRef(false);
      setShowNewVersion(false);
      setActionError('');
      await onRefresh();
    },
    onError: (err) => setActionError(extractApiError(err, 'Version upload failed')),
  });

  const designateRefMutation = useMutation({
    mutationFn: (versionId) => fileApi.designateReference(taskId, fileItem.id, versionId),
    onSuccess: async () => {
      setActionError('');
      await onRefresh();
    },
    onError: (err) => setActionError(extractApiError(err, 'Failed to set reference version')),
  });

  const handleDownload = async (versionId) => {
    try {
      setActionError('');
      const { downloadUrl } = await fileApi.getVersionDownloadUrl(
        taskId,
        fileItem.id,
        versionId
      );
      window.open(downloadUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setActionError(extractApiError(err, 'Download failed'));
    }
  };

  const categoryMeta = FILE_CATEGORY_META[fileItem.category] || {
    label: fileItem.category,
    variant: 'neutral',
  };
  const canAppendToThisFile =
    canUpload && (fileItem.category !== 'manager_reference' || canDesignateRef);

  return (
    <Card>
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <FileText className="h-4 w-4 text-slate-500" />
              <h4 className="text-base font-semibold text-slate-900">{fileItem.title}</h4>
              <StatusBadge variant={categoryMeta.variant}>{categoryMeta.label}</StatusBadge>
              <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                {fileItem.versionCount} {fileItem.versionCount === 1 ? 'version' : 'versions'}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Created by {fileItem.creator?.name || 'Unknown'} on{' '}
              {new Date(fileItem.createdAt).toLocaleString()}
            </p>
          </div>

          {canAppendToThisFile && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setShowNewVersion((prev) => !prev)}
            >
              <FileUp className="h-3.5 w-3.5" />
              {showNewVersion ? 'Close' : 'Upload New Version'}
            </Button>
          )}
        </div>

        {fileItem.referenceVersion && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <BookmarkCheck className="h-4 w-4 shrink-0 text-amber-700" />
            <span>
              <strong>Designated Reference:</strong> v{fileItem.referenceVersion.versionNumber} (
              {fileItem.referenceVersion.originalFilename}) — SHA-256{' '}
              <code className="font-mono">
                {fileItem.referenceVersion.sha256Hash.slice(0, 12)}...
              </code>
            </span>
          </div>
        )}

        {actionError && <Alert variant="error">{actionError}</Alert>}

        {showNewVersion && (
          <form
            className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!selectedFile) {
                setActionError('Please choose a file to upload as the next immutable version.');
                return;
              }
              uploadVersionMutation.mutate();
            }}
          >
            <div className="grid gap-3 md:grid-cols-2">
              <FormField label="Select Next Version File" required>
                <input
                  type="file"
                  className="block w-full text-xs text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-slate-200 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-slate-800 hover:file:bg-slate-300"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                />
              </FormField>
              <FormField label="Change Summary">
                <input
                  type="text"
                  value={changeDescription}
                  onChange={(e) => setChangeDescription(e.target.value)}
                  placeholder="Describe what changed in this revision"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                />
              </FormField>
            </div>
            {canDesignateRef && (
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={designateAsRef}
                  onChange={(e) => setDesignateAsRef(e.target.checked)}
                />
                Set this new version as the designated reference baseline
              </label>
            )}
            <div className="flex justify-end gap-2">
              <Button
                type="submit"
                size="sm"
                loading={uploadVersionMutation.isPending}
                disabled={!selectedFile}
              >
                Confirm Immutable Upload
              </Button>
            </div>
          </form>
        )}

        <div>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
            <History className="h-3.5 w-3.5" />
            Immutable Version History
          </div>
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-medium">Ver</th>
                  <th className="px-3 py-2 font-medium">File & Checksum</th>
                  <th className="px-3 py-2 font-medium">Size</th>
                  <th className="px-3 py-2 font-medium">Security Scan</th>
                  <th className="px-3 py-2 font-medium">Uploaded By</th>
                  <th className="px-3 py-2 font-medium">Notes</th>
                  <th className="px-3 py-2 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {(fileItem.versions || []).map((ver) => {
                  const scanMeta = FILE_SCAN_STATUS_BADGES[ver.scanStatus] || {
                    label: ver.scanStatus,
                    variant: 'neutral',
                  };
                  return (
                    <tr key={ver.id} className={ver.isReferenceVersion ? 'bg-amber-50/40' : ''}>
                      <td className="whitespace-nowrap px-3 py-2 font-semibold text-slate-900">
                        v{ver.versionNumber}
                        {ver.isReferenceVersion && (
                          <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                            REF
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-medium text-slate-800">{ver.originalFilename}</div>
                        <div
                          className="font-mono text-[11px] text-slate-500"
                          title={`SHA-256: ${ver.sha256Hash}`}
                        >
                          SHA256: {ver.sha256Hash.slice(0, 14)}...
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-slate-600">
                        {formatBytes(ver.fileSize)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">
                        <StatusBadge variant={scanMeta.variant}>
                          <span className="inline-flex items-center gap-1">
                            {ver.scanStatus === 'clean' && (
                              <ShieldCheck className="h-3 w-3" />
                            )}
                            {scanMeta.label}
                          </span>
                        </StatusBadge>
                      </td>
                      <td className="px-3 py-2 text-slate-600">
                        <div>{ver.uploader?.name || 'Employee'}</div>
                        <div className="text-[11px] text-slate-400">
                          {new Date(ver.uploadedAt).toLocaleString()}
                        </div>
                      </td>
                      <td className="max-w-xs truncate px-3 py-2 text-slate-600">
                        {ver.changeDescription || '—'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={ver.scanStatus !== 'clean'}
                            onClick={() => handleDownload(ver.id)}
                          >
                            <Download className="h-3.5 w-3.5" />
                            Download
                          </Button>
                          {canDesignateRef &&
                            !ver.isReferenceVersion &&
                            ver.scanStatus === 'clean' && (
                              <Button
                                size="sm"
                                variant="secondary"
                                loading={designateRefMutation.isPending}
                                onClick={() => designateRefMutation.mutate(ver.id)}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Set Ref
                              </Button>
                            )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </Card>
  );
}

export function TaskFilesTab({ taskId, task }) {
  const { activeOrganization, currentEmployeeId, hasPermission } = useOrganization();
  const orgId = activeOrganization?.organizationId;
  const queryClient = useQueryClient();

  const [categoryFilter, setCategoryFilter] = useState('');
  const [showNewDocForm, setShowNewDocForm] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('employee_working');
  const [changeDescription, setChangeDescription] = useState('');
  const [designateAsReference, setDesignateAsReference] = useState(false);
  const [fileObj, setFileObj] = useState(null);
  const [formError, setFormError] = useState('');

  const filesQuery = useQuery({
    queryKey: ['task-files', orgId, taskId, categoryFilter],
    queryFn: () =>
      fileApi.listTaskFiles(taskId, {
        ...(categoryFilter ? { category: categoryFilter } : {}),
        limit: 50,
      }),
    enabled: Boolean(orgId && taskId),
  });

  const canDesignateRef = hasPermission('file:designate_reference');
  const canUpload =
    hasPermission('file:upload') &&
    task?.status !== 'cancelled' &&
    (hasPermission('task:manage') ||
      canDesignateRef ||
      task?.assignedToId === currentEmployeeId ||
      task?.createdById === currentEmployeeId);

  const createUploadMutation = useMutation({
    mutationFn: () =>
      fileApi.uploadTaskFileVersion(taskId, {
        title: title.trim(),
        category,
        file: fileObj,
        changeDescription,
        designateAsReference,
      }),
    onSuccess: async () => {
      setTitle('');
      setCategory('employee_working');
      setChangeDescription('');
      setDesignateAsReference(false);
      setFileObj(null);
      setFormError('');
      setShowNewDocForm(false);
      await queryClient.invalidateQueries({ queryKey: ['task-files', orgId, taskId] });
    },
    onError: (err) => setFormError(extractApiError(err, 'Document upload failed')),
  });

  const refreshFiles = () =>
    queryClient.invalidateQueries({ queryKey: ['task-files', orgId, taskId] });

  const items = filesQuery.data?.data || [];

  return (
    <div className="space-y-4">
      <Card
        title="Task Documents & Immutable Versions"
        subtitle="Every upload preserves an immutable SHA-256 verified file version backed by local MinIO storage."
        actions={
          canUpload && (
            <Button size="sm" onClick={() => setShowNewDocForm((prev) => !prev)}>
              <Plus className="h-4 w-4" />
              {showNewDocForm ? 'Cancel' : 'Upload New Document'}
            </Button>
          )
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          {[
            { value: '', label: 'All Categories' },
            { value: 'manager_reference', label: 'Manager Reference' },
            { value: 'employee_working', label: 'Employee Working' },
            { value: 'supporting', label: 'Supporting' },
            { value: 'final_submission', label: 'Final Submission' },
          ].map((opt) => (
            <button
              key={opt.value || 'all'}
              type="button"
              onClick={() => setCategoryFilter(opt.value)}
              className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                categoryFilter === opt.value
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {showNewDocForm && (
          <form
            className="mt-4 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!title.trim() || !fileObj) {
                setFormError('Document title and file selection are required.');
                return;
              }
              createUploadMutation.mutate();
            }}
          >
            <h4 className="text-sm font-semibold text-slate-900">
              Create New Document Container (v1)
            </h4>
            {formError && <Alert variant="error">{formError}</Alert>}
            <div className="grid gap-3 md:grid-cols-2">
              <FormField label="Document Title" required>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Q4 Reconciliation Model"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </FormField>
              <FormField label="Category" required>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {canDesignateRef && (
                    <option value="manager_reference">Manager Reference</option>
                  )}
                  <option value="employee_working">Employee Working</option>
                  <option value="supporting">Supporting Document</option>
                  <option value="final_submission">Final Submission</option>
                </select>
              </FormField>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <FormField label="Select Initial File" required>
                <input
                  type="file"
                  className="block w-full text-xs text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-slate-200 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-slate-800 hover:file:bg-slate-300"
                  onChange={(e) => setFileObj(e.target.files?.[0] || null)}
                />
              </FormField>
              <FormField label="Version Description">
                <input
                  type="text"
                  value={changeDescription}
                  onChange={(e) => setChangeDescription(e.target.value)}
                  placeholder="Initial baseline or draft notes"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </FormField>
            </div>
            {canDesignateRef && category !== 'manager_reference' && (
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={designateAsReference}
                  onChange={(e) => setDesignateAsReference(e.target.checked)}
                />
                Designate initial v1 as reference baseline
              </label>
            )}
            <div className="flex justify-end">
              <Button
                type="submit"
                loading={createUploadMutation.isPending}
                disabled={!title.trim() || !fileObj}
              >
                Upload v1 Document
              </Button>
            </div>
          </form>
        )}
      </Card>

      {filesQuery.isLoading ? (
        <LoadingSpinner label="Loading task documents..." />
      ) : filesQuery.isError ? (
        <Alert variant="error">{extractApiError(filesQuery.error)}</Alert>
      ) : items.length === 0 ? (
        <EmptyState
          title="No documents uploaded yet"
          description="Upload a manager reference template or employee working document to begin versioned tracking."
        />
      ) : (
        <div className="space-y-4">
          {items.map((item) => (
            <TaskFileCard
              key={item.id}
              taskId={taskId}
              fileItem={item}
              canUpload={canUpload}
              canDesignateRef={canDesignateRef}
              onRefresh={refreshFiles}
            />
          ))}
        </div>
      )}
    </div>
  );
}
