import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, RefreshCw } from 'lucide-react';
import { useEffect } from 'react';
import { io as createSocketClient } from 'socket.io-client';
import { Alert } from '../../components/common/Alert.jsx';
import { Button } from '../../components/common/Button.jsx';
import { Card } from '../../components/common/Card.jsx';
import { EmptyState } from '../../components/common/EmptyState.jsx';
import { LoadingSpinner } from '../../components/common/LoadingSpinner.jsx';
import { useOrganization } from '../../hooks/useOrganization.js';
import { extractApiError, getAuthToken } from '../../services/apiClient.js';
import { collaborationApi } from '../../services/collaborationApi.js';

export function TaskActivityTab({ taskId }) {
  const { activeOrganization } = useOrganization();
  const orgId = activeOrganization?.organizationId;
  const queryClient = useQueryClient();

  const activitiesQuery = useQuery({
    queryKey: ['task-activities', orgId, taskId],
    queryFn: () => collaborationApi.listActivities(taskId, { limit: 100 }),
    enabled: Boolean(orgId && taskId),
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
    socket.on('activity:created', () => {
      queryClient.invalidateQueries({ queryKey: ['task-activities', orgId, taskId] });
    });

    return () => {
      socket.emit('task:leave', { taskId });
      socket.disconnect();
    };
  }, [orgId, taskId, queryClient]);

  const items = activitiesQuery.data?.data || [];

  return (
    <Card
      title="Durable Task Activity Feed"
      subtitle="Chronological execution, approval, requirement, file, comparison, and discussion events."
      actions={
        <Button
          size="sm"
          variant="secondary"
          onClick={() =>
            queryClient.invalidateQueries({ queryKey: ['task-activities', orgId, taskId] })
          }
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </Button>
      }
    >
      {activitiesQuery.isLoading ? (
        <LoadingSpinner label="Loading activity timeline..." />
      ) : activitiesQuery.isError ? (
        <Alert variant="error">{extractApiError(activitiesQuery.error)}</Alert>
      ) : items.length === 0 ? (
        <EmptyState
          title="No recorded activities yet"
          description="Actions on milestones, files, comparisons, requirements, and comments will appear here."
        />
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <div
              key={item.id}
              className="flex items-start gap-3 rounded-lg border border-slate-200 px-3.5 py-2.5 text-xs"
            >
              <Activity className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">
                    {item.actor?.name || 'System'}
                  </span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-600">
                    {item.activityType}
                  </span>
                </div>
                <p className="mt-1 text-slate-700">{item.summary}</p>
                <p className="mt-1 text-[11px] text-slate-400">
                  {new Date(item.createdAt).toLocaleString()}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
