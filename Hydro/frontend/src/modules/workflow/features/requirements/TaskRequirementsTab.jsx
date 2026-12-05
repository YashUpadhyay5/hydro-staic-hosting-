import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AtSign,
  Check,
  Download,
  FileUp,
  GitPullRequest,
  MessageSquare,
  Plus,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { Alert } from '../../components/common/Alert.jsx';
import { Button } from '../../components/common/Button.jsx';
import { Card } from '../../components/common/Card.jsx';
import { EmptyState } from '../../components/common/EmptyState.jsx';
import { LoadingSpinner } from '../../components/common/LoadingSpinner.jsx';
import { MentionComposer, MentionText } from '../../components/common/MentionComposer.jsx';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { REQUIREMENT_STATUS_BADGES } from '../../constants/tasks.js';
import { useOrganization } from '../../hooks/useOrganization.js';
import { extractApiError } from '../../services/apiClient.js';
import { employeeApi } from '../../services/employeeApi.js';
import { requirementApi } from '../../services/requirementApi.js';
import {
  formatBytes,
  formatRequirementAge,
  isRequirementEscalated,
} from '../../utils/fileHelpers.js';
import { RaiseRequirementForm } from './RaiseRequirementForm.jsx';

export function RequirementCard({ reqItem, onRefresh }) {
  const { activeOrganization, currentEmployeeId, hasPermission } = useOrganization();
  const orgId = activeOrganization?.organizationId;
  const queryClient = useQueryClient();
  const [replyText, setReplyText] = useState('');
  const [replyMentionIds, setReplyMentionIds] = useState([]);
  const [responseType, setResponseType] = useState('comment');
  const [showReplyBox, setShowReplyBox] = useState(false);
  const [errMsg, setErrMsg] = useState('');
  const [uploading, setUploading] = useState(false);

  const employeesQuery = useQuery({
    queryKey: ['employees', orgId, 'chat-mention-directory'],
    queryFn: () => employeeApi.listEmployees({ employmentStatus: 'active', limit: 100 }),
    enabled: Boolean(orgId),
    staleTime: 60_000,
  });

  const colleagues = (employeesQuery.data?.data || []).filter((e) => e.id !== currentEmployeeId);
  const colleagueNames = (employeesQuery.data?.data || [])
    .map((e) => e.user?.name)
    .filter(Boolean);

  const isRecipient = (reqItem.recipients || []).some(
    (r) => r.recipientEmployeeId === currentEmployeeId
  );
  const isRequester = reqItem.requestedById === currentEmployeeId;
  const canManage = hasPermission('task:manage');
  const isTerminal = ['fulfilled', 'rejected', 'cancelled'].includes(reqItem.status);
  const [renderedAtMs] = useState(() => Date.now());
  const escalated = isRequirementEscalated(reqItem, renderedAtMs, 24);
  const ageLabel = escalated ? formatRequirementAge(reqItem.createdAt, renderedAtMs) : '';

  const respondMutation = useMutation({
    mutationFn: ({ type, message, mentionEmployeeIds }) =>
      requirementApi.respond(reqItem.id, {
        responseType: type,
        message,
        mentionEmployeeIds,
      }),
    onSuccess: async () => {
      setReplyText('');
      setReplyMentionIds([]);
      setShowReplyBox(false);
      setErrMsg('');
      await onRefresh();
    },
    onError: (err) => setErrMsg(extractApiError(err)),
  });

  const fulfilMutation = useMutation({
    mutationFn: (message) => requirementApi.fulfil(reqItem.id, message, replyMentionIds),
    onSuccess: async () => {
      setReplyText('');
      setReplyMentionIds([]);
      setShowReplyBox(false);
      setErrMsg('');
      await onRefresh();
    },
    onError: (err) => setErrMsg(extractApiError(err)),
  });

  const cancelMutation = useMutation({
    mutationFn: (reason) => requirementApi.cancel(reqItem.id, reason),
    onSuccess: async () => {
      setErrMsg('');
      await onRefresh();
    },
    onError: (err) => setErrMsg(extractApiError(err)),
  });

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setErrMsg('');
    try {
      await requirementApi.uploadAttachment(reqItem.id, file);
      await queryClient.invalidateQueries({ queryKey: ['org-files', orgId] });
      await onRefresh();
    } catch (err) {
      setErrMsg(extractApiError(err, 'Attachment upload failed'));
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleDownload = async (attachmentId) => {
    try {
      const { downloadUrl } = await requirementApi.getAttachmentDownloadUrl(
        reqItem.id,
        attachmentId
      );
      window.open(downloadUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setErrMsg(extractApiError(err));
    }
  };

  const statusBadge = REQUIREMENT_STATUS_BADGES[reqItem.status] || {
    label: reqItem.status,
    variant: 'neutral',
  };
  const attachments = reqItem.attachments || [];
  const responses = reqItem.responses || [];
  const taggedNames = (reqItem.recipients || [])
    .map((r) => r.employee?.name)
    .filter(Boolean);

  return (
    <div
      className={`rounded-xl border p-4 shadow-xs transition ${
        escalated
          ? 'border-rose-300 bg-rose-50/25 hover:border-rose-400'
          : 'border-slate-200 bg-white hover:border-slate-300'
      }`}
    >
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-900">{reqItem.title}</h3>
            <StatusBadge label={statusBadge.label} variant={statusBadge.variant} />
            {reqItem.priority === 'urgent' && <StatusBadge label="Urgent" variant="danger" />}
            {escalated && <StatusBadge label={`>24h (${ageLabel})`} variant="danger" />}
          </div>

          {reqItem.description && (
            <p className="text-sm text-slate-600">{reqItem.description}</p>
          )}

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-xs text-slate-500">
            <span>
              From <strong className="font-medium text-slate-700">{reqItem.requester?.name || 'Teammate'}</strong>
            </span>
            {taggedNames.length > 0 && (
              <span className="inline-flex flex-wrap items-center gap-1">
                <span>to</span>
                {taggedNames.map((name) => (
                  <span
                    key={name}
                    className="inline-flex items-center gap-0.5 font-medium text-indigo-700"
                  >
                    <AtSign className="h-3 w-3" />
                    {name}
                  </span>
                ))}
              </span>
            )}
            {reqItem.task?.taskNumber && (
              <span className="font-mono text-[11px] text-slate-400">
                {reqItem.task.taskNumber}
              </span>
            )}
          </div>
        </div>

        {!isTerminal && (
          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            {(isRecipient || canManage) && (
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50">
                <FileUp className="h-3.5 w-3.5" />
                {uploading ? 'Uploading...' : 'Upload File'}
                <input type="file" className="hidden" disabled={uploading} onChange={handleFileChange} />
              </label>
            )}
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setShowReplyBox((v) => !v)}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              Reply
            </Button>
            {(isRecipient || canManage) && (
              <Button
                size="sm"
                loading={fulfilMutation.isPending}
                onClick={() => fulfilMutation.mutate(replyText.trim() || 'Fulfilled')}
              >
                <Check className="h-3.5 w-3.5" />
                Fulfill
              </Button>
            )}
            {(isRequester || canManage) && !isRecipient && (
              <Button
                size="sm"
                variant="ghost"
                loading={cancelMutation.isPending}
                onClick={() => cancelMutation.mutate('Cancelled')}
                aria-label="Cancel request"
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        )}
      </div>

      {errMsg && (
        <div className="mt-3">
          <Alert variant="error">{errMsg}</Alert>
        </div>
      )}

      {attachments.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {attachments.map((att) => (
            <button
              key={att.id}
              type="button"
              onClick={() => handleDownload(att.id)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 transition hover:border-indigo-300 hover:bg-indigo-50/50"
            >
              <Download className="h-3.5 w-3.5 text-indigo-600" />
              <span className="max-w-[220px] truncate">{att.filename}</span>
              <span className="text-[11px] font-normal text-slate-500">
                {formatBytes(att.fileSize)}
              </span>
            </button>
          ))}
        </div>
      )}

      {responses.length > 0 && (
        <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-2.5">
          {responses.map((resp) => (
            <div key={resp.id} className="text-xs text-slate-700">
              <span className="font-semibold text-slate-900">{resp.responder?.name}: </span>
              <span>
                <MentionText text={resp.message} knownNames={colleagueNames} />
              </span>
            </div>
          ))}
        </div>
      )}

      {!isTerminal && showReplyBox && (
        <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
          {(isRecipient || canManage) && (
            <div className="flex items-center justify-between gap-2 text-xs">
              <select
                value={responseType}
                onChange={(e) => setResponseType(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="comment">Reply &amp; @Tag</option>
                <option value="clarification_request">Ask Clarification</option>
                <option value="reject">Decline</option>
              </select>
              <Button type="button" size="sm" variant="ghost" onClick={() => setShowReplyBox(false)}>
                Close
              </Button>
            </div>
          )}
          <MentionComposer
            compact
            autoFocus
            colleagues={colleagues}
            value={replyText}
            onChange={setReplyText}
            mentionIds={replyMentionIds}
            onMentionIdsChange={setReplyMentionIds}
            busy={respondMutation.isPending}
            placeholder="Write a reply... type @ to tag someone else"
            submitLabel="Send"
            extraActions={
              !(isRecipient || canManage) ? (
                <Button type="button" size="sm" variant="ghost" onClick={() => setShowReplyBox(false)}>
                  Close
                </Button>
              ) : null
            }
            onSubmit={({ text, mentionEmployeeIds }) =>
              respondMutation.mutate({ type: responseType, message: text, mentionEmployeeIds })
            }
          />
        </div>
      )}
    </div>
  );
}

export function TaskRequirementsTab({ taskId, embedded = false }) {
  const { activeOrganization, hasPermission } = useOrganization();
  const orgId = activeOrganization?.organizationId;
  const canCreate = hasPermission('requirement:create');
  const queryClient = useQueryClient();

  const [showCreate, setShowCreate] = useState(false);

  const reqsQuery = useQuery({
    queryKey: ['requirements', orgId, 'task', taskId],
    queryFn: () => requirementApi.listRequirements({ taskId, limit: 50 }),
    enabled: Boolean(orgId && taskId),
  });

  const refreshTaskReqs = async () => {
    await queryClient.invalidateQueries({ queryKey: ['requirements', orgId] });
  };

  const requirements = reqsQuery.data?.data || [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {embedded ? (
          <p className="text-xs text-slate-500">
            Tag a teammate or manager to request files or data needed for this task.
          </p>
        ) : (
          <div>
            <h2 className="text-base font-semibold text-slate-900">Dependencies &amp; Data Requests</h2>
            <p className="text-xs text-slate-500">
              Tag anyone to request files or data needed for this task.
            </p>
          </div>
        )}
        {canCreate && (
          <Button size="sm" onClick={() => setShowCreate((v) => !v)}>
            <Plus className="h-4 w-4" />
            Request Data
          </Button>
        )}
      </div>

      {showCreate && (
        <Card title="Request Data / Tag Someone">
          <RaiseRequirementForm
            fixedTaskId={taskId}
            onSuccess={async () => {
              setShowCreate(false);
              await refreshTaskReqs();
            }}
            onCancel={() => setShowCreate(false)}
          />
        </Card>
      )}

      {reqsQuery.isLoading ? (
        <LoadingSpinner label="Loading requests..." />
      ) : reqsQuery.isError ? (
        <Alert variant="error">{extractApiError(reqsQuery.error)}</Alert>
      ) : requirements.length === 0 ? (
        <EmptyState
          icon={GitPullRequest}
          title="No requests yet"
          description="Use Request Data above to tag a teammate or manager for files or info."
        />
      ) : (
        <div className="space-y-3">
          {requirements.map((reqItem) => (
            <RequirementCard key={reqItem.id} reqItem={reqItem} onRefresh={refreshTaskReqs} />
          ))}
        </div>
      )}
    </div>
  );
}
