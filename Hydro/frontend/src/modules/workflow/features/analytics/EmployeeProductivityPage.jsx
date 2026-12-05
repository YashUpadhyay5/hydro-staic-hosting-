import { useQuery } from '@tanstack/react-query';
import { Award, CheckSquare, Clock, FileCheck2, GitPullRequest } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Alert } from '../../components/common/Alert.jsx';
import { Card } from '../../components/common/Card.jsx';
import { EmptyState } from '../../components/common/EmptyState.jsx';
import { KpiCard, PageHeader } from '../../components/common/HydroUI.jsx';
import { LoadingSpinner } from '../../components/common/LoadingSpinner.jsx';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { TASK_STATUS_META } from '../../constants/tasks.js';
import { useOrganization } from '../../hooks/useOrganization.js';
import { analyticsApi } from '../../services/analyticsApi.js';
import { extractApiError } from '../../services/apiClient.js';

function formatHours(mins) {
  const num = Number(mins || 0);
  if (num < 60) return `${num}m`;
  return `${(num / 60).toFixed(1)}h`;
}

export function EmployeeProductivityPage() {
  const { activeOrganization } = useOrganization();
  const orgId = activeOrganization?.organizationId;

  const prodQuery = useQuery({
    queryKey: ['employee-productivity', orgId],
    queryFn: () => analyticsApi.getEmployeeProductivity(),
    enabled: Boolean(orgId),
  });

  if (prodQuery.isLoading) {
    return <LoadingSpinner label="Loading personal productivity metrics..." />;
  }
  if (prodQuery.isError) {
    return <Alert variant="error">{extractApiError(prodQuery.error)}</Alert>;
  }

  const summary = prodQuery.data?.summary || {};
  const recentTasks = prodQuery.data?.recentTasks || [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="My Productivity & Execution Metrics"
        subtitle="Personal overview of assigned deliverables, milestones, tracked hours, and dependency responsiveness."
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Assigned Tasks"
          value={summary.assignedTotal || 0}
          subtext={`Completed: ${summary.completedCount || 0} | Overdue: ${summary.overdueCount || 0}`}
          icon={CheckSquare}
          tone="blue"
        />
        <KpiCard
          label="Milestones Delivered"
          value={`${summary.milestonesCompletedCount || 0} / ${summary.milestonesTotalCount || 0}`}
          subtext={`Avg task progress: ${summary.avgProgressPercent || 0}%`}
          icon={Award}
          tone="emerald"
        />
        <KpiCard
          label="Time Tracked vs Estimated"
          value={`${formatHours(summary.loggedMinutes)} / ${formatHours(summary.estimatedMinutesAssigned)}`}
          subtext={`Billable logged: ${formatHours(summary.billableMinutes)}`}
          icon={Clock}
          tone="amber"
        />
        <KpiCard
          label="Requirements & Files"
          value={`${summary.uploadedVersionsCount || 0} versions`}
          subtext={`Pending reqs to answer: ${summary.requirementsAssignedToMePendingCount || 0}`}
          icon={FileCheck2}
          tone="violet"
        />
      </div>

      <Card
        title="My Recent Tasks"
        actions={<GitPullRequest className="h-4 w-4 text-slate-400" />}
      >
        {recentTasks.length === 0 ? (
          <EmptyState
            title="No tasks assigned yet"
            description="Tasks assigned to you by a line manager will appear here."
          />
        ) : (
          <div className="divide-y divide-slate-200">
            {recentTasks.map((t) => {
              const badge = TASK_STATUS_META[t.status] || { label: t.status, variant: 'neutral' };
              return (
                <div
                  key={t.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                >
                  <div>
                    <Link
                      to={`/workflow/tasks/${t.id}`}
                      className="font-semibold text-indigo-700 hover:underline"
                    >
                      {t.taskNumber} — {t.title}
                    </Link>
                    <p className="text-xs text-slate-500">
                      Progress: {t.progress}%
                      {t.dueDate ? ` • Due ${new Date(t.dueDate).toLocaleDateString()}` : ''}
                    </p>
                  </div>
                  <StatusBadge variant={badge.variant}>{badge.label}</StatusBadge>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
