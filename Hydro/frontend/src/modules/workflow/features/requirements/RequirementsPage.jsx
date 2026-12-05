import { useQuery, useQueryClient } from '@tanstack/react-query';
import { GitPullRequest, Plus } from 'lucide-react';
import { useState } from 'react';
import { Alert } from '../../components/common/Alert.jsx';
import { Button } from '../../components/common/Button.jsx';
import { Card } from '../../components/common/Card.jsx';
import { EmptyState } from '../../components/common/EmptyState.jsx';
import { PageHeader, SegmentedTabs } from '../../components/common/HydroUI.jsx';
import { LoadingSpinner } from '../../components/common/LoadingSpinner.jsx';
import { REQUIREMENT_STATUS_BADGES } from '../../constants/tasks.js';
import { useOrganization } from '../../hooks/useOrganization.js';
import { extractApiError } from '../../services/apiClient.js';
import { requirementApi } from '../../services/requirementApi.js';
import { RaiseRequirementForm } from './RaiseRequirementForm.jsx';
import { RequirementCard } from './TaskRequirementsTab.jsx';

export function RequirementsPage() {
  const { activeOrganization, hasPermission } = useOrganization();
  const orgId = activeOrganization?.organizationId;
  const canReadAll = hasPermission('task:read_all');
  const canCreate = hasPermission('requirement:create');
  const queryClient = useQueryClient();

  const [scope, setScope] = useState('assigned_to_me');
  const [statusFilter, setStatusFilter] = useState('');
  const [showRaiseForm, setShowRaiseForm] = useState(false);
  const [feedback, setFeedback] = useState('');

  const reqsQuery = useQuery({
    queryKey: ['requirements', orgId, 'monitor', scope, statusFilter],
    queryFn: () =>
      requirementApi.listRequirements({
        scope,
        limit: 50,
        ...(statusFilter ? { status: statusFilter } : {}),
      }),
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['requirements', orgId] });
  const items = reqsQuery.data?.data || [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Dependency & Data Requests"
        subtitle="Tag anyone to request files or data you need, and fulfill requests tagged to you."
        actions={
          <>
            <SegmentedTabs
              value={scope}
              onChange={setScope}
              options={[
                { value: 'assigned_to_me', label: 'Tagged to Me' },
                { value: 'raised_by_me', label: 'Raised by Me' },
                ...(canReadAll ? [{ value: 'all', label: 'All Organization' }] : []),
              ]}
            />
            {canCreate && (
              <Button size="sm" onClick={() => setShowRaiseForm((v) => !v)}>
                <Plus className="h-4 w-4" />
                Request Data / Tag Person
              </Button>
            )}
          </>
        }
      />

      {feedback && <Alert variant="success">{feedback}</Alert>}

      {showRaiseForm && canCreate && (
        <Card
          title="Raise Dependency / Data Request"
          subtitle="Tag any colleague or manager; the request will appear on their dashboard immediately."
        >
          <RaiseRequirementForm
            onSuccess={async (created) => {
              setShowRaiseForm(false);
              setScope('raised_by_me');
              setFeedback(`Dependency request "${created.title}" sent.`);
              await refresh();
            }}
            onCancel={() => setShowRaiseForm(false)}
          />
        </Card>
      )}

      <div className="flex items-center gap-3">
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">All Statuses</option>
          {Object.entries(REQUIREMENT_STATUS_BADGES).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </select>
      </div>

      {reqsQuery.isLoading ? (
        <LoadingSpinner label="Loading requirements..." />
      ) : reqsQuery.isError ? (
        <Alert variant="error">{extractApiError(reqsQuery.error)}</Alert>
      ) : items.length === 0 ? (
        <EmptyState
          icon={GitPullRequest}
          title="No requirements match this view"
          description="Switch tabs above or raise a requirement inside any task."
        />
      ) : (
        <div className="space-y-3">
          {items.map((reqItem) => (
            <RequirementCard key={reqItem.id} reqItem={reqItem} onRefresh={refresh} />
          ))}
        </div>
      )}
    </div>
  );
}
