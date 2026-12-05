import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Download,
  Eye,
  FileText,
  FileUp,
  GitPullRequest,
  Languages,
  Paperclip,
  Reply,
  Trash2,
  X,
} from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { io as createSocketClient } from 'socket.io-client';
import { Alert } from '../../components/common/Alert.jsx';
import { LoadingSpinner } from '../../components/common/LoadingSpinner.jsx';
import { MentionComposer, MentionText } from '../../components/common/MentionComposer.jsx';
import { MessageDeletePanel } from '../../components/common/MessageDeletePanel.jsx';
import { MessageTranslatePanel } from '../../components/common/MessageTranslatePanel.jsx';
import { REQUIREMENT_STATUS_BADGES } from '../../constants/tasks.js';
import { useOrganization } from '../../hooks/useOrganization.js';
import { useMessageTranslation } from '../../hooks/useMessageTranslation.js';
import { shouldHandleMessageBubbleClick } from '../../utils/translationLanguages.js';
import { extractApiError, getAuthToken } from '../../services/apiClient.js';
import { collaborationApi } from '../../services/collaborationApi.js';
import { employeeApi } from '../../services/employeeApi.js';
import { fileApi } from '../../services/fileApi.js';
import { requirementApi } from '../../services/requirementApi.js';
import {
  isOwnTaskComment,
  resolveDeletableCommentId,
} from '../../utils/commentDeleteHelpers.js';
import { formatBytes, formatDateTime, formatPersonName } from '../../utils/fileHelpers.js';
import { mergeTaskComments } from '../../utils/taskHelpers.js';
import { RaiseRequirementForm } from '../requirements/RaiseRequirementForm.jsx';

const DEDUPED_ACTIVITY_TYPES = new Set([
  'comment.created',
  'file.version_uploaded',
  'task.reject',
  'requirement.created',
  'requirement.pending',
  'requirement.accepted',
  'requirement.rejected',
  'requirement.fulfilled',
  'requirement.cancelled',
  'requirement.clarification_needed',
  'requirement.fulfill',
  'requirement.accept',
  'requirement.reject',
  'requirement.comment',
  'requirement.clarification_request',
  'requirement.clarification_reply',
  'requirement.clarification_requested',
]);

const AVATAR_TONES = [
  'bg-blue-100 text-blue-700 ring-blue-200/80',
  'bg-indigo-100 text-indigo-700 ring-indigo-200/80',
  'bg-emerald-100 text-emerald-700 ring-emerald-200/80',
  'bg-amber-100 text-amber-800 ring-amber-200/80',
  'bg-violet-100 text-violet-700 ring-violet-200/80',
  'bg-teal-100 text-teal-700 ring-teal-200/80',
];

function getInitials(name = 'TM') {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'TM';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
}

function ChatAvatar({ name }) {
  const seed = String(name || 'Team Member');
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) % AVATAR_TONES.length;
  }
  const tone = AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
  return (
    <span
      className={`mb-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10.5px] font-bold ring-1 ${tone}`}
      title={seed}
    >
      {getInitials(seed)}
    </span>
  );
}

function formatDayDivider(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  if (target === today) return 'Today';
  if (target === today - 86400_000) return 'Yesterday';
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function ChatBubbleRow({ isOwn = false, authorName = 'Team Member', children }) {
  return (
    <div className={`flex min-w-0 items-end gap-2 ${isOwn ? 'justify-end' : 'justify-start'}`}>
      {!isOwn && <ChatAvatar name={authorName} />}
      {children}
    </div>
  );
}

/**
 * Resolves a stable display author & formatted timestamp header shown consistently
 * on every chat bubble and event entry.
 */
function ChatMetaHeader({ authorName, timestamp, subtitle = null, isOwn = false, badge = null }) {
  return (
    <div
      className={`mb-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-[11px] ${
        isOwn ? 'text-blue-100' : 'text-slate-500'
      }`}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <span className={`font-semibold ${isOwn ? 'text-white' : 'text-slate-900'}`}>
          {isOwn ? 'You' : authorName}
        </span>
        {subtitle && (
          <span className={isOwn ? 'text-blue-100/90' : 'text-slate-500'}>{subtitle}</span>
        )}
        {badge}
      </div>
      <span
        className={`shrink-0 whitespace-nowrap text-[10.5px] tabular-nums ${
          isOwn ? 'text-blue-100/80' : 'text-slate-400'
        }`}
      >
        {formatDateTime(timestamp)}
      </span>
    </div>
  );
}

function TranslatableChatBubble({
  text,
  isOwn = false,
  className = '',
  style,
  children,
  footerAction = null,
  canDelete = false,
  isDeleted = false,
  deleting = false,
  onDeleteScope = null,
}) {
  const translateState = useMessageTranslation(text);
  const [deleteMenuOpen, setDeleteMenuOpen] = useState(false);

  const quietBtnClass = isOwn
    ? 'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-blue-100/85 transition hover:bg-white/15 hover:text-white'
    : 'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-slate-500 transition hover:bg-slate-100 hover:text-blue-600';

  return (
    <div
      onClick={(e) => {
        if (translateState.canTranslate && shouldHandleMessageBubbleClick(e)) {
          setDeleteMenuOpen(false);
          translateState.togglePicker();
        }
      }}
      title={translateState.canTranslate ? 'Click message to translate' : undefined}
      className={`${className} ${translateState.canTranslate ? 'cursor-pointer' : ''}`}
      style={style}
    >
      {children}
      {(footerAction || translateState.canTranslate || canDelete) && (
        <div
          className={`mt-1.5 flex flex-wrap items-center justify-end gap-1 pt-1 text-[11px] ${
            isOwn ? 'border-t border-white/15' : 'border-t border-slate-100'
          }`}
        >
          {translateState.canTranslate && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setDeleteMenuOpen(false);
                translateState.togglePicker();
              }}
              className={quietBtnClass}
            >
              <Languages className="h-3 w-3" />
              Translate
            </button>
          )}
          {footerAction}
          {canDelete && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                translateState.setPickerOpen(false);
                setDeleteMenuOpen((prev) => !prev);
              }}
              className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium transition ${
                isOwn
                  ? 'text-rose-100/90 hover:bg-white/15 hover:text-white'
                  : 'text-slate-500 hover:bg-rose-50 hover:text-rose-600'
              }`}
              title="Delete options"
            >
              <Trash2 className="h-3 w-3" />
              Delete
            </button>
          )}
        </div>
      )}
      <MessageTranslatePanel state={translateState} isOwnBubble={isOwn} />
      {canDelete && (
        <MessageDeletePanel
          isOpen={deleteMenuOpen}
          isOwn={isOwn}
          isDeleted={isDeleted}
          busy={deleting}
          onCancel={() => setDeleteMenuOpen(false)}
          onSelectScope={(scope) => {
            setDeleteMenuOpen(false);
            onDeleteScope?.(scope);
          }}
          isOwnBubble={isOwn}
        />
      )}
    </div>
  );
}

function DependencyChatBubble({
  reqItem,
  colleagues,
  colleagueNames,
  currentEmployeeId,
  canManage,
  onRefresh,
  highlighted,
}) {
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replyMentions, setReplyMentions] = useState([]);
  const [responseType, setResponseType] = useState('comment');
  const [uploading, setUploading] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  const isRecipient = (reqItem.recipients || []).some(
    (r) => r.recipientEmployeeId === currentEmployeeId
  );
  const isTerminal = ['fulfilled', 'rejected', 'cancelled'].includes(reqItem.status);
  const isOwn = reqItem.requestedById === currentEmployeeId;
  const statusMeta = REQUIREMENT_STATUS_BADGES[reqItem.status] || {
    label: reqItem.status,
    variant: 'neutral',
  };
  const taggedNames = (reqItem.recipients || [])
    .map((r) => r.employee?.name)
    .filter(Boolean);
  const translateState = useMessageTranslation(
    [reqItem.title, reqItem.description].filter(Boolean).join('\n')
  );

  const respondMutation = useMutation({
    mutationFn: ({ type, message, mentionEmployeeIds }) =>
      requirementApi.respond(reqItem.id, {
        responseType: type,
        message,
        mentionEmployeeIds,
      }),
    onSuccess: async () => {
      setReplyText('');
      setReplyMentions([]);
      setReplyOpen(false);
      setErrMsg('');
      await onRefresh();
    },
    onError: (err) => setErrMsg(extractApiError(err)),
  });

  const fulfilMutation = useMutation({
    mutationFn: ({ message, mentionEmployeeIds }) =>
      requirementApi.fulfil(reqItem.id, message, mentionEmployeeIds),
    onSuccess: async () => {
      setReplyText('');
      setReplyMentions([]);
      setReplyOpen(false);
      setErrMsg('');
      await onRefresh();
    },
    onError: (err) => setErrMsg(extractApiError(err)),
  });

  const handleAttachFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setErrMsg('');
    try {
      await requirementApi.uploadAttachment(reqItem.id, file);
      await onRefresh();
    } catch (err) {
      setErrMsg(extractApiError(err, 'Attachment upload failed'));
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleDownloadAttachment = async (attachmentId) => {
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

  const reqStatusBadgeClass =
    reqItem.status === 'fulfilled'
      ? 'bg-emerald-100/90 text-emerald-800 ring-emerald-200'
      : reqItem.status === 'rejected' || reqItem.status === 'cancelled'
        ? 'bg-rose-100/90 text-rose-800 ring-rose-200'
        : 'bg-amber-100/90 text-amber-800 ring-amber-200';

  const reqAccentBorder =
    reqItem.status === 'fulfilled'
      ? 'border-l-[3px] border-l-emerald-500'
      : isOwn
        ? 'border-l-[3px] border-l-blue-500'
        : 'border-l-[3px] border-l-amber-500';

  return (
    <ChatBubbleRow isOwn={isOwn} authorName={reqItem.requester?.name || 'Teammate'}>
      <div
        onClick={(e) => {
          if (translateState.canTranslate && shouldHandleMessageBubbleClick(e)) {
            translateState.togglePicker();
          }
        }}
        title={translateState.canTranslate ? 'Click message to translate' : undefined}
        className={`wf-chat-bubble max-w-[90%] cursor-pointer rounded-2xl border px-3.5 py-2.5 text-sm shadow-xs sm:max-w-[76%] ${
          isOwn ? 'rounded-tr-sm wf-chat-req-own' : 'rounded-tl-sm wf-chat-req-other'
        } ${reqAccentBorder} ${highlighted ? 'ring-2 ring-blue-500/40 border-blue-400' : ''}`}
      >
        <ChatMetaHeader
          authorName={reqItem.requester?.name || 'Teammate'}
          timestamp={reqItem.createdAt}
          subtitle={
            taggedNames.length > 0
              ? `asked dependency from ${taggedNames.map((n) => `@${n}`).join(', ')}`
              : 'asked dependency'
          }
          badge={
            <span
              className={`rounded-full px-2 py-0 text-[10px] font-semibold ring-1 ring-inset ${reqStatusBadgeClass}`}
            >
              {statusMeta.label}
            </span>
          }
        />

        <p className="text-[13.5px] font-semibold text-slate-900">{reqItem.title}</p>
        {reqItem.description && (
          <p className="mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-slate-700">
            <MentionText text={reqItem.description} knownNames={colleagueNames} />
          </p>
        )}

        {(reqItem.attachments || []).length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {reqItem.attachments.map((att) => (
              <button
                key={att.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleDownloadAttachment(att.id);
                }}
                className="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 shadow-2xs transition hover:border-blue-300 hover:text-blue-700"
              >
                <Download className="h-3 w-3 shrink-0 text-blue-600" />
                <span className="min-w-0 truncate">{att.filename}</span>
                <span className="shrink-0 text-[10px] text-slate-400">
                  {formatBytes(att.fileSize)}
                </span>
              </button>
            ))}
          </div>
        )}

        {errMsg && (
          <div className="mt-2">
            <Alert variant="error">{errMsg}</Alert>
          </div>
        )}

        {translateState.canTranslate && (
          <MessageTranslatePanel state={translateState} isOwnBubble={false} />
        )}

        {(!isTerminal || translateState.canTranslate) && (
          <div className="mt-2 flex flex-wrap items-center justify-end gap-1.5 border-t border-slate-200/70 pt-1.5 text-[11px]">
            {translateState.canTranslate && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  translateState.togglePicker();
                }}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-slate-600 transition hover:bg-white/80 hover:text-blue-700"
              >
                <Languages className="h-3 w-3" />
                Translate
              </button>
            )}
            {!isTerminal && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setReplyOpen((p) => !p);
                }}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-blue-700 transition hover:bg-white/80"
              >
                <Reply className="h-3 w-3" />
                Revert / @Tag Someone
              </button>
            )}

            {!isTerminal && (isRecipient || canManage) && (
              <label
                onClick={(e) => e.stopPropagation()}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-slate-700 transition hover:bg-white/80 hover:text-blue-700"
              >
                <FileUp className="h-3 w-3" />
                {uploading ? 'Uploading...' : 'Attach File'}
                <input type="file" className="hidden" disabled={uploading} onChange={handleAttachFile} />
              </label>
            )}

            {!isTerminal && (isRecipient || canManage) && (
              <button
                type="button"
                disabled={fulfilMutation.isPending}
                onClick={(e) => {
                  e.stopPropagation();
                  fulfilMutation.mutate({
                    message: replyText.trim() || 'Fulfilled',
                    mentionEmployeeIds: replyMentions,
                  });
                }}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold text-emerald-700 transition hover:bg-white/80 disabled:opacity-50"
              >
                <Check className="h-3 w-3" />
                Fulfill
              </button>
            )}
          </div>
        )}

        {!isTerminal && replyOpen && (
          <div className="relative z-10 mt-2 space-y-2 rounded-lg border border-slate-200 bg-white/90 p-2.5">
            {(isRecipient || canManage) && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-medium text-slate-500">Revert type:</span>
                <select
                  value={responseType}
                  onChange={(e) => setResponseType(e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs"
                >
                  <option value="comment">Reply &amp; Tag</option>
                  <option value="clarification_request">Ask Clarification</option>
                  <option value="reject">Decline</option>
                </select>
              </div>
            )}
            <MentionComposer
              compact
              autoFocus
              dropdownPlacement="down"
              colleagues={colleagues}
              value={replyText}
              onChange={setReplyText}
              mentionIds={replyMentions}
              onMentionIdsChange={setReplyMentions}
              busy={respondMutation.isPending}
              placeholder="Write your revert... type @ to tag another person"
              submitLabel="Send Revert"
              onSubmit={({ text, mentionEmployeeIds }) =>
                respondMutation.mutate({ type: responseType, message: text, mentionEmployeeIds })
              }
            />
          </div>
        )}
      </div>
    </ChatBubbleRow>
  );
}

/**
 * Simple chronological chatting environment for a task.
 * Shows every task event with Name and Date & Time, lets users ask dependencies
 * from chat, receive tagged reverts inline, and share files with @tags.
 */
export function TaskChatTimeline({
  task,
  isManager = false,
  taskFiles = [],
  comparisons = [],
  onPreviewVersion,
  onDownloadVersion,
  highlightedReqId = null,
  variant = 'page',
}) {
  const { activeOrganization, currentEmployeeId, hasPermission } = useOrganization();
  const orgId = activeOrganization?.organizationId;
  const queryClient = useQueryClient();
  const canCreateReq = hasPermission('requirement:create');
  const canUploadFile = hasPermission('file:upload');
  const canManage = hasPermission('task:manage');

  const [composerText, setComposerText] = useState('');
  const [composerMentions, setComposerMentions] = useState([]);
  const [attachedFiles, setAttachedFiles] = useState([]);
  const [showAskDependency, setShowAskDependency] = useState(false);
  const [errorBanner, setErrorBanner] = useState('');

  const composerInputRef = useRef(null);
  const filePickerRef = useRef(null);
  const scrollContainerRef = useRef(null);

  const employeesQuery = useQuery({
    queryKey: ['employees', orgId, 'chat-mention-directory'],
    queryFn: () => employeeApi.listEmployees({ employmentStatus: 'active', limit: 100 }),
    enabled: Boolean(orgId),
    staleTime: 60_000,
  });

  const commentsQuery = useQuery({
    queryKey: ['task-comments', orgId, task.id],
    queryFn: () => collaborationApi.listComments(task.id, { limit: 100 }),
    enabled: Boolean(orgId && task?.id),
  });

  const reqsQuery = useQuery({
    queryKey: ['requirements', orgId, 'task', task.id],
    queryFn: () => requirementApi.listRequirements({ taskId: task.id, limit: 100 }),
    enabled: Boolean(orgId && task?.id),
  });

  const activitiesQuery = useQuery({
    queryKey: ['task-activities', orgId, task.id],
    queryFn: () => collaborationApi.listActivities(task.id, { limit: 100 }),
    enabled: Boolean(orgId && task?.id),
  });

  // Live Socket.IO updates on /workflow-socket.io
  useEffect(() => {
    const token = getAuthToken();
    if (!orgId || !task?.id || !token) return undefined;

    const socketUrl = import.meta.env.VITE_SOCKET_URL || undefined;
    const socket = createSocketClient(socketUrl, {
      path: '/workflow-socket.io',
      auth: { token, organizationId: orgId },
      transports: ['websocket', 'polling'],
    });

    socket.on('connect', () => {
      socket.emit('task:join', { taskId: task.id });
    });

    const invalidateStream = () => {
      queryClient.invalidateQueries({ queryKey: ['task-comments', orgId, task.id] });
      queryClient.invalidateQueries({ queryKey: ['task-activities', orgId, task.id] });
      queryClient.invalidateQueries({ queryKey: ['requirements', orgId] });
      queryClient.invalidateQueries({ queryKey: ['task-files', orgId, task.id] });
      queryClient.invalidateQueries({ queryKey: ['task', orgId, task.id] });
    };

    socket.on('comment:created', invalidateStream);
    socket.on('comment:updated', invalidateStream);
    socket.on('comment:deleted', invalidateStream);
    socket.on('activity:created', invalidateStream);
    socket.on('requirement:updated', invalidateStream);
    socket.on('file:version_uploaded', invalidateStream);

    return () => {
      socket.emit('task:leave', { taskId: task.id });
      socket.disconnect();
    };
  }, [orgId, task?.id, queryClient]);

  const colleagues = useMemo(() => {
    const rows = employeesQuery.data?.data || [];
    return rows.filter((emp) => emp.id !== currentEmployeeId);
  }, [employeesQuery.data, currentEmployeeId]);

  const colleagueNames = useMemo(
    () =>
      (employeesQuery.data?.data || [])
        .map((e) => e.user?.name)
        .filter(Boolean),
    [employeesQuery.data]
  );

  const employeeNameById = useMemo(
    () =>
      new Map(
        (employeesQuery.data?.data || []).map((e) => [e.id, e.user?.name || e.employeeCode])
      ),
    [employeesQuery.data]
  );

  const refreshAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['task-comments', orgId, task.id] }),
      queryClient.invalidateQueries({ queryKey: ['task-activities', orgId, task.id] }),
      queryClient.invalidateQueries({ queryKey: ['task-files', orgId, task.id] }),
      queryClient.invalidateQueries({ queryKey: ['org-files', orgId] }),
      queryClient.invalidateQueries({ queryKey: ['requirements', orgId] }),
      queryClient.invalidateQueries({ queryKey: ['tasks', orgId] }),
      queryClient.invalidateQueries({ queryKey: ['task', orgId, task.id] }),
      queryClient.invalidateQueries({ queryKey: ['notifications', orgId] }),
    ]);
  };

  const sendMutation = useMutation({
    mutationFn: async ({ text, mentionEmployeeIds }) => {
      if (attachedFiles.length > 0) {
        await fileApi.uploadWorkingBatch(task.id, {
          files: attachedFiles,
          existingTaskFiles: taskFiles,
          fallbackTitle: attachedFiles[0]?.name || `${task.title} File`,
          changeDescription: text || undefined,
          mentionEmployeeIds,
        });
        return;
      }
      if (text) {
        await collaborationApi.createComment(task.id, {
          body: text,
          mentionEmployeeIds,
        });
      }
    },
    onSuccess: async () => {
      setComposerText('');
      setComposerMentions([]);
      setAttachedFiles([]);
      if (filePickerRef.current) filePickerRef.current.value = '';
      setErrorBanner('');
      await refreshAll();
    },
    onError: (err) => setErrorBanner(extractApiError(err)),
  });

  const deleteCommentMutation = useMutation({
    mutationFn: ({ commentId, scope }) =>
      collaborationApi.deleteComment(task.id, commentId, scope),
    onSuccess: async () => {
      setErrorBanner('');
      await refreshAll();
    },
    onError: (err) => setErrorBanner(extractApiError(err)),
  });

  const activities = useMemo(() => activitiesQuery.data?.data || [], [activitiesQuery.data]);
  const reqs = useMemo(() => reqsQuery.data?.data || [], [reqsQuery.data]);

  const reqById = useMemo(() => new Map(reqs.map((r) => [r.id, r])), [reqs]);

  // Index file upload metadata from activities to surface @tagged recipients cleanly inside file bubbles
  const fileActivityByVersionId = useMemo(() => {
    const map = new Map();
    for (const act of activities) {
      if (act.activityType === 'file.version_uploaded' && act.entityId) {
        map.set(act.entityId, act);
      }
    }
    return map;
  }, [activities]);

  // Chronological stream unifying messages, dependencies & reverts, files shared, dependency files, and lifecycle events
  const timelineEvents = useMemo(() => {
    const events = [];

    // 1. Comments & Review Notes
    const mergedComments = mergeTaskComments(commentsQuery.data?.data || [], task?.approvals || []);
    for (const c of mergedComments) {
      events.push({
        id: c.id,
        timestamp: c.createdAt,
        kind: c.kind === 'revision' ? 'revision' : 'comment',
        payload: c,
      });
    }

    // 2. Dependencies Raised & Every Revert/Reply Chronologically
    for (const reqItem of reqs) {
      events.push({
        id: `req-card-${reqItem.id}`,
        timestamp: reqItem.createdAt,
        kind: 'requirement',
        payload: reqItem,
      });

      for (const resp of reqItem.responses || []) {
        events.push({
          id: `req-resp-${resp.id}`,
          timestamp: resp.createdAt,
          kind: 'requirement_response',
          payload: { resp, reqItem },
        });
      }
    }

    // 3. Task File Shares / Uploads (including @tagged users & captions)
    for (const tf of taskFiles) {
      for (const ver of tf.versions || []) {
        const verCmp = isManager
          ? comparisons.find((c) => c.targetVersionId === ver.id && c.status === 'completed')
          : null;
        const act = fileActivityByVersionId.get(ver.id);
        events.push({
          id: `file-ver-${ver.id}`,
          timestamp: ver.uploadedAt,
          kind: 'file_version',
          payload: {
            taskFile: tf,
            version: ver,
            comparison: verCmp,
            taggedNames: act?.metadata?.taggedEmployeeNames || [],
          },
        });
      }
    }

    // 4. Requirement Attachment Uploads & Lifecycle System Activities
    for (const act of activities) {
      if (DEDUPED_ACTIVITY_TYPES.has(act.activityType)) continue;
      if (act.activityType === 'requirement.attachment_uploaded') {
        const parentReq = reqById.get(act.metadata?.requirementId || act.entityId);
        events.push({
          id: `act-req-att-${act.id}`,
          timestamp: act.createdAt,
          kind: 'requirement_attachment',
          payload: { act, parentReq },
        });
        continue;
      }
      events.push({
        id: `act-${act.id}`,
        timestamp: act.createdAt,
        kind: 'activity',
        payload: act,
      });
    }

    return events.sort(
      (a, b) => new Date(a.timestamp || 0).getTime() - new Date(b.timestamp || 0).getTime()
    );
  }, [
    commentsQuery.data,
    reqs,
    activities,
    task?.approvals,
    taskFiles,
    comparisons,
    isManager,
    fileActivityByVersionId,
    reqById,
  ]);

  // Keep chat scrolled inside its own container when new events appear
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [timelineEvents.length]);

  const replyToAuthor = (emp) => {
    if (!emp?.name) return;
    const mentionTag = `@${emp.name} `;
    setComposerText((prev) => (prev.includes(`@${emp.name}`) ? prev : `${prev}${mentionTag}`));
    if (emp.id && emp.id !== currentEmployeeId && !composerMentions.includes(emp.id)) {
      setComposerMentions((prev) => [...prev, emp.id]);
    }
    requestAnimationFrame(() => composerInputRef.current?.focus());
  };

  const handleDownloadReqAtt = async (requirementId, attachmentId) => {
    try {
      const { downloadUrl } = await requirementApi.getAttachmentDownloadUrl(
        requirementId,
        attachmentId
      );
      if (downloadUrl) window.open(downloadUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setErrorBanner(extractApiError(err));
    }
  };

  const isLoading = commentsQuery.isLoading && reqsQuery.isLoading && activitiesQuery.isLoading;

  const containerHeightClass =
    variant === 'drawer'
      ? 'h-[480px] max-h-[68vh] rounded-xl border border-slate-200/90 bg-white overflow-hidden'
      : 'h-[clamp(500px,calc(100vh-13rem),720px)]';

  return (
    <div className={`flex min-w-0 flex-col ${containerHeightClass}`}>
      {/* Single-Row Chat Stream Meta & Ask Dependency Action (no duplicate tab strip) */}
      {(canCreateReq || timelineEvents.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200/75 bg-white/85 px-4 py-2.5 sm:px-5">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            <p className="text-xs font-medium text-slate-600">
              Task Conversation ·{' '}
              <span className="font-semibold text-slate-800">{timelineEvents.length}</span>{' '}
              {timelineEvents.length === 1 ? 'update' : 'updates'}
            </p>
          </div>

          {canCreateReq && (
            <button
              type="button"
              onClick={() => setShowAskDependency(true)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50/90 px-3 py-1.5 text-xs font-semibold text-amber-800 transition hover:bg-amber-100"
            >
              <GitPullRequest className="h-3.5 w-3.5" />
              Ask Dependency
            </button>
          )}
        </div>
      )}

      {errorBanner && (
        <div className="border-b border-rose-200 bg-rose-50/90 px-4 py-2.5 sm:px-5">
          <Alert variant="error">{errorBanner}</Alert>
        </div>
      )}

      {/* Chronological Chat Stream */}
      <div
        ref={scrollContainerRef}
        className="wf-chat-stream-bg custom-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-5"
      >
        {isLoading ? (
          <LoadingSpinner label="Loading task chat..." />
        ) : timelineEvents.length === 0 ? (
          <div className="flex h-full min-h-[240px] items-center justify-center rounded-2xl border border-dashed border-slate-300/90 bg-white/70 px-6 py-10 text-center text-sm text-slate-500">
            No messages or events yet. Start chatting, attach a file, or raise a dependency below.
          </div>
        ) : (
          timelineEvents.map((ev, idx) => {
            const prevEv = idx > 0 ? timelineEvents[idx - 1] : null;
            const currentDay = formatDayDivider(ev.timestamp);
            const prevDay = prevEv ? formatDayDivider(prevEv.timestamp) : null;
            const showDayDivider = Boolean(currentDay && currentDay !== prevDay);

            const renderDayDivider = showDayDivider ? (
              <div className="flex justify-center py-1">
                <span className="rounded-full border border-slate-200/90 bg-white/95 px-3 py-0.5 text-[11px] font-medium text-slate-500 shadow-2xs">
                  {currentDay}
                </span>
              </div>
            ) : null;

            let eventNode = null;

            if (ev.kind === 'activity') {
              const act = ev.payload;
              eventNode = (
                <div className="flex justify-center">
                  <div className="wf-chat-system-pill wf-chat-bubble inline-flex max-w-[92%] flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 rounded-full border px-3.5 py-1 text-center text-[11px] shadow-2xs">
                    <span className="font-semibold text-slate-700">{act.actor?.name || 'System'}</span>
                    <span>{act.summary}</span>
                    <span className="text-[10.5px] tabular-nums opacity-75">
                      · {formatDateTime(act.createdAt)}
                    </span>
                  </div>
                </div>
              );
            } else if (ev.kind === 'requirement_attachment') {
              const { act, parentReq } = ev.payload;
              const isOwn = act.actorEmployeeId === currentEmployeeId;
              const authorName = act.actor?.name || 'Teammate';
              const reqId = act.metadata?.requirementId || act.entityId;
              const attachmentId = act.metadata?.attachmentId;
              const filename = act.metadata?.filename || 'Attachment';

              eventNode = (
                <ChatBubbleRow isOwn={isOwn} authorName={authorName}>
                  <div
                    className={`wf-chat-bubble max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm shadow-xs sm:max-w-[74%] ${
                      isOwn
                        ? 'wf-chat-bubble-own rounded-tr-sm text-white'
                        : 'rounded-tl-sm border border-slate-200/90 bg-white text-slate-800'
                    }`}
                  >
                    <ChatMetaHeader
                      isOwn={isOwn}
                      authorName={authorName}
                      timestamp={act.createdAt}
                      subtitle={
                        parentReq ? `attached file to "${parentReq.title}"` : 'attached file'
                      }
                    />
                    {reqId && attachmentId ? (
                      <button
                        type="button"
                        onClick={() => handleDownloadReqAtt(reqId, attachmentId)}
                        className={`mt-1 inline-flex max-w-full min-w-0 items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                          isOwn
                            ? 'border-white/25 bg-white/15 text-white hover:bg-white/25'
                            : 'border-slate-200 bg-slate-50/90 text-slate-800 hover:border-blue-300 hover:bg-blue-50/40'
                        }`}
                      >
                        <Download className={`h-3.5 w-3.5 shrink-0 ${isOwn ? 'text-white' : 'text-blue-600'}`} />
                        <span className="min-w-0 truncate">{filename}</span>
                      </button>
                    ) : (
                      <p className="text-xs">{act.summary}</p>
                    )}
                  </div>
                </ChatBubbleRow>
              );
            } else if (ev.kind === 'file_version') {
              const { taskFile, version, comparison, taggedNames } = ev.payload;
              const isOwn = version.uploader?.id === currentEmployeeId;
              const authorName = version.uploader?.name || 'Teammate';
              eventNode = (
                <ChatBubbleRow isOwn={isOwn} authorName={authorName}>
                  <TranslatableChatBubble
                    text={version.changeDescription || ''}
                    isOwn={isOwn}
                    className={`wf-chat-bubble max-w-[90%] rounded-2xl px-3.5 py-2.5 text-sm shadow-xs sm:max-w-[76%] ${
                      isOwn
                        ? 'wf-chat-bubble-own rounded-tr-sm text-white'
                        : 'rounded-tl-sm border border-slate-200/90 bg-white text-slate-800'
                    }`}
                  >
                    <ChatMetaHeader
                      isOwn={isOwn}
                      authorName={authorName}
                      timestamp={version.uploadedAt}
                      subtitle={`shared v${version.versionNumber}`}
                    />

                    {version.changeDescription && (
                      <p className="mb-2 whitespace-pre-wrap text-[13.5px] leading-relaxed">
                        <MentionText
                          text={version.changeDescription}
                          knownNames={[...colleagueNames, ...(taggedNames || [])]}
                          isOwnBubble={isOwn}
                        />
                      </p>
                    )}

                    {taggedNames?.length > 0 &&
                      !version.changeDescription?.includes(`@${taggedNames[0]}`) && (
                        <p
                          className={`mb-1.5 text-xs ${isOwn ? 'text-blue-100' : 'text-blue-700'}`}
                        >
                          Tagged: {taggedNames.map((n) => `@${n}`).join(', ')}
                        </p>
                      )}

                    <div
                      className={`mt-1 flex min-w-0 flex-wrap items-center justify-between gap-2.5 rounded-xl border px-3 py-2 text-xs ${
                        isOwn
                          ? 'border-white/25 bg-white/15 text-white'
                          : 'border-slate-200/90 bg-slate-50/90 text-slate-800'
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <div
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                            isOwn ? 'bg-white/20 text-white' : 'bg-blue-50 text-blue-600'
                          }`}
                        >
                          <FileText className="h-4 w-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold">{version.originalFilename}</p>
                          <p
                            className={`text-[10.5px] tabular-nums ${
                              isOwn ? 'text-blue-100' : 'text-slate-500'
                            }`}
                          >
                            {formatBytes(version.fileSize)}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {onPreviewVersion && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onPreviewVersion({
                                fileItem: {
                                  id: taskFile.id,
                                  title: taskFile.title || version.originalFilename,
                                  category: taskFile.category,
                                },
                                version,
                                comparisonId: comparison?.id || null,
                              });
                            }}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                              isOwn
                                ? 'border-white/30 bg-white/15 text-white hover:bg-white/25'
                                : 'border-slate-200 bg-white text-slate-700 shadow-2xs hover:bg-slate-100'
                            }`}
                          >
                            <Eye className="h-3 w-3 shrink-0" />
                            Preview
                          </button>
                        )}
                        {onDownloadVersion && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDownloadVersion(taskFile.id, version.id);
                            }}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                              isOwn
                                ? 'border-white/30 bg-white/15 text-white hover:bg-white/25'
                                : 'border-slate-200 bg-white text-slate-700 shadow-2xs hover:bg-slate-100'
                            }`}
                          >
                            <Download className="h-3 w-3 shrink-0" />
                            Download
                          </button>
                        )}
                      </div>
                    </div>
                  </TranslatableChatBubble>
                </ChatBubbleRow>
              );
            } else if (ev.kind === 'requirement') {
              eventNode = (
                <DependencyChatBubble
                  reqItem={ev.payload}
                  colleagues={colleagues}
                  colleagueNames={colleagueNames}
                  currentEmployeeId={currentEmployeeId}
                  canManage={canManage}
                  onRefresh={refreshAll}
                  highlighted={highlightedReqId === ev.payload.id}
                />
              );
            } else if (ev.kind === 'requirement_response') {
              const { resp, reqItem } = ev.payload;
              const responder = resp.responder;
              const authorName = responder?.name || 'Teammate';
              const isOwn = responder?.id === currentEmployeeId;
              const isSimpleFulfillAck =
                resp.responseType === 'fulfill' &&
                (!resp.message || resp.message.trim().toLowerCase() === 'fulfilled');
              const verb =
                resp.responseType === 'fulfill'
                  ? `fulfilled "${reqItem.title}"`
                  : resp.responseType === 'reject'
                    ? `declined "${reqItem.title}"`
                    : resp.responseType === 'clarification_request'
                      ? `asked clarification on "${reqItem.title}"`
                      : `reverted on "${reqItem.title}"`;

              eventNode = (
                <ChatBubbleRow isOwn={isOwn} authorName={authorName}>
                  <TranslatableChatBubble
                    text={isSimpleFulfillAck ? '' : resp.message}
                    isOwn={isOwn}
                    className={`wf-chat-bubble max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm shadow-xs sm:max-w-[75%] ${
                      isOwn
                        ? 'wf-chat-bubble-own rounded-tr-sm text-white'
                        : 'rounded-tl-sm border border-slate-200/90 bg-white text-slate-800'
                    }`}
                    footerAction={
                      !isOwn && responder?.name ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            replyToAuthor(responder);
                          }}
                          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-blue-600 transition hover:bg-blue-50"
                        >
                          <Reply className="h-3 w-3" />
                          Reply
                        </button>
                      ) : null
                    }
                  >
                    <ChatMetaHeader
                      isOwn={isOwn}
                      authorName={authorName}
                      timestamp={resp.createdAt}
                      subtitle={verb}
                    />
                    {isSimpleFulfillAck ? (
                      <div
                        className={`mt-1 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium ${
                          isOwn
                            ? 'bg-white/15 text-white'
                            : 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200/80'
                        }`}
                      >
                        <Check className="h-3.5 w-3.5" />
                        Marked dependency as fulfilled
                      </div>
                    ) : (
                      <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed">
                        <MentionText
                          text={resp.message}
                          knownNames={colleagueNames}
                          isOwnBubble={isOwn}
                        />
                      </p>
                    )}
                  </TranslatableChatBubble>
                </ChatBubbleRow>
              );
            } else {
              // Standard Comment / Message / Revision Note
              const c = ev.payload;
              const isRevision = c.kind === 'revision';
              const authorName = c.author ? formatPersonName(c.author) : 'Team Member';
              const rawCommentId = resolveDeletableCommentId(c);
              const isDeletableComment = Boolean(rawCommentId);
              const isOwn = isOwnTaskComment(c, currentEmployeeId);
              const isCommentDeleted = Boolean(c.isDeleted);
              const explicitMentions = (c.mentions || [])
                .map((id) => employeeNameById.get(id))
                .filter(Boolean);
              const combinedNames = [...new Set([...colleagueNames, ...explicitMentions])];

              eventNode = (
                <ChatBubbleRow isOwn={isOwn} authorName={authorName}>
                  <TranslatableChatBubble
                    text={isCommentDeleted ? '' : c.body}
                    isOwn={isOwn}
                    canDelete={isDeletableComment}
                    isDeleted={isCommentDeleted}
                    deleting={deleteCommentMutation.isPending}
                    onDeleteScope={(scope) =>
                      rawCommentId &&
                      deleteCommentMutation.mutate({ commentId: rawCommentId, scope })
                    }
                    className={`wf-chat-bubble max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm shadow-xs sm:max-w-[75%] ${
                      isRevision
                        ? 'rounded-tl-sm border border-amber-300 bg-amber-50/90 text-amber-950'
                        : isOwn
                          ? 'wf-chat-bubble-own rounded-tr-sm text-white'
                          : 'rounded-tl-sm border border-slate-200/90 bg-white text-slate-800'
                    }`}
                    footerAction={
                      !isOwn && !isCommentDeleted && c.author?.name ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            replyToAuthor(c.author);
                          }}
                          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-blue-600 transition hover:bg-blue-50"
                        >
                          <Reply className="h-3 w-3" />
                          Reply
                        </button>
                      ) : null
                    }
                  >
                    <ChatMetaHeader
                      isOwn={isOwn}
                      authorName={authorName}
                      timestamp={c.createdAt}
                      subtitle={isRevision ? 'requested revision' : null}
                    />
                    {isCommentDeleted ? (
                      <p className="italic opacity-75">This message was deleted</p>
                    ) : (
                      <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed">
                        <MentionText text={c.body} knownNames={combinedNames} isOwnBubble={isOwn} />
                      </p>
                    )}
                  </TranslatableChatBubble>
                </ChatBubbleRow>
              );
            }

            return (
              <Fragment key={ev.id}>
                {renderDayDivider}
                {eventNode}
              </Fragment>
            );
          })
        )}
      </div>

      {/* Bottom Simple Chat Composer with File Attachment + @Mention Tagging */}
      <div className="min-w-0 space-y-2 border-t border-slate-200/80 bg-white/95 px-4 py-3 sm:px-5">
        {attachedFiles.length > 0 && (
          <div className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-blue-200 bg-blue-50/60 px-3 py-1.5 text-xs text-blue-900">
            <Paperclip className="h-3.5 w-3.5 shrink-0 text-blue-600" />
            {attachedFiles.map((f, idx) => (
              <span
                key={`${f.name}-${idx}`}
                className="inline-flex max-w-full min-w-0 items-center gap-1 rounded bg-white px-2 py-0.5 font-medium text-slate-800 ring-1 ring-blue-200/80"
              >
                <span className="min-w-0 max-w-[180px] truncate">{f.name}</span>
                <span className="shrink-0 text-[10px] text-slate-400">
                  ({formatBytes(f.size)})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setAttachedFiles((prev) => prev.filter((_, i) => i !== idx))
                  }
                  className="ml-0.5 shrink-0 text-slate-400 hover:text-rose-600"
                  aria-label={`Remove ${f.name}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
            <span className="text-[11px] text-blue-700">
              Tag <code>@Name</code> to share &amp; add this task to their task bar.
            </span>
          </div>
        )}

        <MentionComposer
          inputRef={composerInputRef}
          colleagues={colleagues}
          value={composerText}
          onChange={setComposerText}
          mentionIds={composerMentions}
          onMentionIdsChange={setComposerMentions}
          allowEmptySubmit={attachedFiles.length > 0}
          busy={sendMutation.isPending}
          placeholder={
            attachedFiles.length > 0
              ? 'Add note or @tag someone to send this file...'
              : 'Write a message... type @ to tag someone'
          }
          submitLabel={attachedFiles.length > 0 ? 'Send File' : 'Send'}
          leadingSlot={
            canUploadFile ? (
              <>
                <input
                  ref={filePickerRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    const list = Array.from(e.target.files || []);
                    if (list.length > 0) setAttachedFiles(list);
                  }}
                />
                <button
                  type="button"
                  onClick={() => filePickerRef.current?.click()}
                  title="Attach file to send in chat"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-600 transition hover:bg-slate-50 hover:text-blue-600"
                  aria-label="Attach file"
                >
                  <Paperclip className="h-4 w-4" />
                </button>
              </>
            ) : null
          }
          onSubmit={({ text, mentionEmployeeIds }) =>
            sendMutation.mutate({ text, mentionEmployeeIds })
          }
        />
      </div>

      {/* Modal Overlay for Raising a Dependency without Squashing Chat Stream */}
      {showAskDependency && canCreateReq && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]"
          onClick={() => setShowAskDependency(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Raise Dependency Request"
            className="custom-scrollbar w-full max-w-xl max-h-[88vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
            style={{
              background: 'var(--glass-bg-elevated, rgba(255, 255, 255, 0.96))',
              backdropFilter: 'var(--glass-blur, blur(16px))',
              WebkitBackdropFilter: 'var(--glass-blur, blur(16px))',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <GitPullRequest className="h-4 w-4 text-amber-600" />
                Raise Dependency Request
              </h3>
              <button
                type="button"
                onClick={() => setShowAskDependency(false)}
                className="rounded-lg p-1 text-slate-500 transition hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <RaiseRequirementForm
              fixedTaskId={task.id}
              onSuccess={async () => {
                setShowAskDependency(false);
                await refreshAll();
              }}
              onCancel={() => setShowAskDependency(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
