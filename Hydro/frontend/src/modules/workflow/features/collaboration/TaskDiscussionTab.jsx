import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Edit2, MessageSquare, Reply, Send, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { io as createSocketClient } from 'socket.io-client';
import { Alert } from '../../components/common/Alert.jsx';
import { Button } from '../../components/common/Button.jsx';
import { Card } from '../../components/common/Card.jsx';
import { EmptyState } from '../../components/common/EmptyState.jsx';
import { LoadingSpinner } from '../../components/common/LoadingSpinner.jsx';
import { useOrganization } from '../../hooks/useOrganization.js';
import { extractApiError, getAuthToken } from '../../services/apiClient.js';
import { collaborationApi } from '../../services/collaborationApi.js';
import { employeeApi } from '../../services/employeeApi.js';

function CommentItem({
  comment,
  replies,
  currentEmployeeId,
  canManage,
  onReplySubmit,
  onEditSubmit,
  onDelete,
  isBusy,
}) {
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyBody, setReplyBody] = useState('');
  const [editOpen, setEditOpen] = useState(false);
  const [editBody, setEditBody] = useState(comment.body);

  const isAuthor = comment.authorEmployeeId === currentEmployeeId;

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3.5 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <span className="font-semibold text-slate-900">
            {comment.author?.name || 'Employee'}
          </span>
          <span className="ml-2 text-xs text-slate-400">
            {new Date(comment.createdAt).toLocaleString()}
            {comment.editedAt ? ' (edited)' : ''}
          </span>
        </div>
        {!comment.isDeleted && (
          <div className="flex items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setReplyOpen((p) => !p)}
              className="inline-flex items-center gap-1 rounded px-2 py-1 text-slate-600 hover:bg-slate-100"
            >
              <Reply className="h-3 w-3" />
              Reply
            </button>
            {isAuthor && (
              <button
                type="button"
                onClick={() => {
                  setEditBody(comment.body);
                  setEditOpen((p) => !p);
                }}
                className="inline-flex items-center gap-1 rounded px-2 py-1 text-slate-600 hover:bg-slate-100"
              >
                <Edit2 className="h-3 w-3" />
                Edit
              </button>
            )}
            {(isAuthor || canManage) && (
              <button
                type="button"
                onClick={() => onDelete(comment.id)}
                className="inline-flex items-center gap-1 rounded px-2 py-1 text-rose-600 hover:bg-rose-50"
              >
                <Trash2 className="h-3 w-3" />
                Delete
              </button>
            )}
          </div>
        )}
      </div>

      {editOpen ? (
        <form
          className="mt-2 space-y-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!editBody.trim()) return;
            await onEditSubmit(comment.id, editBody.trim());
            setEditOpen(false);
          }}
        >
          <textarea
            rows={2}
            value={editBody}
            onChange={(e) => setEditBody(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="secondary" type="button" onClick={() => setEditOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" type="submit" loading={isBusy}>
              Save Edit
            </Button>
          </div>
        </form>
      ) : (
        <p
          className={`mt-1.5 whitespace-pre-wrap ${
            comment.isDeleted ? 'italic text-slate-400' : 'text-slate-800'
          }`}
        >
          {comment.body}
        </p>
      )}

      {replyOpen && (
        <form
          className="mt-3 flex gap-2 border-t border-slate-100 pt-2.5"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!replyBody.trim()) return;
            await onReplySubmit(comment.id, replyBody.trim());
            setReplyBody('');
            setReplyOpen(false);
          }}
        >
          <input
            type="text"
            value={replyBody}
            onChange={(e) => setReplyBody(e.target.value)}
            placeholder="Write a threaded reply..."
            className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          />
          <Button size="sm" type="submit" loading={isBusy}>
            Reply
          </Button>
        </form>
      )}

      {replies.length > 0 && (
        <div className="mt-3 space-y-2 border-l-2 border-slate-200 pl-3">
          {replies.map((r) => (
            <CommentItem
              key={r.id}
              comment={r}
              replies={[]}
              currentEmployeeId={currentEmployeeId}
              canManage={canManage}
              onReplySubmit={onReplySubmit}
              onEditSubmit={onEditSubmit}
              onDelete={onDelete}
              isBusy={isBusy}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function TaskDiscussionTab({ taskId }) {
  const { activeOrganization, currentEmployeeId, hasPermission } = useOrganization();
  const orgId = activeOrganization?.organizationId;
  const queryClient = useQueryClient();

  const [body, setBody] = useState('');
  const [mentionId, setMentionId] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const commentsQuery = useQuery({
    queryKey: ['task-comments', orgId, taskId],
    queryFn: () => collaborationApi.listComments(taskId, { limit: 100 }),
    enabled: Boolean(orgId && taskId),
  });

  const employeesQuery = useQuery({
    queryKey: ['employees', orgId, 'mentions'],
    queryFn: () => employeeApi.listEmployees({ limit: 100 }),
    enabled: Boolean(orgId),
  });

  useEffect(() => {
    const token = getAuthToken();
    if (!orgId || !taskId || !token) return undefined;

    const socketUrl = import.meta.env.VITE_SOCKET_URL || undefined;
    const socket = createSocketClient(socketUrl, {
      path: '/workflow-socket.io',
      auth: { token, organizationId: orgId },
      transports: ['websocket', 'polling'],
    });

    socket.on('connect', () => {
      socket.emit('task:join', { taskId });
    });

    const refresh = () => {
      queryClient.invalidateQueries({ queryKey: ['task-comments', orgId, taskId] });
    };
    socket.on('comment:created', refresh);
    socket.on('comment:updated', refresh);
    socket.on('comment:deleted', refresh);

    return () => {
      socket.emit('task:leave', { taskId });
      socket.disconnect();
    };
  }, [orgId, taskId, queryClient]);

  const refreshAll = async () => {
    await queryClient.invalidateQueries({ queryKey: ['task-comments', orgId, taskId] });
    await queryClient.invalidateQueries({ queryKey: ['task-activities', orgId, taskId] });
  };

  const createMutation = useMutation({
    mutationFn: (payload) => collaborationApi.createComment(taskId, payload),
    onSuccess: async () => {
      setBody('');
      setMentionId('');
      setErrorMsg('');
      await refreshAll();
    },
    onError: (err) => setErrorMsg(extractApiError(err, 'Failed posting comment')),
  });

  const editMutation = useMutation({
    mutationFn: ({ commentId, nextBody }) =>
      collaborationApi.updateComment(taskId, commentId, nextBody),
    onSuccess: refreshAll,
    onError: (err) => setErrorMsg(extractApiError(err, 'Failed updating comment')),
  });

  const deleteMutation = useMutation({
    mutationFn: (commentId) => collaborationApi.deleteComment(taskId, commentId),
    onSuccess: refreshAll,
    onError: (err) => setErrorMsg(extractApiError(err, 'Failed deleting comment')),
  });

  const allComments = commentsQuery.data?.data || [];
  const rootComments = allComments.filter((c) => !c.parentCommentId);
  const repliesByParent = new Map();
  for (const c of allComments) {
    if (c.parentCommentId) {
      if (!repliesByParent.has(c.parentCommentId)) {
        repliesByParent.set(c.parentCommentId, []);
      }
      repliesByParent.get(c.parentCommentId).push(c);
    }
  }

  const employees = employeesQuery.data?.data || [];
  const canManage = hasPermission('task:manage');

  return (
    <div className="space-y-4">
      <Card
        title="Task Discussion & Mentions"
        subtitle="Threaded real-time discussions synced over authenticated Socket.IO rooms."
      >
        {errorMsg && (
          <div className="mb-3">
            <Alert variant="error">{errorMsg}</Alert>
          </div>
        )}
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!body.trim()) return;
            createMutation.mutate({
              body: body.trim(),
              mentionEmployeeIds: mentionId ? [mentionId] : [],
            });
          }}
        >
          <textarea
            rows={3}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Share an update, review note, or ask a question..."
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <select
              value={mentionId}
              onChange={(e) => setMentionId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
            >
              <option value="">Optional @mention teammate...</option>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  @{emp.user?.name || emp.employeeCode} ({emp.designation || 'Employee'})
                </option>
              ))}
            </select>
            <Button
              type="submit"
              size="sm"
              loading={createMutation.isPending}
              disabled={!body.trim()}
            >
              <Send className="h-3.5 w-3.5" />
              Post Comment
            </Button>
          </div>
        </form>
      </Card>

      {commentsQuery.isLoading ? (
        <LoadingSpinner label="Loading discussion thread..." />
      ) : commentsQuery.isError ? (
        <Alert variant="error">{extractApiError(commentsQuery.error)}</Alert>
      ) : rootComments.length === 0 ? (
        <EmptyState
          title="No comments yet"
          description="Start the discussion thread above to collaborate with assignees and managers."
        />
      ) : (
        <div className="space-y-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
            <MessageSquare className="h-3.5 w-3.5" />
            {allComments.length} Comments
          </div>
          {rootComments.map((comment) => (
            <CommentItem
              key={comment.id}
              comment={comment}
              replies={repliesByParent.get(comment.id) || []}
              currentEmployeeId={currentEmployeeId}
              canManage={canManage}
              isBusy={
                createMutation.isPending ||
                editMutation.isPending ||
                deleteMutation.isPending
              }
              onReplySubmit={(parentCommentId, replyText) =>
                createMutation.mutateAsync({ body: replyText, parentCommentId })
              }
              onEditSubmit={(commentId, nextBody) =>
                editMutation.mutateAsync({ commentId, nextBody })
              }
              onDelete={(commentId) => deleteMutation.mutateAsync(commentId)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
