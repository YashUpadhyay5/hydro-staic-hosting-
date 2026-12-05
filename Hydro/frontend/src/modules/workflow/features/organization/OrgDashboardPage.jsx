import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Copy,
  GitPullRequest,
  MessageSquare,
  Plus,
  Send,
  Sparkles,
  Users,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { RaiseRequirementForm } from '../requirements/RaiseRequirementForm.jsx';
import { RequirementCard } from '../requirements/TaskRequirementsTab.jsx';
import { TaskDrawerPanel } from '../tasks/TaskDrawerPanel.jsx';
import { TaskListTable } from '../tasks/TaskListTable.jsx';
import { Alert } from '../../components/common/Alert.jsx';
import { Button } from '../../components/common/Button.jsx';
import { Card } from '../../components/common/Card.jsx';
import { EmptyState } from '../../components/common/EmptyState.jsx';
import { KpiCard, PageHeader, SegmentedTabs } from '../../components/common/HydroUI.jsx';
import { LoadingSpinner } from '../../components/common/LoadingSpinner.jsx';
import { FormField } from '../../components/forms/FormField.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { useOrganization } from '../../hooks/useOrganization.js';
import { extractApiError } from '../../services/apiClient.js';
import { employeeApi } from '../../services/employeeApi.js';
import { fileApi } from '../../services/fileApi.js';
import { messageApi } from '../../services/messageApi.js';
import { requirementApi } from '../../services/requirementApi.js';
import { taskApi } from '../../services/taskApi.js';
import {
  formatDateTime,
  formatRequirementAge,
  isRequirementEscalated,
  isTaskOverdue,
} from '../../utils/fileHelpers.js';

function filterTaskCard(task, filterKey) {
  if (filterKey === 'overdue') {
    return isTaskOverdue(task);
  }
  if (filterKey === 'pending_review') {
    return ['submitted', 'under_review'].includes(task.status);
  }
  if (filterKey === 'needs_attention') {
    return ['revision_requested', 'blocked'].includes(task.status);
  }
  if (filterKey === 'active') {
    return ['assigned', 'accepted', 'in_progress'].includes(task.status);
  }
  if (filterKey === 'review') {
    return ['submitted', 'under_review', 'revision_requested'].includes(task.status);
  }
  if (filterKey === 'completed') {
    return task.status === 'completed';
  }
  return true;
}

export function OrgDashboardPage() {
  const navigate = useNavigate();
  const [drawerTaskId, setDrawerTaskId] = useState(null);
  const { activeOrganization } = useAuth();
  const { hasPermission, currentEmployeeId } = useOrganization();
  const orgId = activeOrganization?.organizationId;
  const queryClient = useQueryClient();

  const isManager = hasPermission('task:create');
  const canCreateRequest = hasPermission('requirement:create');

  const [showAssignForm, setShowAssignForm] = useState(false);
  const [showRequestForm, setShowRequestForm] = useState(false);
  const [requestTab, setRequestTab] = useState('incoming');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskAssignedTo, setTaskAssignedTo] = useState('');
  const [taskPriority, setTaskPriority] = useState('medium');
  const [taskDueDate, setTaskDueDate] = useState('');
  const [taskDescription, setTaskDescription] = useState('');
  const [referenceFile, setReferenceFile] = useState(null);
  const [assignFeedback, setAssignFeedback] = useState({ type: '', text: '' });
  const [taskScope, setTaskScope] = useState('involved');
  const [cardFilter, setCardFilter] = useState('all');
  const [copiedStandup, setCopiedStandup] = useState(false);
  const [nowMs] = useState(() => Date.now());

  const incomingRequirementsQuery = useQuery({
    queryKey: ['requirements', orgId, 'dashboard-incoming'],
    queryFn: () => requirementApi.listRequirements({ scope: 'assigned_to_me', limit: 30 }),
    enabled: Boolean(orgId),
  });

  const raisedRequirementsQuery = useQuery({
    queryKey: ['requirements', orgId, 'dashboard-raised'],
    queryFn: () => requirementApi.listRequirements({ scope: 'raised_by_me', limit: 30 }),
    enabled: Boolean(orgId),
  });

  const managerRequirementsQuery = useQuery({
    queryKey: ['requirements', orgId, 'dashboard-all-escalation'],
    queryFn: () => requirementApi.listRequirements({ scope: 'all', limit: 50 }),
    enabled: Boolean(orgId && isManager),
  });

  const assignableQuery = useQuery({
    queryKey: ['employees', orgId, 'assignable'],
    queryFn: () => employeeApi.listAssignableEmployees(),
    enabled: Boolean(orgId && isManager && showAssignForm),
  });

  const dashboardTasksQuery = useQuery({
    queryKey: ['tasks', orgId, isManager ? `manager-cards-${taskScope}` : 'employee-cards'],
    queryFn: () =>
      taskApi.listTasks({
        limit: 50,
        includeSummary: 'true',
        ...(isManager
          ? taskScope === 'involved'
            ? { involved: 'true' }
            : taskScope === 'assigned_to_me'
              ? { mine: 'true' }
              : taskScope === 'created_by_me'
                ? { createdByMe: 'true' }
                : {}
          : { involved: 'true' }),
      }),
    enabled: Boolean(orgId),
    refetchInterval: (query) => {
      if (!isManager) return false;
      const items = query.state.data?.data || [];
      const hasPendingDiff = items.some((t) => {
        const st = t.summary?.latestComparison?.status;
        return st === 'queued' || st === 'processing';
      });
      return hasPendingDiff ? 4000 : false;
    },
  });

  const assignWorkMutation = useMutation({
    mutationFn: async () => {
      const selectedEmp = (assignableQuery.data || []).find((e) => e.id === taskAssignedTo);
      const created = await taskApi.createTask({
        title: taskTitle.trim(),
        description: taskDescription.trim() || undefined,
        assignedTo: taskAssignedTo,
        departmentId: selectedEmp?.departmentId || undefined,
        priority: taskPriority,
        visibility: 'organization',
        dueDate: taskDueDate || undefined,
      });

      if (referenceFile) {
        await fileApi.uploadTaskFileVersion(created.id, {
          file: referenceFile,
          title: referenceFile.name,
          category: 'manager_reference',
          changeDescription: 'Initial manager reference file',
          designateAsReference: true,
        });
      }
      return created;
    },
    onSuccess: async (created) => {
      setAssignFeedback({
        type: 'success',
        text: `Assigned ${created.taskNumber} (${created.title}) to ${created.assignee?.name || 'employee'}.`,
      });
      setShowAssignForm(false);
      setTaskTitle('');
      setTaskAssignedTo('');
      setTaskPriority('medium');
      setTaskDueDate('');
      setTaskDescription('');
      setReferenceFile(null);
      await queryClient.invalidateQueries({ queryKey: ['tasks', orgId] });
    },
    onError: (err) => {
      setAssignFeedback({ type: 'error', text: extractApiError(err, 'Failed to assign task') });
    },
  });

  const involvedTasksQuery = useQuery({
    queryKey: ['tasks', orgId, 'manager-cards-involved'],
    queryFn: () =>
      taskApi.listTasks({
        limit: 50,
        includeSummary: 'true',
        involved: 'true',
      }),
    enabled: Boolean(orgId && isManager && taskScope !== 'involved'),
  });

  const assignableEmployees = assignableQuery.data || [];
  const allCards = useMemo(() => dashboardTasksQuery.data?.data || [], [dashboardTasksQuery.data]);
  const involvedCards = useMemo(() => {
    if (!isManager || taskScope === 'involved') return allCards;
    return involvedTasksQuery.data?.data || allCards;
  }, [isManager, taskScope, allCards, involvedTasksQuery.data]);
  const visibleCards = useMemo(
    () => allCards.filter((t) => filterTaskCard(t, cardFilter)),
    [allCards, cardFilter]
  );

  const assignedByMeCount = useMemo(
    () =>
      involvedCards.filter((t) => t.createdById === currentEmployeeId && Boolean(t.assignedToId))
        .length,
    [involvedCards, currentEmployeeId]
  );
  const assignedToMeTasks = useMemo(
    () => involvedCards.filter((t) => t.assignedToId === currentEmployeeId),
    [involvedCards, currentEmployeeId]
  );
  const assignedToMeCount = assignedToMeTasks.length;
  const assignedToMeOpenCount = useMemo(
    () => assignedToMeTasks.filter((t) => !['completed', 'cancelled'].includes(t.status)).length,
    [assignedToMeTasks]
  );
  const assignedToMeDoneCount = useMemo(
    () => assignedToMeTasks.filter((t) => t.status === 'completed').length,
    [assignedToMeTasks]
  );
  const overdueCount = useMemo(() => allCards.filter((t) => isTaskOverdue(t)).length, [allCards]);
  const pendingReviewCount = useMemo(
    () =>
      allCards.filter((t) =>
        isManager
          ? filterTaskCard(t, 'pending_review') && t.createdById === currentEmployeeId
          : filterTaskCard(t, 'pending_review')
      ).length,
    [allCards, isManager, currentEmployeeId]
  );
  const needsAttentionCount = useMemo(
    () => allCards.filter((t) => filterTaskCard(t, 'needs_attention')).length,
    [allCards]
  );
  const activeCount = useMemo(
    () => allCards.filter((t) => filterTaskCard(t, 'active')).length,
    [allCards]
  );
  const completedCount = useMemo(
    () => allCards.filter((t) => filterTaskCard(t, 'completed')).length,
    [allCards]
  );

  // Deduplicated open requests >24h for red escalation alerting
  const escalatedRequests = useMemo(() => {
    const combined = [
      ...(managerRequirementsQuery.data?.data || []),
      ...(incomingRequirementsQuery.data?.data || []),
      ...(raisedRequirementsQuery.data?.data || []),
    ];
    const seen = new Map();
    for (const item of combined) {
      if (item?.id && !seen.has(item.id) && isRequirementEscalated(item, nowMs, 24)) {
        seen.set(item.id, item);
      }
    }
    return [...seen.values()].sort(
      (a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
    );
  }, [
    managerRequirementsQuery.data,
    incomingRequirementsQuery.data,
    raisedRequirementsQuery.data,
    nowMs,
  ]);

  // Auto-generated 3-line Async Daily Stand-Up Brief
  const standupSummary = useMemo(() => {
    const cutoff24h = nowMs - 24 * 60 * 60 * 1000;
    const completed24h = allCards.filter(
      (t) =>
        t.status === 'completed' &&
        t.updatedAt &&
        new Date(t.updatedAt).getTime() >= cutoff24h
    );
    const uploads24h = allCards.filter(
      (t) =>
        t.summary?.latestFile?.uploadedAt &&
        new Date(t.summary.latestFile.uploadedAt).getTime() >= cutoff24h
    );

    const doneLine =
      completed24h.length > 0 || uploads24h.length > 0
        ? `${completed24h.length} completed · ${uploads24h.length} deliverable uploads in the last 24h`
        : 'No completed closures or new file uploads recorded in the last 24h';

    const activeLine = `${activeCount} in progress · ${pendingReviewCount} awaiting manager review (${allCards.length} total tracked)`;

    const attentionParts = [];
    if (overdueCount > 0) attentionParts.push(`${overdueCount} overdue`);
    if (needsAttentionCount > 0) attentionParts.push(`${needsAttentionCount} blocked/revision`);
    if (escalatedRequests.length > 0) attentionParts.push(`${escalatedRequests.length} >24h requests`);
    const blockedLine =
      attentionParts.length > 0 ? attentionParts.join(' · ') : 'No blockers or >24h escalations';

    const plainText = [
      `Daily Stand-Up Brief (${isManager ? 'Team Overview' : 'My Work'}):`,
      `1. Done (24h): ${doneLine}`,
      `2. Active Today: ${activeLine}`,
      `3. Blockers & Escalations: ${blockedLine}`,
    ].join('\n');

    return { doneLine, activeLine, blockedLine, plainText, hasBlockers: attentionParts.length > 0 };
  }, [
    allCards,
    nowMs,
    activeCount,
    pendingReviewCount,
    overdueCount,
    needsAttentionCount,
    escalatedRequests.length,
    isManager,
  ]);

  const shareStandupMutation = useMutation({
    mutationFn: () =>
      messageApi.sendMessage({
        channelType: 'organization',
        body: standupSummary.plainText,
      }),
    onSuccess: async () => {
      setAssignFeedback({
        type: 'success',
        text: 'Daily Stand-Up brief posted to All Team chat.',
      });
      await queryClient.invalidateQueries({ queryKey: ['messages', orgId, 'conversations'] });
    },
    onError: (err) => setAssignFeedback({ type: 'error', text: extractApiError(err) }),
  });

  const handleCopyStandup = async () => {
    try {
      await navigator.clipboard.writeText(standupSummary.plainText);
      setCopiedStandup(true);
      setTimeout(() => setCopiedStandup(false), 2000);
    } catch {
      setAssignFeedback({ type: 'error', text: 'Clipboard copy not permitted in this browser.' });
    }
  };

  // Manager workload breakdown grouped by department
  const departmentBreakdown = useMemo(() => {
    if (!isManager) return [];
    const map = new Map();
    for (const t of allCards) {
      const dept = t.department?.name || 'General';
      if (!map.has(dept)) {
        map.set(dept, { name: dept, completed: 0, review: 0, active: 0, attention: 0, total: 0 });
      }
      const bucket = map.get(dept);
      bucket.total += 1;
      if (t.status === 'completed') bucket.completed += 1;
      else if (['submitted', 'under_review'].includes(t.status)) bucket.review += 1;
      else if (['revision_requested', 'blocked'].includes(t.status)) bucket.attention += 1;
      else bucket.active += 1;
    }
    return [...map.values()].sort((a, b) => b.total - a.total);
  }, [allCards, isManager]);

  // Recent updates snapshot derived from latest uploads, reviews, and comments
  const recentFeed = useMemo(() => {
    const items = [];
    for (const t of allCards) {
      if (t.summary?.latestFile) {
        items.push({
          id: `file-${t.id}-${t.summary.latestFile.versionId}`,
          taskId: t.id,
          taskNumber: t.taskNumber,
          taskTitle: t.title,
          actor: t.summary.latestFile.uploadedByName || t.assignee?.name || 'Assignee',
          detail: `Uploaded v${t.summary.latestFile.versionNumber} (${t.summary.latestFile.originalFilename})`,
          timestamp: t.summary.latestFile.uploadedAt,
          tone: 'file',
        });
      }
      if (t.summary?.latestComment) {
        items.push({
          id: `cmt-${t.id}-${t.summary.latestComment.id}`,
          taskId: t.id,
          taskNumber: t.taskNumber,
          taskTitle: t.title,
          actor: t.summary.latestComment.author?.name || 'Team Member',
          detail: t.summary.latestComment.body,
          timestamp: t.summary.latestComment.createdAt,
          tone: t.summary.latestComment.body?.startsWith('Revision requested:') ? 'warning' : 'comment',
        });
      }
    }
    return items
      .sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0))
      .slice(0, 6);
  }, [allCards]);

  return (
    <div className="space-y-4">
      <PageHeader
        title={isManager ? 'Manager Dashboard' : 'My Work Dashboard'}
        subtitle={
          isManager
            ? 'Assign tasks, review deliverables, and manage operational requests across departments.'
            : 'Your assigned deliverables, milestones, and data requests.'
        }
        actions={
          <>
            <Link to="/workflow/messages">
              <Button variant="secondary" size="sm">
                <MessageSquare className="h-4 w-4" />
                Messages
              </Button>
            </Link>
            {canCreateRequest && (
              <Button
                variant={isManager ? 'secondary' : 'primary'}
                size="sm"
                onClick={() => {
                  setShowAssignForm(false);
                  setShowRequestForm((v) => !v);
                }}
              >
                <GitPullRequest className="h-4 w-4" />
                Request Data
              </Button>
            )}
            {isManager && (
              <>
                <Link to="/workflow/reviews">
                  <Button variant="secondary" size="sm">
                    <ClipboardCheck className="h-4 w-4" />
                    Review Queue ({pendingReviewCount})
                  </Button>
                </Link>
                <Button
                  size="sm"
                  onClick={() => {
                    setShowRequestForm(false);
                    setShowAssignForm((v) => !v);
                  }}
                >
                  <Plus className="h-4 w-4" />
                  Assign Task
                </Button>
              </>
            )}
          </>
        }
      />

      {/* Hydro KPI Summary Bar */}
      <div
        className={`grid gap-3 sm:grid-cols-2 ${
          isManager ? 'lg:grid-cols-3 xl:grid-cols-6' : 'lg:grid-cols-5'
        }`}
      >
        {[
          ...(isManager
            ? [
                {
                  id: 'assigned_by_me',
                  title: 'Assigned by Me',
                  value: assignedByMeCount,
                  sub: 'Tasks you assigned out',
                  icon: ClipboardList,
                  tone: 'slate',
                  isActive: taskScope === 'created_by_me' && cardFilter === 'all',
                  handleClick: () => {
                    setTaskScope((prev) => (prev === 'created_by_me' ? 'involved' : 'created_by_me'));
                    setCardFilter('all');
                  },
                },
              ]
            : []),
          {
            id: 'assigned_to_me',
            title: 'Tasks to Do',
            value: assignedToMeCount,
            sub: `${assignedToMeOpenCount} open · ${assignedToMeDoneCount} done`,
            icon: ClipboardCheck,
            tone: 'blue',
            isActive: isManager ? taskScope === 'assigned_to_me' && cardFilter === 'all' : cardFilter === 'all',
            handleClick: () => {
              if (isManager) {
                setTaskScope((prev) => (prev === 'assigned_to_me' ? 'involved' : 'assigned_to_me'));
              }
              setCardFilter('all');
            },
          },
          {
            id: 'overdue',
            title: 'Overdue Tasks',
            value: overdueCount,
            sub: 'Past due & still open',
            icon: AlertTriangle,
            tone: 'rose',
          },
          {
            id: 'pending_review',
            title: isManager ? 'Pending Your Review' : 'Submitted for Review',
            value: pendingReviewCount,
            sub: isManager ? 'Awaiting manager sign-off' : 'With manager for review',
            icon: Clock,
            tone: 'blue',
          },
          {
            id: 'needs_attention',
            title: 'Revision / Blocked',
            value: needsAttentionCount,
            sub: 'Requires update or unblock',
            icon: Users,
            tone: 'amber',
          },
          {
            id: 'completed',
            title: 'Approved & Completed',
            value: completedCount,
            sub: `Out of ${allCards.length} tracked tasks`,
            icon: CheckCircle2,
            tone: 'emerald',
          },
        ].map((kpi) => (
          <KpiCard
            key={kpi.id}
            label={kpi.title}
            value={kpi.value}
            subtext={kpi.sub}
            icon={kpi.icon}
            tone={kpi.tone}
            active={kpi.isActive !== undefined ? kpi.isActive : cardFilter === kpi.id}
            onClick={
              kpi.handleClick ||
              (() => setCardFilter((prev) => (prev === kpi.id ? 'all' : kpi.id)))
            }
          />
        ))}
      </div>

      {/* >24h Escalation Alert for Stale Data/Dependency Requests */}
      {escalatedRequests.length > 0 && (
        <div className="flex flex-col justify-between gap-3 rounded-xl border border-rose-200 border-l-4 border-l-rose-600 bg-rose-50/75 px-4 py-3.5 text-sm text-rose-950 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <div>
              <p className="font-semibold text-rose-900">
                Escalation Alert: {escalatedRequests.length}{' '}
                {escalatedRequests.length === 1 ? 'request open' : 'requests open'} longer than 24
                hours
              </p>
              <p className="mt-0.5 text-xs text-rose-800">
                {escalatedRequests
                  .slice(0, 2)
                  .map((r) => `"${r.title}" (${formatRequirementAge(r.createdAt, nowMs)} old)`)
                  .join(' • ')}
                {escalatedRequests.length > 2 ? ` • +${escalatedRequests.length - 2} more` : ''}
              </p>
            </div>
          </div>
          <Link to="/workflow/requirements" className="shrink-0">
            <Button size="sm" variant="danger">
              Review Escalated
            </Button>
          </Link>
        </div>
      )}

      {/* Auto-Generated 3-Line Async Daily Stand-Up Brief */}
      <section className="rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-indigo-600" />
            <h2 className="text-sm font-semibold text-slate-900">Async Daily Stand-Up Brief</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="ghost" onClick={handleCopyStandup}>
              {copiedStandup ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy Brief
                </>
              )}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={shareStandupMutation.isPending}
              onClick={() => shareStandupMutation.mutate()}
            >
              <Send className="h-3.5 w-3.5" />
              Post to All Team
            </Button>
          </div>
        </div>

        <div className="mt-3 grid gap-2 text-xs text-slate-700 sm:grid-cols-3">
          <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2">
            <span className="font-semibold text-emerald-700">1. Done (24h): </span>
            <span>{standupSummary.doneLine}</span>
          </div>
          <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2">
            <span className="font-semibold text-slate-900">2. Active Today: </span>
            <span>{standupSummary.activeLine}</span>
          </div>
          <div
            className={`rounded-lg border px-3 py-2 ${
              standupSummary.hasBlockers
                ? 'border-rose-200 bg-rose-50/60 text-rose-900'
                : 'border-slate-100 bg-slate-50/70'
            }`}
          >
            <span className="font-semibold">3. Blockers: </span>
            <span>{standupSummary.blockedLine}</span>
          </div>
        </div>
      </section>

      {assignFeedback.text && (
        <Alert variant={assignFeedback.type === 'error' ? 'error' : 'success'}>
          {assignFeedback.text}
        </Alert>
      )}

      {/* Raise Dependency / Data Request Form */}
      {canCreateRequest && showRequestForm && (
        <Card title="Request Data or File">
          <RaiseRequirementForm
            onSuccess={async (created) => {
              setShowRequestForm(false);
              setRequestTab('raised');
              setAssignFeedback({
                type: 'success',
                text: `Request "${created.title}" sent.`,
              });
              await queryClient.invalidateQueries({ queryKey: ['requirements', orgId] });
            }}
            onCancel={() => setShowRequestForm(false)}
          />
        </Card>
      )}

      {/* Manager Task Assignment Form */}
      {isManager && showAssignForm && (
        <Card
          title="Assign Task to Employee"
          subtitle="Assign work to any active employee in your organization."
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              assignWorkMutation.mutate();
            }}
            className="grid gap-4 sm:grid-cols-2"
          >
            <FormField label="Task Title" name="dash-task-title" required>
              <input
                id="dash-task-title"
                type="text"
                required
                placeholder="e.g., Daily Revenue & Error Summary"
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </FormField>

            <FormField label="Assign To Employee" name="dash-task-assignee" required>
              <select
                id="dash-task-assignee"
                required
                value={taskAssignedTo}
                onChange={(e) => setTaskAssignedTo(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Select employee...</option>
                {assignableEmployees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.user?.name} ({emp.employeeCode})
                    {emp.department?.name ? ` • ${emp.department.name}` : ''}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label="Priority" name="dash-task-priority">
              <select
                id="dash-task-priority"
                value={taskPriority}
                onChange={(e) => setTaskPriority(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </FormField>

            <FormField label="Due Date (Optional)" name="dash-task-due">
              <input
                id="dash-task-due"
                type="date"
                value={taskDueDate}
                onChange={(e) => setTaskDueDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </FormField>

            <div className="sm:col-span-2">
              <FormField label="Work Instructions" name="dash-task-desc">
                <textarea
                  id="dash-task-desc"
                  rows={2}
                  placeholder="Describe the expected work and deliverables..."
                  value={taskDescription}
                  onChange={(e) => setTaskDescription(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </FormField>
            </div>

            <div className="sm:col-span-2">
              <FormField label="Optional Reference File" name="dash-task-ref">
                <input
                  id="dash-task-ref"
                  type="file"
                  onChange={(e) => setReferenceFile(e.target.files?.[0] || null)}
                  className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border file:border-slate-300 file:bg-slate-50 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-100"
                />
              </FormField>
            </div>

            <div className="flex gap-2 sm:col-span-2">
              <Button
                type="submit"
                loading={assignWorkMutation.isPending}
                disabled={assignableQuery.isLoading || assignableEmployees.length === 0}
              >
                Assign Task
              </Button>
              <Button variant="ghost" onClick={() => setShowAssignForm(false)}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Segmented Status & Ownership Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          value={cardFilter}
          onChange={setCardFilter}
          options={[
            { value: 'all', label: 'All', count: allCards.length },
            { value: 'overdue', label: 'Overdue', count: overdueCount },
            {
              value: 'pending_review',
              label: isManager ? 'Pending Review' : 'Submitted',
              count: pendingReviewCount,
            },
            { value: 'needs_attention', label: 'Revision / Blocked', count: needsAttentionCount },
            { value: 'active', label: 'In Progress', count: activeCount },
            { value: 'completed', label: 'Completed', count: completedCount },
          ].filter((pill) => pill.value === 'all' || pill.count > 0 || cardFilter === pill.value)}
        />

        {isManager && (
          <SegmentedTabs
            value={taskScope}
            onChange={setTaskScope}
            options={[
              { value: 'involved', label: 'To & By Me' },
              { value: 'assigned_to_me', label: 'Assigned to Me' },
              { value: 'created_by_me', label: 'Assigned by Me' },
              { value: 'all', label: 'All Team' },
            ]}
          />
        )}
      </div>

      {/* Single-Line Structured Task Rows */}
      {dashboardTasksQuery.isLoading ? (
        <LoadingSpinner label="Loading tasks..." />
      ) : dashboardTasksQuery.isError ? (
        <Alert variant="error">{extractApiError(dashboardTasksQuery.error)}</Alert>
      ) : visibleCards.length === 0 ? (
        <Card>
          <EmptyState
            icon={ClipboardCheck}
            title={isManager ? 'No assigned tasks found' : 'No tasks assigned to you'}
            description={
              isManager
                ? 'Click "Assign Task" above to assign work to any employee.'
                : 'Tasks assigned by your manager will appear here.'
            }
          />
        </Card>
      ) : (
        <TaskListTable
          tasks={visibleCards}
          isManager={isManager}
          onSelectTask={(task) => navigate(`/workflow/tasks/${task.id}`)}
        />
      )}

      {/* Manager Department Workload Chart & Recent Updates Feed */}
      {isManager && allCards.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card
            title="Department Workload & Completion"
            subtitle="Distribution of assigned tasks by team status."
          >
            {departmentBreakdown.length === 0 ? (
              <p className="text-xs text-slate-500">No department data available yet.</p>
            ) : (
              <div className="space-y-3.5">
                {departmentBreakdown.map((dept) => {
                  const pct = (count) => Math.round((count / Math.max(dept.total, 1)) * 100);
                  return (
                    <div key={dept.name} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-800">{dept.name}</span>
                        <span className="text-slate-500">
                          {dept.completed}/{dept.total} completed
                        </span>
                      </div>
                      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                        {dept.completed > 0 && (
                          <div
                            style={{ width: `${pct(dept.completed)}%` }}
                            className="bg-emerald-600/80"
                            title={`${dept.completed} Completed`}
                          />
                        )}
                        {dept.review > 0 && (
                          <div
                            style={{ width: `${pct(dept.review)}%` }}
                            className="bg-amber-500/80"
                            title={`${dept.review} Pending Review`}
                          />
                        )}
                        {dept.attention > 0 && (
                          <div
                            style={{ width: `${pct(dept.attention)}%` }}
                            className="bg-rose-500/75"
                            title={`${dept.attention} Revision / Blocked`}
                          />
                        )}
                        {dept.active > 0 && (
                          <div
                            style={{ width: `${pct(dept.active)}%` }}
                            className="bg-slate-600"
                            title={`${dept.active} Active`}
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
                <div className="flex flex-wrap gap-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-emerald-600/80" /> Completed
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-amber-500/80" /> Pending Review
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-rose-500/75" /> Revision / Blocked
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-slate-600" /> In Progress
                  </span>
                </div>
              </div>
            )}
          </Card>

          <Card
            title="Recent Submissions & Updates"
            subtitle="Click an update to open its quick task drawer."
          >
            {recentFeed.length === 0 ? (
              <p className="text-xs text-slate-500">No recent uploads or comments yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {recentFeed.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setDrawerTaskId(item.taskId)}
                    className="flex w-full items-start justify-between gap-3 py-2.5 text-left transition hover:bg-slate-50/70"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono font-semibold text-slate-600">
                          {item.taskNumber}
                        </span>
                        <span className="truncate font-semibold text-slate-900">
                          {item.actor}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-xs text-slate-600">{item.detail}</p>
                    </div>
                    <span className="shrink-0 text-[11px] text-slate-400">
                      {formatDateTime(item.timestamp)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Data & File Requests */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-slate-900">Requests &amp; Dependencies</h2>

          <div className="flex flex-wrap items-center gap-2">
            {(() => {
              const incomingList = incomingRequirementsQuery.data?.data || [];
              const openIncomingCount = incomingList.filter(
                (r) => !['fulfilled', 'rejected', 'cancelled'].includes(r.status)
              ).length;
              const raisedList = raisedRequirementsQuery.data?.data || [];
              return (
                <SegmentedTabs
                  value={requestTab}
                  onChange={setRequestTab}
                  options={[
                    { value: 'incoming', label: 'For Me', count: openIncomingCount },
                    { value: 'raised', label: 'Sent by Me', count: raisedList.length },
                  ]}
                />
              );
            })()}
            <Link to="/workflow/requirements">
              <Button size="sm" variant="secondary">
                View All
              </Button>
            </Link>
          </div>
        </div>

        {(() => {
          const activeQuery =
            requestTab === 'incoming' ? incomingRequirementsQuery : raisedRequirementsQuery;
          const items = activeQuery.data?.data || [];
          const refreshRequests = async () => {
            await queryClient.invalidateQueries({ queryKey: ['requirements', orgId] });
          };

          if (activeQuery.isLoading) {
            return <LoadingSpinner label="Loading requests..." />;
          }
          if (activeQuery.isError) {
            return <Alert variant="error">{extractApiError(activeQuery.error)}</Alert>;
          }
          if (items.length === 0) {
            return (
              <Card>
                <EmptyState
                  icon={GitPullRequest}
                  title={
                    requestTab === 'incoming'
                      ? 'No requests for you'
                      : 'No requests sent yet'
                  }
                  description={
                    requestTab === 'incoming'
                      ? 'Requests where someone tags you for files or data will appear here.'
                      : 'Click "Request Data" above to tag someone.'
                  }
                />
              </Card>
            );
          }

          return (
            <div className="space-y-3">
              {items.slice(0, 6).map((reqItem) => (
                <RequirementCard
                  key={reqItem.id}
                  reqItem={reqItem}
                  onRefresh={refreshRequests}
                />
              ))}
            </div>
          );
        })()}
      </section>

      <TaskDrawerPanel taskId={drawerTaskId} onClose={() => setDrawerTaskId(null)} />
    </div>
  );
}
