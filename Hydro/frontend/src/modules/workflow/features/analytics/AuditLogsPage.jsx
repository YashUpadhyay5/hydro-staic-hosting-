import { useQuery } from '@tanstack/react-query';
import { Shield } from 'lucide-react';
import { useState } from 'react';
import { Alert } from '../../components/common/Alert.jsx';
import { Button } from '../../components/common/Button.jsx';
import { Card } from '../../components/common/Card.jsx';
import { EmptyState } from '../../components/common/EmptyState.jsx';
import { PageHeader } from '../../components/common/HydroUI.jsx';
import { LoadingSpinner } from '../../components/common/LoadingSpinner.jsx';
import { useOrganization } from '../../hooks/useOrganization.js';
import { analyticsApi } from '../../services/analyticsApi.js';
import { extractApiError } from '../../services/apiClient.js';
import { formatDateTime } from '../../utils/fileHelpers.js';

export function AuditLogsPage() {
  const { activeOrganization } = useOrganization();
  const orgId = activeOrganization?.organizationId;
  const [actionFilter, setActionFilter] = useState('');
  const [resourceFilter, setResourceFilter] = useState('');
  const [page, setPage] = useState(1);

  const logsQuery = useQuery({
    queryKey: ['audit-logs', orgId, actionFilter, resourceFilter, page],
    queryFn: () =>
      analyticsApi.listAuditLogs({
        ...(actionFilter.trim() ? { action: actionFilter.trim() } : {}),
        ...(resourceFilter.trim() ? { resourceType: resourceFilter.trim() } : {}),
        page,
        limit: 25,
      }),
    enabled: Boolean(orgId),
  });

  const items = logsQuery.data?.data || [];
  const meta = logsQuery.data?.meta || {};

  return (
    <div className="space-y-4">
      <PageHeader
        title="Organization Audit Explorer"
        subtitle="Immutable tenant-isolated audit log tracking authentication, RBAC changes, task approvals, document uploads, comparisons, and time corrections."
      />

      <Card>
        <div className="grid gap-3 sm:grid-cols-2">
          <input
            type="text"
            value={actionFilter}
            onChange={(e) => {
              setActionFilter(e.target.value);
              setPage(1);
            }}
            placeholder="Filter exact action (e.g. TASK_APPROVED, FILE_VERSION_UPLOADED)"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="text"
            value={resourceFilter}
            onChange={(e) => {
              setResourceFilter(e.target.value);
              setPage(1);
            }}
            placeholder="Filter resource type (e.g. task, file_version, time_entry)"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
      </Card>

      {logsQuery.isLoading ? (
        <LoadingSpinner label="Loading audit log ledger..." />
      ) : logsQuery.isError ? (
        <Alert variant="error">{extractApiError(logsQuery.error)}</Alert>
      ) : items.length === 0 ? (
        <EmptyState
          title="No matching audit records"
          description="Try clearing the filters or perform actions in the workspace."
        />
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-medium">Timestamp</th>
                  <th className="px-3 py-2 font-medium">Action</th>
                  <th className="px-3 py-2 font-medium">Actor</th>
                  <th className="px-3 py-2 font-medium">Resource</th>
                  <th className="px-3 py-2 font-medium">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {items.map((log) => (
                  <tr key={log.id}>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-500">
                      {formatDateTime(log.createdAt)}
                    </td>
                    <td className="px-3 py-2 font-mono font-semibold text-slate-900">
                      <span className="inline-flex items-center gap-1">
                        <Shield className="h-3 w-3 text-indigo-600" />
                        {log.action}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-slate-700">
                      {log.actor?.name || 'System'}
                      {log.actor?.email && (
                        <div className="text-[11px] text-slate-400">{log.actor.email}</div>
                      )}
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-600">
                      {log.resourceType}
                      {log.resourceId ? ` (${log.resourceId.slice(0, 8)}...)` : ''}
                    </td>
                    <td className="max-w-xs truncate px-3 py-2 font-mono text-[11px] text-slate-500">
                      {JSON.stringify(log.metadata || {})}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {meta.totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between text-xs text-slate-600">
              <span>
                Page {meta.page} of {meta.totalPages} ({meta.total} entries)
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={page >= meta.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
