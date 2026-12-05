import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  GitCompareArrows,
  Layers,
  ListChecks,
  MinusCircle,
  PencilLine,
  PlusCircle,
  RefreshCw,
  Search,
  Sparkles,
  TableProperties,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Alert } from '../../components/common/Alert.jsx';
import { Button } from '../../components/common/Button.jsx';
import { Card } from '../../components/common/Card.jsx';
import { KpiCard } from '../../components/common/HydroUI.jsx';
import { LoadingSpinner } from '../../components/common/LoadingSpinner.jsx';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { COMPARISON_STATUS_BADGES, TASK_STATUS_META } from '../../constants/tasks.js';
import { useOrganization } from '../../hooks/useOrganization.js';
import { extractApiError } from '../../services/apiClient.js';
import { comparisonApi } from '../../services/comparisonApi.js';
import { fileApi } from '../../services/fileApi.js';
import { taskApi } from '../../services/taskApi.js';
import { ComparisonDetailPanel } from './TaskComparisonTab.jsx';
import { VersionAnalysisVisuals } from './VersionAnalysisVisuals.jsx';

const CHANGE_KIND_META = {
  added: { label: 'Added', badgeClass: 'bg-emerald-50/70 text-emerald-800 ring-emerald-200' },
  removed: { label: 'Removed', badgeClass: 'bg-rose-50/70 text-rose-800 ring-rose-200' },
  value_change: { label: 'Value Modified', badgeClass: 'bg-amber-50/70 text-amber-800 ring-amber-200' },
  formula_change: { label: 'Formula Modified', badgeClass: 'bg-slate-100 text-slate-800 ring-slate-300' },
  format_change: { label: 'Style Changed', badgeClass: 'bg-slate-100/80 text-slate-600 ring-slate-200' },
};

const ROW_STATUS_META = {
  added: { label: 'Added Row', badgeClass: 'bg-emerald-50/80 text-emerald-800 ring-emerald-200' },
  modified: { label: 'Updated Row', badgeClass: 'bg-amber-50/80 text-amber-800 ring-amber-200' },
  removed: { label: 'Removed Row', badgeClass: 'bg-rose-50/80 text-rose-800 ring-rose-200' },
};

const DEFAULT_REVISION_PRESETS = [
  'Please verify the updated totals and formula ranges.',
  'Please clarify why previous rows or notes were removed.',
  'Data looks incomplete — please update and resubmit.',
];

function matchesKindGroup(kind, group) {
  if (group === 'all') return true;
  if (group === 'added') return kind === 'added';
  if (group === 'removed') return kind === 'removed';
  if (group === 'modified') return kind !== 'added' && kind !== 'removed';
  return true;
}

function downloadExcelChangesCsv(comp) {
  const changes = comp?.resultJson?.changes || [];
  if (changes.length === 0) return;

  const escapeCsv = (val) => {
    const str = val === null || val === undefined ? '' : String(val);
    return `"${str.replaceAll('"', '""')}"`;
  };

  const rows = [
    ['Sheet', 'Item', 'Cell', 'Change Type', 'Previous Value', 'Updated Value'].join(','),
    ...changes.map((c) =>
      [
        escapeCsv(c.sheet),
        escapeCsv(c.displayLabel || c.rowLabel || c.cell),
        escapeCsv(c.cell),
        escapeCsv(CHANGE_KIND_META[c.kind]?.label || c.kind),
        escapeCsv(c.evaluatedOldValue ?? c.oldValue ?? ''),
        escapeCsv(c.evaluatedNewValue ?? c.newValue ?? ''),
      ].join(',')
    ),
  ];

  const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `version_analysis_v${comp.sourceVersion?.versionNumber || '1'}_to_v${comp.targetVersion?.versionNumber || '2'}.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
}

function formatFieldDisplay(rawVal, evalVal) {
  if (rawVal === null || rawVal === undefined) return 'Empty';
  const str = String(rawVal);
  if (
    str.startsWith('=') &&
    evalVal !== null &&
    evalVal !== undefined &&
    String(evalVal) !== str
  ) {
    return `${String(evalVal)} (${str})`;
  }
  return str;
}

export function VersionAnalysisPage() {
  const { taskId, comparisonId } = useParams();
  const navigate = useNavigate();
  const { activeOrganization, currentEmployeeId, hasPermission } = useOrganization();
  const orgId = activeOrganization?.organizationId;
  const queryClient = useQueryClient();

  const [selectedSheet, setSelectedSheet] = useState('');
  const [kindGroup, setKindGroup] = useState('all');
  const [searchText, setSearchText] = useState('');
  const [viewMode, setViewMode] = useState('rows');
  const [reviewComments, setReviewComments] = useState('');
  const [showRevisionPrompt, setShowRevisionPrompt] = useState(false);
  const [actionFeedback, setActionFeedback] = useState({ type: '', text: '' });

  const canApprove = hasPermission('task:approve');

  const taskQuery = useQuery({
    queryKey: ['tasks', orgId, taskId],
    queryFn: () => taskApi.getTask(taskId),
    enabled: Boolean(orgId && taskId),
  });

  const allComparisonsQuery = useQuery({
    queryKey: ['task-comparisons', orgId, taskId, 'analysis-page-list'],
    queryFn: () => comparisonApi.listTaskComparisons(taskId, { limit: 50 }),
    enabled: Boolean(orgId && taskId),
  });

  const detailQuery = useQuery({
    queryKey: ['task-comparison-detail', orgId, taskId, comparisonId],
    queryFn: () => comparisonApi.getComparison(taskId, comparisonId),
    enabled: Boolean(orgId && taskId && comparisonId),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status === 'queued' || status === 'processing' ? 3000 : false;
    },
  });

  const rerunMutation = useMutation({
    mutationFn: () => {
      const current = detailQuery.data;
      return comparisonApi.triggerComparison(taskId, {
        taskFileId: current.taskFileId,
        sourceVersionId: current.sourceVersion?.id,
        targetVersionId: current.targetVersion?.id,
        comparisonType: 'custom',
      });
    },
    onSuccess: async (created) => {
      setActionFeedback({
        type: 'success',
        text: 'Queued fresh semantic analysis using updated comparison engine.',
      });
      await queryClient.invalidateQueries({ queryKey: ['task-comparisons', orgId, taskId] });
      navigate(`/workflow/tasks/${taskId}/analysis/${created.id}`);
    },
    onError: (err) => setActionFeedback({ type: 'error', text: extractApiError(err) }),
  });

  const lifecycleMutation = useMutation({
    mutationFn: async ({ action, payload }) => {
      const currentStatus = taskQuery.data?.status;
      if (action === 'approve' && currentStatus === 'submitted') {
        await taskApi.runLifecycleAction(taskId, 'review');
        return taskApi.runLifecycleAction(taskId, 'approve', payload);
      }
      if (action === 'reject' && currentStatus === 'submitted') {
        await taskApi.runLifecycleAction(taskId, 'review');
        return taskApi.runLifecycleAction(taskId, 'reject', payload);
      }
      return taskApi.runLifecycleAction(taskId, action, payload);
    },
    onSuccess: async () => {
      setActionFeedback({ type: 'success', text: 'Task review status updated.' });
      setShowRevisionPrompt(false);
      setReviewComments('');
      await queryClient.invalidateQueries({ queryKey: ['tasks', orgId] });
      await queryClient.invalidateQueries({ queryKey: ['tasks', orgId, taskId] });
      await queryClient.invalidateQueries({ queryKey: ['task-comments', orgId, taskId] });
    },
    onError: (err) => setActionFeedback({ type: 'error', text: extractApiError(err) }),
  });

  const handleDownloadVersion = async (taskFileId, versionId) => {
    try {
      const data = await fileApi.getVersionDownloadUrl(taskId, taskFileId, versionId);
      if (data?.downloadUrl) {
        window.open(data.downloadUrl, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      setActionFeedback({ type: 'error', text: extractApiError(err) });
    }
  };

  if (detailQuery.isLoading || taskQuery.isLoading) {
    return <LoadingSpinner label="Preparing visual version analysis..." />;
  }

  if (detailQuery.isError || taskQuery.isError) {
    return (
      <div className="space-y-4">
        <Link
          to={`/workflow/tasks/${taskId}`}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700 hover:underline"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Task
        </Link>
        <Alert variant="error">
          {extractApiError(detailQuery.error || taskQuery.error)}
        </Alert>
      </div>
    );
  }

  const task = taskQuery.data;
  const comp = detailQuery.data;
  const allComparisons = allComparisonsQuery.data?.data || [];
  const rj = comp?.resultJson || {};
  const insights = rj.insights || null;
  const rowChanges = rj.rowChanges || [];
  const hasRowSummary = comp.engineUsed === 'excel' && rowChanges.length > 0;
  const activeExplorerMode = hasRowSummary ? viewMode : 'cells';

  const added = comp?.addedCount ?? 0;
  const modified = comp?.modifiedCount ?? 0;
  const removed = comp?.removedCount ?? 0;
  const totalChanges = added + modified + removed;

  const addPct = totalChanges > 0 ? Math.round((added / totalChanges) * 100) : 0;
  const modPct = totalChanges > 0 ? Math.round((modified / totalChanges) * 100) : 0;
  const remPct = totalChanges > 0 ? Math.round((removed / totalChanges) * 100) : 0;

  const taskStatusMeta = TASK_STATUS_META[task.status] || {
    label: task.status,
    variant: 'neutral',
  };
  const compStatusMeta = COMPARISON_STATUS_BADGES[comp.status] || {
    label: comp.status,
    variant: 'neutral',
  };

  const excelChanges = comp.engineUsed === 'excel' ? rj.changes || [] : [];
  const q = searchText.trim().toLowerCase();

  const filteredRowChanges = rowChanges.filter((rc) => {
    if (selectedSheet && rc.sheet !== selectedSheet) return false;
    if (kindGroup !== 'all' && rc.status !== kindGroup) return false;
    if (q) {
      const hay = `${rc.sheet} ${rc.rowKey} ${JSON.stringify(rc.changedFields)}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const filteredExcelChanges = excelChanges.filter((c) => {
    if (selectedSheet && c.sheet !== selectedSheet) return false;
    if (!matchesKindGroup(c.kind, kindGroup)) return false;
    if (q) {
      const hay = `${c.sheet} ${c.cell} ${c.displayLabel || ''} ${c.oldValue ?? ''} ${c.newValue ?? ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const revisionPresets = [
    ...(insights?.suggestedReviewComments || []),
    ...DEFAULT_REVISION_PRESETS,
  ].slice(0, 3);

  return (
    <div className="space-y-4">
      {/* Calm Matte Analytics Header Card */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-200/80 bg-slate-50/80 px-6 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                to={`/workflow/tasks/${task.id}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to {task.taskNumber}
              </Link>
              <Link
                to="/workflow/dashboard"
                className="inline-flex items-center rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-200/60 hover:text-slate-900"
              >
                Dashboard
              </Link>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {allComparisons.length > 1 && (
                <select
                  value={comp.id}
                  onChange={(e) => navigate(`/workflow/tasks/${task.id}/analysis/${e.target.value}`)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:outline-none"
                >
                  {allComparisons.map((item) => (
                    <option key={item.id} value={item.id}>
                      v{item.sourceVersion?.versionNumber} → v{item.targetVersion?.versionNumber} (
                      {item.comparisonType.replaceAll('_', ' ')})
                    </option>
                  ))}
                </select>
              )}
              {comp.sourceVersion?.id && comp.targetVersion?.id && (
                <button
                  type="button"
                  disabled={rerunMutation.isPending}
                  onClick={() => rerunMutation.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${rerunMutation.isPending ? 'animate-spin' : ''}`} />
                  Re-analyze
                </button>
              )}
              {comp.engineUsed === 'excel' && excelChanges.length > 0 && (
                <button
                  type="button"
                  onClick={() => downloadExcelChangesCsv(comp)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export CSV
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="p-6">
          <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-start">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-700">
                  <BarChart3 className="h-3 w-3 text-slate-600" />
                  {comp.engineUsed ? `${comp.engineUsed.toUpperCase()} Version Analysis` : 'File Analysis'}
                </span>
                <StatusBadge label={compStatusMeta.label} variant={compStatusMeta.variant} />
                <StatusBadge label={`Task: ${taskStatusMeta.label}`} variant={taskStatusMeta.variant} />
              </div>

              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                {task.title}
              </h1>
              <p className="text-sm text-slate-600">
                Assigned to{' '}
                <span className="font-semibold text-slate-800">
                  {task.assignee?.name || 'Employee'}
                </span>{' '}
                • {comp.summary || 'Automated version-to-version inspection'}
              </p>
            </div>

            {canApprove &&
              currentEmployeeId &&
              task.createdById === currentEmployeeId &&
              (task.status === 'submitted' || task.status === 'under_review') && (
              <div className="flex shrink-0 flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setShowRevisionPrompt((v) => !v)}
                >
                  Request Revision
                </Button>
                <Button
                  size="sm"
                  loading={lifecycleMutation.isPending}
                  onClick={() =>
                    lifecycleMutation.mutate({
                      action: 'approve',
                      payload: { comments: 'Approved after reviewing version analysis' },
                    })
                  }
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Approve Work
                </Button>
              </div>
            )}
          </div>

          {/* Balanced Version Transition Flow Strip */}
          <div className="mt-6 grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 md:grid-cols-[1fr_auto_1fr] md:items-center">
            <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Previous Baseline
                </p>
                <p className="mt-0.5 text-sm font-semibold text-slate-900">
                  v{comp.sourceVersion?.versionNumber || '?'} — {comp.sourceVersion?.originalFilename}
                </p>
                {comp.sourceVersion?.uploadedAt && (
                  <p className="text-[11px] text-slate-500">
                    {new Date(comp.sourceVersion.uploadedAt).toLocaleString()}
                  </p>
                )}
              </div>
              {comp.sourceVersion?.id && (
                <button
                  type="button"
                  onClick={() => handleDownloadVersion(comp.taskFileId, comp.sourceVersion.id)}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
                  title="Download previous version"
                >
                  <Download className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="hidden justify-center md:flex">
              <div className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500">
                <ArrowRight className="h-4 w-4" />
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-300 bg-white px-4 py-3">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-600">
                  Updated Version
                </p>
                <p className="mt-0.5 text-sm font-semibold text-slate-900">
                  v{comp.targetVersion?.versionNumber || '?'} — {comp.targetVersion?.originalFilename}
                </p>
                {comp.targetVersion?.uploadedAt && (
                  <p className="text-[11px] text-slate-500">
                    {new Date(comp.targetVersion.uploadedAt).toLocaleString()}
                  </p>
                )}
              </div>
              {comp.targetVersion?.id && (
                <button
                  type="button"
                  onClick={() => handleDownloadVersion(comp.taskFileId, comp.targetVersion.id)}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
                  title="Download updated version"
                >
                  <Download className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {actionFeedback.text && (
        <Alert variant={actionFeedback.type === 'error' ? 'error' : 'success'}>
          {actionFeedback.text}
        </Alert>
      )}

      {task.status === 'revision_requested' && task.approvals?.[0]?.comments && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-sm text-amber-900">
          <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">
            Revision Requested by {task.approvals[0].reviewer?.name || 'Manager'}
          </p>
          <p className="mt-1 whitespace-pre-wrap">{task.approvals[0].comments}</p>
        </div>
      )}

      {showRevisionPrompt &&
        canApprove &&
        currentEmployeeId &&
        task.createdById === currentEmployeeId && (
        <Card title="Request Revision" subtitle="Pick a quick suggestion or type your own feedback.">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              lifecycleMutation.mutate({
                action: 'reject',
                payload: { comments: reviewComments },
              });
            }}
            className="space-y-3"
          >
            <div className="flex flex-wrap gap-1.5">
              {revisionPresets.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setReviewComments(preset)}
                  className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs text-slate-700 hover:bg-slate-100"
                >
                  + {preset}
                </button>
              ))}
            </div>
            <textarea
              required
              minLength={3}
              rows={3}
              placeholder="Explain what needs to be updated..."
              value={reviewComments}
              onChange={(e) => setReviewComments(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="flex gap-2">
              <Button type="submit" variant="danger" size="sm" loading={lifecycleMutation.isPending}>
                Send Revision Request
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setShowRevisionPrompt(false)}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Balanced Hydro KPI Stat Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Total Changes"
          value={totalChanges}
          subtext={
            comp.engineUsed === 'excel'
              ? `Across ${(rj.sheetsSummary || []).length} worksheets`
              : 'Detected differences'
          }
          icon={Layers}
          tone="blue"
        />
        <KpiCard
          label="Additions"
          value={`+${added}`}
          subtext={`${addPct}% of changes`}
          icon={PlusCircle}
          tone="emerald"
        />
        <KpiCard
          label="Modifications"
          value={`~${modified}`}
          subtext={`${modPct}% of changes`}
          icon={PencilLine}
          tone="amber"
        />
        <KpiCard
          label="Removals"
          value={`-${removed}`}
          subtext={`${remPct}% of changes`}
          icon={MinusCircle}
          tone="rose"
        />
      </div>

      {/* Status Notice if still running / failed */}
      {(comp.status === 'queued' || comp.status === 'processing') && (
        <Alert variant="info">
          Analysis job is currently <strong>{comp.status}</strong> in the comparison engine. Charts and diffs will refresh automatically once ready.
        </Alert>
      )}
      {comp.status === 'failed' && (
        <Alert variant="error">{comp.errorMessage || comp.summary || 'Analysis failed'}</Alert>
      )}

      {/* Smart Executive Insights + Charts + Explorer */}
      {comp.status === 'completed' && (
        <>
          {insights && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  <Sparkles className="h-4 w-4 text-slate-600" />
                  Executive Change Summary
                </span>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                  {insights.model ? `${insights.source}: ${insights.model}` : 'Semantic Engine'}
                </span>
              </div>
              <p className="mt-2 text-sm font-medium text-slate-900">{insights.headline}</p>
              {(insights.highlights || []).length > 0 && (
                <ul className="mt-3 grid gap-2 text-xs text-slate-700 sm:grid-cols-2">
                  {insights.highlights.map((h, i) => (
                    <li
                      key={i}
                      className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2"
                    >
                      • {h}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <VersionAnalysisVisuals
            comp={comp}
            resultJson={rj}
            selectedSheet={selectedSheet}
            onSelectSheet={setSelectedSheet}
          />

          {comp.engineUsed === 'excel' ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                    <FileSpreadsheet className="h-4 w-4 text-slate-600" />
                    Detailed Change Explorer
                  </h2>
                  <p className="text-xs text-slate-500">
                    {activeExplorerMode === 'rows'
                      ? 'Aligned row-by-row business view with column context.'
                      : 'Raw cell-by-cell spreadsheet differences.'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {hasRowSummary && (
                    <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                      <button
                        type="button"
                        onClick={() => setViewMode('rows')}
                        className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition ${
                          activeExplorerMode === 'rows'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <ListChecks className="h-3.5 w-3.5" />
                        Row Summary
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('cells')}
                        className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition ${
                          activeExplorerMode === 'cells'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <TableProperties className="h-3.5 w-3.5" />
                        Raw Cells
                      </button>
                    </div>
                  )}

                  <div className="relative w-full sm:w-56">
                    <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                    <input
                      type="search"
                      placeholder="Filter changes..."
                      value={searchText}
                      onChange={(e) => setSearchText(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 py-1.5 pr-3 pl-9 text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* Filter Chips */}
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { id: 'all', label: 'All Changes' },
                    { id: 'added', label: `Added (+${added})` },
                    { id: 'modified', label: `Modified (~${modified})` },
                    { id: 'removed', label: `Removed (-${removed})` },
                  ].map((pill) => (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setKindGroup(pill.id)}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                        kindGroup === pill.id
                          ? 'bg-slate-800 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {pill.label}
                    </button>
                  ))}
                  {selectedSheet && (
                    <button
                      type="button"
                      onClick={() => setSelectedSheet('')}
                      className="rounded-full bg-slate-200 px-3 py-1 text-xs font-medium text-slate-800 hover:bg-slate-300"
                    >
                      Sheet: {selectedSheet} ×
                    </button>
                  )}
                </div>
                <span className="text-xs text-slate-500">
                  {activeExplorerMode === 'rows'
                    ? `${filteredRowChanges.length} matching rows`
                    : `Showing ${Math.min(filteredExcelChanges.length, 250)} of ${filteredExcelChanges.length} cells`}
                </span>
              </div>

              {activeExplorerMode === 'rows' ? (
                filteredRowChanges.length === 0 ? (
                  <p className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                    No matching row changes found for the selected filters.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {filteredRowChanges.map((rc, idx) => {
                      const statusInfo = ROW_STATUS_META[rc.status] || {
                        label: rc.status,
                        badgeClass: 'bg-slate-100 text-slate-700 ring-slate-200',
                      };
                      return (
                        <div
                          key={`${rc.sheet}-${rc.rowKey}-${idx}`}
                          className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="rounded bg-slate-200/80 px-2 py-0.5 font-medium text-slate-700">
                                {rc.sheet}
                              </span>
                              <span className="text-sm font-semibold text-slate-900">
                                {rc.rowKey}
                              </span>
                            </div>
                            <span
                              className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium ring-1 ring-inset ${statusInfo.badgeClass}`}
                            >
                              {statusInfo.label}
                            </span>
                          </div>

                          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                            {(rc.changedFields || []).map((f, fIdx) => (
                              <div
                                key={`${f.cell}-${fIdx}`}
                                className="rounded-lg border border-slate-200 bg-white px-3 py-2"
                              >
                                <p className="font-semibold text-slate-700">
                                  {f.column}{' '}
                                  <span className="font-mono text-[10px] text-slate-400">
                                    ({f.cell})
                                  </span>
                                </p>
                                <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                                  {f.oldValue !== null && f.oldValue !== undefined && (
                                    <span className="rounded bg-rose-50/70 px-1.5 py-0.5 text-rose-800">
                                      {formatFieldDisplay(f.oldValue, f.evaluatedOldValue)}
                                    </span>
                                  )}
                                  {f.oldValue !== null &&
                                    f.oldValue !== undefined &&
                                    f.newValue !== null &&
                                    f.newValue !== undefined && (
                                      <span className="text-slate-400">→</span>
                                    )}
                                  {f.newValue !== null && f.newValue !== undefined && (
                                    <span className="rounded bg-emerald-50/70 px-1.5 py-0.5 text-emerald-800">
                                      {formatFieldDisplay(f.newValue, f.evaluatedNewValue)}
                                    </span>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )
              ) : filteredExcelChanges.length === 0 ? (
                <p className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                  No matching changes found for the selected filters.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="min-w-full divide-y divide-slate-200 text-xs">
                    <thead className="bg-slate-50 text-left text-slate-600">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Sheet &amp; Context</th>
                        <th className="px-4 py-3 font-semibold">Cell</th>
                        <th className="px-4 py-3 font-semibold">Change Type</th>
                        <th className="px-4 py-3 font-semibold">Previous Value (v{comp.sourceVersion?.versionNumber})</th>
                        <th className="px-4 py-3 font-semibold">Updated Value (v{comp.targetVersion?.versionNumber})</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 bg-white">
                      {filteredExcelChanges.slice(0, 250).map((c, idx) => {
                        const meta = CHANGE_KIND_META[c.kind] || {
                          label: c.kind,
                          badgeClass: 'bg-slate-100 text-slate-700 ring-slate-200',
                        };
                        return (
                          <tr key={`${c.sheet}-${c.cell}-${idx}`} className="hover:bg-slate-50/70">
                            <td className="px-4 py-2.5">
                              <div className="font-medium text-slate-800">{c.sheet}</div>
                              {c.displayLabel && (
                                <div className="text-[11px] text-slate-500">{c.displayLabel}</div>
                              )}
                            </td>
                            <td className="px-4 py-2.5">
                              <span className="rounded bg-slate-100 px-2 py-0.5 font-mono font-semibold text-slate-700">
                                {c.cell}
                              </span>
                            </td>
                            <td className="px-4 py-2.5">
                              <span
                                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium ring-1 ring-inset ${meta.badgeClass}`}
                              >
                                {meta.label}
                              </span>
                            </td>
                            <td className="px-4 py-2.5">
                              {c.oldValue !== null && c.oldValue !== undefined ? (
                                <span className="inline-block rounded bg-rose-50/70 px-2 py-0.5 font-mono text-rose-800">
                                  {formatFieldDisplay(c.oldValue, c.evaluatedOldValue)}
                                </span>
                              ) : (
                                <span className="italic text-slate-400">Empty</span>
                              )}
                            </td>
                            <td className="px-4 py-2.5">
                              {c.newValue !== null && c.newValue !== undefined ? (
                                <span className="inline-block rounded bg-emerald-50/70 px-2 py-0.5 font-mono text-emerald-800">
                                  {formatFieldDisplay(c.newValue, c.evaluatedNewValue)}
                                </span>
                              ) : (
                                <span className="italic text-slate-400">Empty</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : (
            <Card title="Document & Visual Differences">
              <div className="mb-3 flex items-center gap-2 text-xs text-slate-500">
                <GitCompareArrows className="h-4 w-4 text-slate-600" />
                Detailed comparison output
              </div>
              <ComparisonDetailPanel orgId={orgId} taskId={task.id} comparisonId={comp.id} />
            </Card>
          )}
        </>
      )}
    </div>
  );
}
