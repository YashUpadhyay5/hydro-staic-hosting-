import { useQuery } from '@tanstack/react-query';
import { BarChart3, Clock, GitCompareArrows, Layers, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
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
import { departmentApi } from '../../services/departmentApi.js';

function formatHours(mins) {
  const num = Number(mins || 0);
  if (num < 60) return `${num}m`;
  return `${(num / 60).toFixed(1)}h`;
}

export function ManagerAnalyticsPage() {
  const { activeOrganization } = useOrganization();
  const orgId = activeOrganization?.organizationId;
  const [departmentId, setDepartmentId] = useState('');

  const departmentsQuery = useQuery({
    queryKey: ['departments', orgId, 'analytics-filter'],
    queryFn: () => departmentApi.listDepartments({ flat: true }),
    enabled: Boolean(orgId),
  });

  const analyticsQuery = useQuery({
    queryKey: ['manager-analytics', orgId, departmentId],
    queryFn: () =>
      analyticsApi.getManagerAnalytics({
        ...(departmentId ? { departmentId } : {}),
      }),
    enabled: Boolean(orgId),
  });

  if (analyticsQuery.isLoading) {
    return <LoadingSpinner label="Computing management analytics..." />;
  }
  if (analyticsQuery.isError) {
    return <Alert variant="error">{extractApiError(analyticsQuery.error)}</Alert>;
  }

  const data = analyticsQuery.data || {};
  const kpis = data.kpis || {};
  const byStatus = data.distributions?.byStatus || {};
  const workload = data.workloadByEmployee || [];
  const bottlenecks = data.departmentBottlenecks || [];
  const comparisons = data.comparisonMetrics || {};
  const departments = Array.isArray(departmentsQuery.data) ? departmentsQuery.data : [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Management Analytics"
        subtitle="Real-time operational metrics across task completion, workload balance, dependency delays, and comparison activity."
        actions={
          <select
            value={departmentId}
            onChange={(e) => setDepartmentId(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium"
          >
            <option value="">All Departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        }
      />

      {/* Hydro KPI Grid */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Total Tasks"
          value={kpis.totalTasks || 0}
          subtext={`Completion rate: ${kpis.completionRatePercent || 0}%`}
          icon={Layers}
          tone="indigo"
        />
        <KpiCard
          label="Overdue / Blocked"
          value={`${kpis.overdueTasks || 0} / ${kpis.blockedTasks || 0}`}
          subtext={`Revisions requested: ${kpis.revisionRequestsCount || 0}`}
          icon={ShieldAlert}
          tone="rose"
        />
        <KpiCard
          label="Actual vs Estimated Effort"
          value={`${formatHours(kpis.totalLoggedMinutes)} / ${formatHours(kpis.totalEstimatedMinutes)}`}
          subtext={`Dependency wait: ${formatHours(kpis.totalWaitingMinutes)}`}
          icon={Clock}
          tone="amber"
        />
        <KpiCard
          label="File Comparisons"
          value={`${comparisons.completedComparisons || 0} / ${comparisons.totalComparisons || 0}`}
          subtext={`Avg delta elements: ${comparisons.avgChangesPerComparison || 0}`}
          icon={GitCompareArrows}
          tone="emerald"
        />
      </div>

      {/* Status Distribution */}
      <Card
        title="Task Status Distribution"
        actions={<BarChart3 className="h-4 w-4 text-slate-400" />}
      >
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {Object.entries(byStatus).length === 0 ? (
            <p className="text-xs text-slate-500">No tasks found in selection.</p>
          ) : (
            Object.entries(byStatus).map(([status, count]) => {
              const meta = TASK_STATUS_META[status] || { label: status, variant: 'neutral' };
              const pct = kpis.totalTasks ? Math.round((count / kpis.totalTasks) * 100) : 0;
              return (
                <div key={status} className="rounded-lg border border-slate-200 p-3">
                  <StatusBadge variant={meta.variant}>{meta.label}</StatusBadge>
                  <p className="mt-2 text-xl font-bold text-slate-900">{count}</p>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full bg-indigo-600"
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })
          )}
        </div>
      </Card>

      {/* Workload by Employee */}
      <Card title="Employee Workload & Execution Accountability">
        {workload.length === 0 ? (
          <EmptyState title="No active employees" description="Invite team members to track workload." />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-medium">Employee</th>
                  <th className="px-3 py-2 font-medium">Department</th>
                  <th className="px-3 py-2 font-medium">Active</th>
                  <th className="px-3 py-2 font-medium">Completed</th>
                  <th className="px-3 py-2 font-medium">Overdue</th>
                  <th className="px-3 py-2 font-medium">Est vs Logged</th>
                  <th className="px-3 py-2 font-medium">Revisions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {workload.map((w) => (
                  <tr key={w.employeeId}>
                    <td className="px-3 py-2 font-medium text-slate-900">
                      {w.name}
                      <div className="text-[11px] font-normal text-slate-500">
                        {w.designation || w.employeeCode}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-slate-600">{w.departmentName || '—'}</td>
                    <td className="px-3 py-2 text-slate-800">{w.assignedActiveCount}</td>
                    <td className="px-3 py-2 text-emerald-700">{w.completedCount}</td>
                    <td className="px-3 py-2 text-rose-700">{w.overdueCount}</td>
                    <td className="px-3 py-2 text-slate-700">
                      {formatHours(w.estimatedMinutes)} / {formatHours(w.loggedMinutes)}
                    </td>
                    <td className="px-3 py-2 text-slate-700">{w.revisionRequestsCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Department Bottlenecks */}
      <Card title="Department Bottlenecks & Requirement Wait Attribution">
        {bottlenecks.length === 0 ? (
          <p className="text-xs text-slate-500">No departments configured.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-medium">Department</th>
                  <th className="px-3 py-2 font-medium">Tasks</th>
                  <th className="px-3 py-2 font-medium">Blocked</th>
                  <th className="px-3 py-2 font-medium">Open Reqs</th>
                  <th className="px-3 py-2 font-medium">Fulfilled Reqs</th>
                  <th className="px-3 py-2 font-medium">Avg Turnaround</th>
                  <th className="px-3 py-2 font-medium">Total Wait Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {bottlenecks.map((b) => (
                  <tr key={b.departmentId}>
                    <td className="px-3 py-2 font-medium text-slate-900">{b.departmentName}</td>
                    <td className="px-3 py-2 text-slate-700">{b.totalTasks}</td>
                    <td className="px-3 py-2 text-rose-700">{b.blockedTasks}</td>
                    <td className="px-3 py-2 text-amber-700">{b.openRequirementsCount}</td>
                    <td className="px-3 py-2 text-emerald-700">{b.fulfilledRequirementsCount}</td>
                    <td className="px-3 py-2 text-slate-600">
                      {b.avgRequirementTurnaroundMinutes != null
                        ? formatHours(b.avgRequirementTurnaroundMinutes)
                        : '—'}
                    </td>
                    <td className="px-3 py-2 font-medium text-slate-800">
                      {formatHours(b.totalWaitingMinutes)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
