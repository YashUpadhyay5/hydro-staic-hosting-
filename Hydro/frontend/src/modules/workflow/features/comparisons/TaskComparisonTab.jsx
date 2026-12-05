import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  FileCode2,
  FileSpreadsheet,
  FileText,
  GitCompareArrows,
  Image as ImageIcon,
  Play,
  RefreshCw,
} from 'lucide-react';
import { useState } from 'react';
import { Alert } from '../../components/common/Alert.jsx';
import { Button } from '../../components/common/Button.jsx';
import { Card } from '../../components/common/Card.jsx';
import { EmptyState } from '../../components/common/EmptyState.jsx';
import { LoadingSpinner } from '../../components/common/LoadingSpinner.jsx';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { FormField } from '../../components/forms/FormField.jsx';
import {
  COMPARISON_STATUS_BADGES,
  COMPARISON_TYPE_META,
} from '../../constants/tasks.js';
import { useOrganization } from '../../hooks/useOrganization.js';
import { extractApiError } from '../../services/apiClient.js';
import { comparisonApi } from '../../services/comparisonApi.js';
import { fileApi } from '../../services/fileApi.js';
import { VersionAnalysisVisuals } from './VersionAnalysisVisuals.jsx';

function ArtifactPreviewImage({ orgId, taskId, comparisonId, artifact }) {
  const urlQuery = useQuery({
    queryKey: ['comparison-artifact', orgId, taskId, comparisonId, artifact.id],
    queryFn: () => comparisonApi.getArtifactDownloadUrl(taskId, comparisonId, artifact.id),
    enabled: Boolean(orgId && taskId && comparisonId && artifact.id),
    staleTime: 60000,
  });

  if (urlQuery.isLoading) {
    return <LoadingSpinner label="Loading visual diff artifact..." />;
  }
  if (urlQuery.isError) {
    return <Alert variant="error">{extractApiError(urlQuery.error)}</Alert>;
  }

  const downloadUrl = urlQuery.data?.downloadUrl;
  return (
    <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <span className="font-medium text-slate-800">
          {artifact.artifactType === 'page_diff_image'
            ? `Page ${artifact.metadata?.page || ''} Visual Diff`
            : 'Side-by-Side Visual Diff'}
          {artifact.metadata?.changedPercent != null
            ? ` (${artifact.metadata.changedPercent}% changed)`
            : ''}
        </span>
        {downloadUrl && (
          <a
            href={downloadUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-indigo-600 hover:underline"
          >
            Open Full Image
          </a>
        )}
      </div>
      {downloadUrl && (
        <img
          src={downloadUrl}
          alt={artifact.artifactType}
          className="max-h-96 w-full rounded border border-slate-200 bg-white object-contain"
        />
      )}
    </div>
  );
}

function UnifiedDiffViewer({ unifiedDiff }) {
  if (!unifiedDiff) {
    return <p className="text-xs text-slate-500">No textual line differences reported.</p>;
  }

  return (
    <pre className="max-h-96 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-3 font-mono text-xs leading-relaxed text-slate-100">
      {unifiedDiff.split('\n').map((line, idx) => {
        let lineClass = 'text-slate-200';
        if (line.startsWith('+') && !line.startsWith('+++')) {
          lineClass = 'bg-emerald-950/60 text-emerald-300';
        } else if (line.startsWith('-') && !line.startsWith('---')) {
          lineClass = 'bg-rose-950/60 text-rose-300';
        } else if (line.startsWith('@@')) {
          lineClass = 'text-sky-300';
        }
        return (
          <div key={idx} className={`whitespace-pre-wrap px-1 ${lineClass}`}>
            {line}
          </div>
        );
      })}
    </pre>
  );
}

const CHANGE_KIND_META = {
  added: { label: 'Added', badgeClass: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20' },
  removed: { label: 'Removed', badgeClass: 'bg-rose-50 text-rose-700 ring-rose-600/20' },
  value_change: { label: 'Value Modified', badgeClass: 'bg-amber-50 text-amber-800 ring-amber-600/20' },
  formula_change: { label: 'Formula Modified', badgeClass: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20' },
  format_change: { label: 'Formatting Changed', badgeClass: 'bg-slate-100 text-slate-700 ring-slate-500/20' },
};

function matchesKindGroup(kind, group) {
  if (group === 'all') return true;
  if (group === 'added') return kind === 'added';
  if (group === 'removed') return kind === 'removed';
  if (group === 'modified') {
    return kind !== 'added' && kind !== 'removed';
  }
  return true;
}

function formatCellValue(rawVal, evalVal) {
  if (rawVal === null || rawVal === undefined) {
    return <span className="italic text-slate-400">Empty</span>;
  }
  const str = String(rawVal);
  const showEval =
    str.startsWith('=') && evalVal !== null && evalVal !== undefined && String(evalVal) !== str;
  return (
    <div>
      <span className="font-mono text-xs">{str}</span>
      {showEval && (
        <span className="ml-1.5 text-[11px] text-slate-500">(= {String(evalVal)})</span>
      )}
    </div>
  );
}

function ExcelAnalysisView({ comp, rj }) {
  const [selectedSheet, setSelectedSheet] = useState('');
  const [kindGroup, setKindGroup] = useState('all');

  const addedSheets = rj.addedSheets || [];
  const removedSheets = rj.removedSheets || [];
  const allChanges = rj.changes || [];

  const filteredChanges = allChanges.filter((c) => {
    if (selectedSheet && c.sheet !== selectedSheet) return false;
    if (!matchesKindGroup(c.kind, kindGroup)) return false;
    return true;
  });

  return (
    <div className="space-y-4">
      <VersionAnalysisVisuals
        comp={comp}
        resultJson={rj}
        selectedSheet={selectedSheet}
        onSelectSheet={setSelectedSheet}
      />

      {(addedSheets.length > 0 || removedSheets.length > 0) && (
        <div className="flex flex-wrap gap-2 text-xs">
          {addedSheets.map((name) => (
            <span
              key={`add-${name}`}
              className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-medium text-emerald-800"
            >
              + New Sheet: {name}
            </span>
          ))}
          {removedSheets.map((name) => (
            <span
              key={`rem-${name}`}
              className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 font-medium text-rose-800"
            >
              - Removed Sheet: {name}
            </span>
          ))}
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'all', label: `All Changes (${allChanges.length})` },
            { id: 'added', label: `Added (+${comp.addedCount ?? 0})` },
            { id: 'modified', label: `Modified (~${comp.modifiedCount ?? 0})` },
            { id: 'removed', label: `Removed (-${comp.removedCount ?? 0})` },
          ].map((pill) => (
            <button
              key={pill.id}
              type="button"
              onClick={() => setKindGroup(pill.id)}
              className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                kindGroup === pill.id
                  ? 'bg-slate-900 text-white'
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
              className="rounded-full bg-indigo-100 px-3 py-1 text-xs font-medium text-indigo-800 hover:bg-indigo-200"
            >
              Sheet: {selectedSheet} ×
            </button>
          )}
        </div>
        <span className="text-xs text-slate-500">
          Showing {Math.min(filteredChanges.length, 200)} of {filteredChanges.length} matching cells
        </span>
      </div>

      {/* Detailed Cell Analysis Table */}
      {filteredChanges.length === 0 ? (
        <p className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500">
          No cell differences match the selected filter.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="min-w-full divide-y divide-slate-200 text-xs">
            <thead className="bg-slate-50 text-left text-slate-600">
              <tr>
                <th className="px-3 py-2.5 font-semibold">Sheet</th>
                <th className="px-3 py-2.5 font-semibold">Cell</th>
                <th className="px-3 py-2.5 font-semibold">Change Type</th>
                <th className="px-3 py-2.5 font-semibold">Previous Value (Old)</th>
                <th className="px-3 py-2.5 font-semibold">Updated Value (New)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white">
              {filteredChanges.slice(0, 200).map((c, idx) => {
                const meta = CHANGE_KIND_META[c.kind] || {
                  label: c.kind,
                  badgeClass: 'bg-slate-100 text-slate-700 ring-slate-500/20',
                };
                return (
                  <tr key={`${c.sheet}-${c.cell}-${idx}`} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2 font-medium text-slate-800">{c.sheet}</td>
                    <td className="px-3 py-2 font-mono font-semibold text-slate-700">{c.cell}</td>
                    <td className="px-3 py-2">
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${meta.badgeClass}`}
                      >
                        {meta.label}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-rose-700">
                      {formatCellValue(c.oldValue, c.evaluatedOldValue)}
                    </td>
                    <td className="px-3 py-2 text-emerald-700">
                      {formatCellValue(c.newValue, c.evaluatedNewValue)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function ComparisonDetailPanel({ orgId, taskId, comparisonId }) {
  const detailQuery = useQuery({
    queryKey: ['task-comparison-detail', orgId, taskId, comparisonId],
    queryFn: () => comparisonApi.getComparison(taskId, comparisonId),
    enabled: Boolean(orgId && taskId && comparisonId),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status === 'queued' || status === 'processing' ? 3000 : false;
    },
  });

  if (detailQuery.isLoading) {
    return <LoadingSpinner label="Loading comparison analysis..." />;
  }
  if (detailQuery.isError) {
    return <Alert variant="error">{extractApiError(detailQuery.error)}</Alert>;
  }

  const comp = detailQuery.data;
  const rj = comp?.resultJson || {};

  return (
    <div className="space-y-4 border-t border-slate-200 pt-4">
      {comp.status === 'failed' && (
        <Alert variant="error">{comp.errorMessage || comp.summary || 'Comparison failed'}</Alert>
      )}

      {(comp.status === 'queued' || comp.status === 'processing') && (
        <Alert variant="info">
          This comparison job is currently <strong>{comp.status}</strong> in the Python worker
          pipeline. Results will appear automatically once complete.
        </Alert>
      )}

      {comp.status === 'completed' && (
        <>
          {comp.engineUsed === 'excel' ? (
            <ExcelAnalysisView key={comp.id} comp={comp} rj={rj} />
          ) : (
            <VersionAnalysisVisuals comp={comp} resultJson={rj} />
          )}

          {comp.engineUsed === 'word' && (
            <div className="space-y-3">
              <UnifiedDiffViewer unifiedDiff={rj.unifiedDiff} />
              {(rj.tableChanges || []).length > 0 && (
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="min-w-full divide-y divide-slate-200 text-xs">
                    <thead className="bg-slate-50 text-left text-slate-600">
                      <tr>
                        <th className="px-3 py-2 font-medium">Table</th>
                        <th className="px-3 py-2 font-medium">Cell</th>
                        <th className="px-3 py-2 font-medium">Old</th>
                        <th className="px-3 py-2 font-medium">New</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 bg-white">
                      {rj.tableChanges.slice(0, 50).map((tc, idx) => (
                        <tr key={idx}>
                          <td className="px-3 py-1.5">Table {tc.tableIndex}</td>
                          <td className="px-3 py-1.5">
                            {tc.row ? `R${tc.row}C${tc.col}` : tc.kind}
                          </td>
                          <td className="px-3 py-1.5 text-rose-700">{tc.oldValue || '—'}</td>
                          <td className="px-3 py-1.5 text-emerald-700">{tc.newValue || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {comp.engineUsed === 'text' && <UnifiedDiffViewer unifiedDiff={rj.unifiedDiff} />}

          {comp.engineUsed === 'pdf' && (
            <div className="space-y-3">
              <p className="text-xs text-slate-600">
                Pages compared: {rj.sourcePages || 0} (source) vs {rj.targetPages || 0} (target)
              </p>
              {(rj.pages || []).map((p) => (
                <div key={p.page} className="space-y-2 rounded-lg border border-slate-200 p-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800">
                      Page {p.page} — {p.status}
                    </span>
                    <span className="text-slate-500">
                      +{p.addedLines} / -{p.removedLines} / ~{p.modifiedLines}
                    </span>
                  </div>
                  {p.unifiedDiff && <UnifiedDiffViewer unifiedDiff={p.unifiedDiff} />}
                </div>
              ))}
            </div>
          )}

          {(comp.artifacts || []).length > 0 && (
            <div className="space-y-3">
              <h5 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Visual Diff Artifacts
              </h5>
              {comp.artifacts.map((art) => (
                <ArtifactPreviewImage
                  key={art.id}
                  orgId={orgId}
                  taskId={taskId}
                  comparisonId={comp.id}
                  artifact={art}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function getEngineIcon(engineUsed) {
  if (engineUsed === 'excel') return FileSpreadsheet;
  if (engineUsed === 'image') return ImageIcon;
  if (engineUsed === 'text') return FileCode2;
  return FileText;
}

export function TaskComparisonTab({ taskId }) {
  const { activeOrganization, hasPermission } = useOrganization();
  const orgId = activeOrganization?.organizationId;
  const queryClient = useQueryClient();

  const [typeFilter, setTypeFilter] = useState('');
  const [expandedId, setExpandedId] = useState(null);
  const [showManualForm, setShowManualForm] = useState(false);
  const [selectedFileId, setSelectedFileId] = useState('');
  const [sourceVersionId, setSourceVersionId] = useState('');
  const [targetVersionId, setTargetVersionId] = useState('');
  const [comparisonType, setComparisonType] = useState('custom');
  const [formError, setFormError] = useState('');

  const canRunComparison = hasPermission('comparison:run');
  const canReadComparison = hasPermission('comparison:read');

  const comparisonsQuery = useQuery({
    queryKey: ['task-comparisons', orgId, taskId, typeFilter],
    queryFn: () =>
      comparisonApi.listTaskComparisons(taskId, {
        ...(typeFilter ? { comparisonType: typeFilter } : {}),
        limit: 50,
      }),
    enabled: Boolean(orgId && taskId && canReadComparison),
    refetchInterval: (query) => {
      const items = query.state.data?.data || [];
      return items.some((c) => c.status === 'queued' || c.status === 'processing')
        ? 4000
        : false;
    },
  });

  const filesQuery = useQuery({
    queryKey: ['task-files', orgId, taskId, 'for-manual-compare'],
    queryFn: () => fileApi.listTaskFiles(taskId, { limit: 50 }),
    enabled: Boolean(orgId && taskId && showManualForm),
  });

  const triggerMutation = useMutation({
    mutationFn: () =>
      comparisonApi.triggerComparison(taskId, {
        taskFileId: selectedFileId,
        sourceVersionId,
        targetVersionId,
        comparisonType,
      }),
    onSuccess: async (created) => {
      setShowManualForm(false);
      setFormError('');
      setExpandedId(created.id);
      await queryClient.invalidateQueries({ queryKey: ['task-comparisons', orgId, taskId] });
    },
    onError: (err) => setFormError(extractApiError(err, 'Failed queuing comparison job')),
  });

  const taskFiles = filesQuery.data?.data || [];
  const allCleanVersions = taskFiles.flatMap((tf) =>
    (tf.versions || [])
      .filter((v) => v.scanStatus === 'clean')
      .map((v) => ({
        ...v,
        fileTitle: tf.title,
        fileCategory: tf.category,
      }))
  );
  const selectedFileVersions =
    (taskFiles.find((f) => f.id === selectedFileId)?.versions || []).filter(
      (v) => v.scanStatus === 'clean'
    );

  if (!canReadComparison) {
    return (
      <Alert variant="warning">
        You do not have permission (`comparison:read`) to view document comparisons.
      </Alert>
    );
  }

  const comparisons = comparisonsQuery.data?.data || [];

  return (
    <div className="space-y-4">
      <Card
        title="Automatic File Comparisons"
        subtitle="Python comparison workers evaluate Reference vs Latest and Previous Version vs Latest uploads asynchronously via BullMQ."
        actions={
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                queryClient.invalidateQueries({ queryKey: ['task-comparisons', orgId, taskId] })
              }
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </Button>
            {canRunComparison && (
              <Button size="sm" onClick={() => setShowManualForm((p) => !p)}>
                <Play className="h-3.5 w-3.5" />
                {showManualForm ? 'Close' : 'Manual Compare'}
              </Button>
            )}
          </div>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          {[
            { value: '', label: 'All Comparisons' },
            { value: 'reference_vs_latest', label: 'Reference Comparisons' },
            { value: 'previous_vs_latest', label: 'Previous Version Comparisons' },
            { value: 'custom', label: 'Manual Runs' },
          ].map((opt) => (
            <button
              key={opt.value || 'all'}
              type="button"
              onClick={() => setTypeFilter(opt.value)}
              className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                typeFilter === opt.value
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {showManualForm && (
          <form
            className="mt-4 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!selectedFileId || !sourceVersionId || !targetVersionId) {
                setFormError('Select a target file, source baseline version, and target version.');
                return;
              }
              triggerMutation.mutate();
            }}
          >
            <h4 className="text-sm font-semibold text-slate-900">Queue Custom Comparison Job</h4>
            {formError && <Alert variant="error">{formError}</Alert>}
            <div className="grid gap-3 md:grid-cols-2">
              <FormField label="Target Document Container" required>
                <select
                  value={selectedFileId}
                  onChange={(e) => {
                    setSelectedFileId(e.target.value);
                    setTargetVersionId('');
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">Select task file...</option>
                  {taskFiles.map((tf) => (
                    <option key={tf.id} value={tf.id}>
                      {tf.title} ({tf.category})
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label="Comparison Type">
                <select
                  value={comparisonType}
                  onChange={(e) => setComparisonType(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="custom">Manual / Custom</option>
                  <option value="reference_vs_latest">Reference vs Latest</option>
                  <option value="previous_vs_latest">Previous vs Latest</option>
                </select>
              </FormField>
              <FormField label="Source Version (Baseline / Old)" required>
                <select
                  value={sourceVersionId}
                  onChange={(e) => setSourceVersionId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">Select baseline version...</option>
                  {allCleanVersions.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.fileTitle} — v{v.versionNumber} ({v.originalFilename})
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label="Target Version (Submission / New)" required>
                <select
                  value={targetVersionId}
                  onChange={(e) => setTargetVersionId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">Select target version...</option>
                  {selectedFileVersions.map((v) => (
                    <option key={v.id} value={v.id}>
                      v{v.versionNumber} ({v.originalFilename})
                    </option>
                  ))}
                </select>
              </FormField>
            </div>
            <div className="flex justify-end">
              <Button type="submit" loading={triggerMutation.isPending}>
                Queue Comparison
              </Button>
            </div>
          </form>
        )}
      </Card>

      {comparisonsQuery.isLoading ? (
        <LoadingSpinner label="Loading comparisons..." />
      ) : comparisonsQuery.isError ? (
        <Alert variant="error">{extractApiError(comparisonsQuery.error)}</Alert>
      ) : comparisons.length === 0 ? (
        <EmptyState
          title="No comparisons recorded yet"
          description="Upload a manager reference file and employee submission to automatically trigger file comparisons."
        />
      ) : (
        <div className="space-y-3">
          {comparisons.map((comp) => {
            const typeMeta = COMPARISON_TYPE_META[comp.comparisonType] || {
              label: comp.comparisonType,
              variant: 'neutral',
            };
            const statusMeta = COMPARISON_STATUS_BADGES[comp.status] || {
              label: comp.status,
              variant: 'neutral',
            };
            const EngineIcon = getEngineIcon(comp.engineUsed);
            const isExpanded = expandedId === comp.id;

            return (
              <Card key={comp.id}>
                <div className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <GitCompareArrows className="h-4 w-4 text-slate-500" />
                        <span className="font-semibold text-slate-900">
                          {comp.taskFile?.title || 'Task Document'}
                        </span>
                        <StatusBadge variant={typeMeta.variant}>{typeMeta.label}</StatusBadge>
                        <StatusBadge variant={statusMeta.variant}>{statusMeta.label}</StatusBadge>
                        {comp.engineUsed && (
                          <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                            <EngineIcon className="h-3 w-3" />
                            {comp.engineUsed}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-600">
                        Comparing{' '}
                        <span className="font-medium text-slate-800">
                          v{comp.sourceVersion?.versionNumber} ({comp.sourceVersion?.originalFilename})
                        </span>{' '}
                        →{' '}
                        <span className="font-medium text-slate-800">
                          v{comp.targetVersion?.versionNumber} ({comp.targetVersion?.originalFilename})
                        </span>
                      </p>
                      {comp.summary && <p className="text-xs text-slate-700">{comp.summary}</p>}
                    </div>

                    <div className="flex items-center gap-3">
                      {comp.status === 'completed' && (
                        <div className="flex items-center gap-2 text-xs font-semibold">
                          <span className="rounded bg-emerald-50 px-2 py-0.5 text-emerald-700">
                            +{comp.addedCount}
                          </span>
                          <span className="rounded bg-rose-50 px-2 py-0.5 text-rose-700">
                            -{comp.removedCount}
                          </span>
                          <span className="rounded bg-amber-50 px-2 py-0.5 text-amber-700">
                            ~{comp.modifiedCount}
                          </span>
                        </div>
                      )}
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setExpandedId(isExpanded ? null : comp.id)}
                      >
                        {isExpanded ? 'Hide Diff' : 'Inspect Diff'}
                      </Button>
                    </div>
                  </div>

                  {isExpanded && (
                    <ComparisonDetailPanel
                      orgId={orgId}
                      taskId={taskId}
                      comparisonId={comp.id}
                    />
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
