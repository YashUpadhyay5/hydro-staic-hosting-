import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  ClipboardList,
  Columns3,
  List,
  Paperclip,
  Plus,
  Search,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { TaskListTable } from './TaskListTable.jsx';
import { Alert } from '../../components/common/Alert.jsx';
import { Button } from '../../components/common/Button.jsx';
import { Card } from '../../components/common/Card.jsx';
import { EmptyState } from '../../components/common/EmptyState.jsx';
import { PageHeader, SegmentedTabs } from '../../components/common/HydroUI.jsx';
import { LoadingSpinner } from '../../components/common/LoadingSpinner.jsx';
import { FormField } from '../../components/forms/FormField.jsx';
import { TASK_PRIORITY_META } from '../../constants/tasks.js';
import { useOrganization } from '../../hooks/useOrganization.js';
import { extractApiError } from '../../services/apiClient.js';
import { employeeApi } from '../../services/employeeApi.js';
import { fileApi } from '../../services/fileApi.js';
import { taskApi } from '../../services/taskApi.js';
import { formatDueDateIso } from '../../utils/fileHelpers.js';
import { HUB_STATUS_STYLE, PRIORITY_PILL_STYLE } from '../../utils/taskHelpers.js';

const KANBAN_COLUMNS = [
  {
    id: 'todo',
    title: 'Assigned',
    statuses: ['assigned', 'accepted'],
    dotClass: 'bg-slate-500',
  },
  {
    id: 'active',
    title: 'In Progress & Revision',
    statuses: ['in_progress', 'blocked', 'revision_requested'],
    dotClass: 'bg-sky-600/80',
  },
  {
    id: 'review',
    title: 'Ready for Review',
    statuses: ['submitted', 'under_review'],
    dotClass: 'bg-amber-600/80',
  },
  {
    id: 'done',
    title: 'Approved',
    statuses: ['completed'],
    dotClass: 'bg-emerald-600/80',
  },
];

export function TasksPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { activeOrganization, hasPermission } = useOrganization();
  const orgId = activeOrganization?.organizationId;
  const isManager = hasPermission('task:create');
  const queryClient = useQueryClient();

  const [viewMode, setViewMode] = useState('list');
  const [scopeFilter, setScopeFilter] = useState('involved');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [staffFilter, setStaffFilter] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [search, setSearch] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const isCreateOpen = showCreate || searchParams.get('new') === '1';
  const closeCreatePanel = () => {
    setShowCreate(false);
    if (searchParams.get('new')) {
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
  };
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [referenceFile, setReferenceFile] = useState(null);

  const [formState, setFormState] = useState({
    title: '',
    description: '',
    assignedTo: '',
    priority: 'medium',
    dueDate: '',
  });

  const employeesQuery = useQuery({
    queryKey: ['employees', orgId, 'assignable'],
    queryFn: () => employeeApi.listAssignableEmployees(),
    enabled: Boolean(orgId && isManager),
  });

  const tasksQuery = useQuery({
    queryKey: [
      'tasks',
      orgId,
      isManager ? 'manager-hub' : 'employee-hub',
      scopeFilter,
      statusFilter,
      priorityFilter,
      staffFilter,
      departmentFilter,
      search,
    ],
    queryFn: () =>
      taskApi.listTasks({
        limit: 50,
        includeSummary: 'true',
        ...(isManager
          ? scopeFilter === 'involved'
            ? { involved: 'true' }
            : scopeFilter === 'assigned_to_me'
              ? { mine: 'true' }
              : scopeFilter === 'mine'
                ? { createdByMe: 'true' }
                : {}
          : { involved: 'true' }),
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(priorityFilter ? { priority: priorityFilter } : {}),
        ...(staffFilter ? { assignedTo: staffFilter } : {}),
        ...(departmentFilter ? { departmentId: departmentFilter } : {}),
        ...(search ? { search } : {}),
      }),
    enabled: Boolean(orgId),
  });

  const assignableEmployees = employeesQuery.data || [];

  const createMutation = useMutation({
    mutationFn: async () => {
      const selectedEmp = assignableEmployees.find((e) => e.id === formState.assignedTo);
      const created = await taskApi.createTask({
        title: formState.title.trim(),
        description: formState.description.trim() || undefined,
        assignedTo: formState.assignedTo,
        departmentId: selectedEmp?.departmentId || undefined,
        priority: formState.priority,
        visibility: 'organization',
        dueDate: formState.dueDate || undefined,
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
      setFeedback({
        type: 'success',
        text: `Assigned ${created.taskNumber} (${created.title}) to ${created.assignee?.name || 'employee'}.`,
      });
      closeCreatePanel();
      setFormState({
        title: '',
        description: '',
        assignedTo: '',
        priority: 'medium',
        dueDate: '',
      });
      setReferenceFile(null);
      await queryClient.invalidateQueries({ queryKey: ['tasks', orgId] });
    },
    onError: (err) => setFeedback({ type: 'error', text: extractApiError(err) }),
  });

  const tasks = tasksQuery.data?.data || [];

  // Derive distinct departments from assignable employees and loaded tasks without extra API calls
  const deptMap = new Map();
  for (const emp of assignableEmployees) {
    if (emp.department?.id && emp.department?.name) {
      deptMap.set(emp.department.id, emp.department.name);
    }
  }
  for (const t of tasks) {
    if (t.department?.id && t.department?.name) {
      deptMap.set(t.department.id, t.department.name);
    }
  }
  const departmentOptions = [...deptMap.entries()].map(([id, name]) => ({ id, name }));

  return (
    <div className="space-y-4">
      <PageHeader
        title="Work & Tasks Hub"
        subtitle="Manage assignments, track deliverables, and inspect task workflows across departments."
        actions={
          <>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600">
              <span className="h-2 w-2 rounded-full bg-emerald-600/80" />
              {tasks.length} {tasks.length === 1 ? 'task' : 'tasks'}
            </span>
            {isManager && (
              <Button
                size="sm"
                onClick={() => (isCreateOpen ? closeCreatePanel() : setShowCreate(true))}
              >
                <Plus className="h-4 w-4" />
                New Task
              </Button>
            )}
          </>
        }
      />

      {feedback.text && (
        <Alert variant={feedback.type === 'error' ? 'error' : 'success'}>{feedback.text}</Alert>
      )}

      {/* New Task Assignment Panel */}
      {isCreateOpen && isManager && (
        <Card
          title="Assign New Task"
          subtitle="Assign work to any active employee in your organization."
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Task Title" name="task-title" required>
                <input
                  id="task-title"
                  type="text"
                  required
                  value={formState.title}
                  onChange={(e) => setFormState((s) => ({ ...s, title: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </FormField>

              <FormField label="Assign To Employee" name="task-assignee" required>
                <select
                  id="task-assignee"
                  required
                  value={formState.assignedTo}
                  onChange={(e) => setFormState((s) => ({ ...s, assignedTo: e.target.value }))}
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

              <FormField label="Priority" name="task-priority">
                <select
                  id="task-priority"
                  value={formState.priority}
                  onChange={(e) => setFormState((s) => ({ ...s, priority: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </FormField>

              <FormField label="Due Date (Optional)" name="task-due">
                <input
                  id="task-due"
                  type="date"
                  value={formState.dueDate}
                  onChange={(e) => setFormState((s) => ({ ...s, dueDate: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </FormField>
            </div>

            <FormField label="Work Instructions" name="task-desc">
              <textarea
                id="task-desc"
                rows={2}
                value={formState.description}
                onChange={(e) => setFormState((s) => ({ ...s, description: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </FormField>

            <FormField label="Optional Reference File" name="task-ref-file">
              <input
                id="task-ref-file"
                type="file"
                onChange={(e) => setReferenceFile(e.target.files?.[0] || null)}
                className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border file:border-slate-300 file:bg-slate-50 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-100"
              />
            </FormField>

            <div className="flex gap-2">
              <Button type="submit" loading={createMutation.isPending}>
                Assign Task
              </Button>
              <Button variant="ghost" onClick={closeCreatePanel}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Filter & View Switch Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative min-w-[190px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <input
              type="search"
              placeholder="Search tasks..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50/70 py-1.5 pr-3 pl-9 text-sm text-slate-800 placeholder:text-slate-400 focus:border-slate-400 focus:bg-white focus:outline-none"
            />
          </div>

          {departmentOptions.length > 0 && (
            <select
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 focus:border-slate-400 focus:outline-none"
            >
              <option value="">All Depts</option>
              {departmentOptions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          )}

          {isManager && (
            <>
              <select
                value={scopeFilter}
                onChange={(e) => setScopeFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 focus:border-slate-400 focus:outline-none"
              >
                <option value="involved">My Work (To &amp; By Me)</option>
                <option value="assigned_to_me">Assigned to Me</option>
                <option value="mine">Assigned by Me</option>
                <option value="all">All Team Tasks</option>
              </select>
              <select
                value={staffFilter}
                onChange={(e) => setStaffFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 focus:border-slate-400 focus:outline-none"
              >
                <option value="">All Staff</option>
                {assignableEmployees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.user?.name}
                  </option>
                ))}
              </select>
            </>
          )}

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 focus:border-slate-400 focus:outline-none"
          >
            <option value="">All Statuses</option>
            {Object.entries(HUB_STATUS_STYLE).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>

          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 focus:border-slate-400 focus:outline-none"
          >
            <option value="">All Priorities</option>
            {Object.entries(TASK_PRIORITY_META).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
        </div>

        {/* List / Kanban Switcher */}
        <SegmentedTabs
          value={viewMode}
          onChange={setViewMode}
          className="self-start lg:self-auto"
          options={[
            { value: 'list', label: 'List', icon: <List className="h-3.5 w-3.5" /> },
            { value: 'kanban', label: 'Kanban', icon: <Columns3 className="h-3.5 w-3.5" /> },
          ]}
        />
      </div>

      {/* Main Content Area */}
      {tasksQuery.isLoading ? (
        <Card>
          <LoadingSpinner label="Loading tasks..." />
        </Card>
      ) : tasksQuery.isError ? (
        <Alert variant="error">{extractApiError(tasksQuery.error)}</Alert>
      ) : tasks.length === 0 ? (
        <Card>
          <EmptyState
            icon={ClipboardList}
            title="No tasks found"
            description={
              isManager
                ? 'Click "+ New Task" above to assign work to any employee.'
                : 'No tasks assigned to you match the current filters.'
            }
          />
        </Card>
      ) : viewMode === 'list' ? (
        /* Structured Single-Line Task Table */
        <TaskListTable
          tasks={tasks}
          isManager={isManager}
          onSelectTask={(task) => navigate(`/workflow/tasks/${task.id}`)}
        />
      ) : (
        /* Clean Kanban Board View */
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {KANBAN_COLUMNS.map((col) => {
            const colTasks = tasks.filter((t) => col.statuses.includes(t.status));
            return (
              <div
                key={col.id}
                className="flex flex-col rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
              >
                <div className="mb-3 flex items-center justify-between px-1">
                  <div className="flex items-center gap-2">
                    <span className={`h-2 w-2 rounded-full ${col.dotClass}`} />
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                      {col.title}
                    </h3>
                  </div>
                  <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 ring-1 ring-slate-200">
                    {colTasks.length}
                  </span>
                </div>

                <div className="space-y-3">
                  {colTasks.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-200 bg-white/60 p-4 text-center text-xs text-slate-400">
                      No tasks
                    </div>
                  ) : (
                    colTasks.map((task) => {
                      const statusInfo = HUB_STATUS_STYLE[task.status] || HUB_STATUS_STYLE.assigned;
                      const prioLabel = TASK_PRIORITY_META[task.priority]?.label || task.priority;
                      const prioClass = PRIORITY_PILL_STYLE[task.priority] || PRIORITY_PILL_STYLE.medium;
                      const fileCount = task.summary?.fileCount ?? 0;
                      const versionCount = task.summary?.versionCount ?? 0;
                      const cmp = isManager ? task.summary?.latestComparison : null;

                      return (
                        <div
                          key={task.id}
                          onClick={() => navigate(`/workflow/tasks/${task.id}`)}
                          className="cursor-pointer rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs transition hover:border-slate-300"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                            <div className="flex items-center gap-1.5">
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-semibold text-slate-700">
                                {task.taskNumber}
                              </span>
                              <span className={`rounded px-1.5 py-0.5 font-semibold ${prioClass}`}>
                                {prioLabel}
                              </span>
                            </div>
                            <span className="inline-flex items-center gap-1 text-slate-500">
                              <Paperclip className="h-3 w-3" />
                              {fileCount}
                              {versionCount > 0 ? ` (v${versionCount})` : ''}
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              navigate(`/workflow/tasks/${task.id}`);
                            }}
                            className="mt-2 block text-left text-sm font-semibold text-slate-900 hover:underline"
                          >
                            {task.title}
                          </button>

                          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                            <span className="font-medium">
                              {isManager ? task.assignee?.name || 'Unassigned' : task.creator?.name}
                            </span>
                            <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${statusInfo.pillClass}`}>
                              {statusInfo.label}
                            </span>
                          </div>

                          <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                            <span>Due {formatDueDateIso(task.dueDate)}</span>
                            {isManager && cmp?.status === 'completed' && (
                              <Link
                                to={`/workflow/tasks/${task.id}/analysis/${cmp.id}`}
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-slate-900"
                              >
                                <BarChart3 className="h-3 w-3" />
                                Analyze
                              </Link>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
