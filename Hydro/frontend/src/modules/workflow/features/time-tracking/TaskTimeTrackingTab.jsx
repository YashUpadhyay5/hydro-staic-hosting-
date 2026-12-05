import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Clock,
  Edit3,
  History,
  PauseCircle,
  Play,
  Plus,
  Square,
} from 'lucide-react';
import { useState } from 'react';
import { Alert } from '../../components/common/Alert.jsx';
import { Button } from '../../components/common/Button.jsx';
import { Card } from '../../components/common/Card.jsx';
import { EmptyState } from '../../components/common/EmptyState.jsx';
import { LoadingSpinner } from '../../components/common/LoadingSpinner.jsx';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { FormField } from '../../components/forms/FormField.jsx';
import { TIME_ENTRY_STATUS_BADGES } from '../../constants/tasks.js';
import { useOrganization } from '../../hooks/useOrganization.js';
import { extractApiError } from '../../services/apiClient.js';
import { timeTrackingApi } from '../../services/timeTrackingApi.js';
import { formatDateTime } from '../../utils/fileHelpers.js';

function formatMinutes(mins) {
  if (mins == null) return '—';
  const total = Math.max(0, Number(mins));
  const hrs = Math.floor(total / 60);
  const rem = total % 60;
  if (hrs === 0) return `${rem}m`;
  return `${hrs}h ${rem}m`;
}

function toDatetimeLocalValue(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function CorrectEntryModal({ taskId, entry, onClose, onSaved }) {
  const [startedAt, setStartedAt] = useState(() => toDatetimeLocalValue(entry.startedAt));
  const [endedAt, setEndedAt] = useState(() =>
    toDatetimeLocalValue(entry.endedAt || new Date().toISOString())
  );
  const [notes, setNotes] = useState(entry.notes || '');
  const [reason, setReason] = useState('');
  const [errMsg, setErrMsg] = useState('');

  const mutation = useMutation({
    mutationFn: () =>
      timeTrackingApi.correctEntry(taskId, entry.id, {
        startedAt: new Date(startedAt).toISOString(),
        endedAt: new Date(endedAt).toISOString(),
        notes,
        reason: reason.trim(),
      }),
    onSuccess: async () => {
      await onSaved();
      onClose();
    },
    onError: (err) => setErrMsg(extractApiError(err, 'Failed correcting time entry')),
  });

  return (
    <form
      className="mt-3 space-y-3 rounded-lg border border-amber-200 bg-amber-50/70 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (reason.trim().length < 3) {
          setErrMsg('Audit reason (at least 3 characters) is required for corrections.');
          return;
        }
        mutation.mutate();
      }}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-amber-900">
          Manager Time Correction (Audited)
        </span>
        <button
          type="button"
          onClick={onClose}
          className="text-xs font-medium text-slate-600 hover:text-slate-900"
        >
          Cancel
        </button>
      </div>
      {errMsg && <Alert variant="error">{errMsg}</Alert>}
      <div className="grid gap-3 md:grid-cols-2">
        <FormField label="Start Time" required>
          <input
            type="datetime-local"
            value={startedAt}
            onChange={(e) => setStartedAt(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
          />
        </FormField>
        <FormField label="End Time" required>
          <input
            type="datetime-local"
            value={endedAt}
            onChange={(e) => setEndedAt(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
          />
        </FormField>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <FormField label="Notes">
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
          />
        </FormField>
        <FormField label="Correction Audit Reason" required>
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g., Adjusted forgotten stop timestamp"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
          />
        </FormField>
      </div>
      <div className="flex justify-end">
        <Button type="submit" size="sm" loading={mutation.isPending}>
          Save Audited Correction
        </Button>
      </div>
    </form>
  );
}

export function TaskTimeTrackingTab({ taskId, task }) {
  const { activeOrganization, currentEmployeeId, hasPermission } = useOrganization();
  const orgId = activeOrganization?.organizationId;
  const queryClient = useQueryClient();

  const [timerNotes, setTimerNotes] = useState('');
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualStart, setManualStart] = useState('');
  const [manualEnd, setManualEnd] = useState('');
  const [manualNotes, setManualNotes] = useState('');
  const [manualBillable, setManualBillable] = useState(true);
  const [waitingReason, setWaitingReason] = useState('');
  const [showWaitingForm, setShowWaitingForm] = useState(false);
  const [editingEntryId, setEditingEntryId] = useState(null);
  const [actionError, setActionError] = useState('');

  const overviewQuery = useQuery({
    queryKey: ['task-time-tracking', orgId, taskId],
    queryFn: () => timeTrackingApi.getTaskOverview(taskId, { limit: 50 }),
    enabled: Boolean(orgId && taskId),
    refetchInterval: (query) =>
      query.state.data?.data?.summary?.activeTimersCount > 0 ? 15000 : false,
  });

  const canCorrect = hasPermission('time:correct');
  const canTrack =
    hasPermission('time:track') &&
    task?.status !== 'cancelled' &&
    (hasPermission('task:manage') ||
      canCorrect ||
      task?.assignedToId === currentEmployeeId ||
      task?.createdById === currentEmployeeId);

  const refreshTime = async () => {
    await queryClient.invalidateQueries({ queryKey: ['task-time-tracking', orgId, taskId] });
    await queryClient.invalidateQueries({ queryKey: ['active-timers', orgId] });
  };

  const startTimerMutation = useMutation({
    mutationFn: () => timeTrackingApi.startTimer(taskId, { notes: timerNotes || null }),
    onSuccess: async () => {
      setTimerNotes('');
      setActionError('');
      await refreshTime();
    },
    onError: (err) => setActionError(extractApiError(err, 'Failed starting timer')),
  });

  const stopTimerMutation = useMutation({
    mutationFn: (entryId) => timeTrackingApi.stopTimer(taskId, entryId, {}),
    onSuccess: async () => {
      setActionError('');
      await refreshTime();
    },
    onError: (err) => setActionError(extractApiError(err, 'Failed stopping timer')),
  });

  const manualMutation = useMutation({
    mutationFn: () =>
      timeTrackingApi.logManualEntry(taskId, {
        startedAt: new Date(manualStart).toISOString(),
        endedAt: new Date(manualEnd).toISOString(),
        notes: manualNotes || null,
        isBillable: manualBillable,
      }),
    onSuccess: async () => {
      setManualStart('');
      setManualEnd('');
      setManualNotes('');
      setShowManualForm(false);
      setActionError('');
      await refreshTime();
    },
    onError: (err) => setActionError(extractApiError(err, 'Failed logging time entry')),
  });

  const startWaitingMutation = useMutation({
    mutationFn: () => timeTrackingApi.startWaitingPeriod(taskId, waitingReason.trim()),
    onSuccess: async () => {
      setWaitingReason('');
      setShowWaitingForm(false);
      setActionError('');
      await refreshTime();
    },
    onError: (err) => setActionError(extractApiError(err, 'Failed starting waiting period')),
  });

  const endWaitingMutation = useMutation({
    mutationFn: (waitingId) => timeTrackingApi.endWaitingPeriod(taskId, waitingId),
    onSuccess: async () => {
      setActionError('');
      await refreshTime();
    },
    onError: (err) => setActionError(extractApiError(err, 'Failed closing waiting period')),
  });

  if (overviewQuery.isLoading) {
    return <LoadingSpinner label="Loading time tracking & accountability metrics..." />;
  }
  if (overviewQuery.isError) {
    return <Alert variant="error">{extractApiError(overviewQuery.error)}</Alert>;
  }

  const { entries = [], waitingPeriods = [], summary = {} } = overviewQuery.data?.data || {};
  const myRunningTimer = entries.find(
    (e) => e.status === 'running' && e.employeeId === currentEmployeeId
  );

  return (
    <div className="space-y-4">
      {/* Accountability Metrics */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <p className="text-xs font-medium text-slate-500">Estimated Effort</p>
          <p className="mt-1 text-xl font-bold text-slate-900">
            {formatMinutes(summary.estimatedMinutes)}
          </p>
        </Card>
        <Card>
          <p className="text-xs font-medium text-slate-500">Active Execution Time</p>
          <p className="mt-1 text-xl font-bold text-indigo-700">
            {formatMinutes(summary.totalActiveMinutes)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Billable: {formatMinutes(summary.billableMinutes)}
          </p>
        </Card>
        <Card>
          <p className="text-xs font-medium text-slate-500">Total Dependency Waiting</p>
          <p className="mt-1 text-xl font-bold text-amber-700">
            {formatMinutes(summary.totalWaitingMinutes)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Open blockers: {summary.openWaitingPeriodsCount || 0}
          </p>
        </Card>
        <Card>
          <p className="text-xs font-medium text-slate-500">Total Cycle Time</p>
          <p className="mt-1 text-xl font-bold text-slate-900">
            {formatMinutes(summary.totalCycleMinutes)}
          </p>
          {summary.varianceMinutes != null && (
            <p className="mt-0.5 text-[11px] text-slate-500">
              Variance: {summary.varianceMinutes >= 0 ? '+' : ''}
              {formatMinutes(summary.varianceMinutes)}
            </p>
          )}
        </Card>
      </div>

      {/* Controls Card */}
      <Card
        title="Work Timer & Manual Time Controls"
        actions={
          canTrack && (
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setShowWaitingForm((p) => !p)}
              >
                <PauseCircle className="h-3.5 w-3.5" />
                {showWaitingForm ? 'Close' : 'Log Blocker Wait'}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setShowManualForm((p) => !p)}
              >
                <Plus className="h-3.5 w-3.5" />
                {showManualForm ? 'Close' : 'Add Manual Entry'}
              </Button>
            </div>
          )
        }
      >
        {actionError && (
          <div className="mb-3">
            <Alert variant="error">{actionError}</Alert>
          </div>
        )}

        {canTrack ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            {myRunningTimer ? (
              <div className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
                <Clock className="h-4 w-4 animate-pulse text-amber-700" />
                <div className="text-xs text-amber-900">
                  <strong>Active Timer Running</strong> since{' '}
                  {new Date(myRunningTimer.startedAt).toLocaleTimeString()} (
                  {formatMinutes(myRunningTimer.effectiveMinutes)})
                </div>
                <Button
                  size="sm"
                  variant="danger"
                  loading={stopTimerMutation.isPending}
                  onClick={() => stopTimerMutation.mutate(myRunningTimer.id)}
                >
                  <Square className="h-3.5 w-3.5" />
                  Stop Timer
                </Button>
              </div>
            ) : (
              <div className="flex flex-1 flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={timerNotes}
                  onChange={(e) => setTimerNotes(e.target.value)}
                  placeholder="Optional work session note before starting timer..."
                  className="min-w-60 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                />
                <Button
                  size="sm"
                  loading={startTimerMutation.isPending}
                  onClick={() => startTimerMutation.mutate()}
                >
                  <Play className="h-3.5 w-3.5" />
                  Start Timer
                </Button>
              </div>
            )}
          </div>
        ) : (
          <p className="text-xs text-slate-500">
            Read-only time view (assignable employees and managers can start/log task work).
          </p>
        )}

        {showManualForm && (
          <form
            className="mt-4 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!manualStart || !manualEnd) {
                setActionError('Start and end timestamps are required for manual logging.');
                return;
              }
              manualMutation.mutate();
            }}
          >
            <h4 className="text-sm font-semibold text-slate-900">Log Manual Work Interval</h4>
            <div className="grid gap-3 md:grid-cols-2">
              <FormField label="Started At" required>
                <input
                  type="datetime-local"
                  value={manualStart}
                  onChange={(e) => setManualStart(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                />
              </FormField>
              <FormField label="Ended At" required>
                <input
                  type="datetime-local"
                  value={manualEnd}
                  onChange={(e) => setManualEnd(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                />
              </FormField>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <FormField label="Work Notes">
                <input
                  type="text"
                  value={manualNotes}
                  onChange={(e) => setManualNotes(e.target.value)}
                  placeholder="Summary of work accomplished"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                />
              </FormField>
              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={manualBillable}
                    onChange={(e) => setManualBillable(e.target.checked)}
                  />
                  Mark as billable / accountable productive time
                </label>
              </div>
            </div>
            <div className="flex justify-end">
              <Button type="submit" size="sm" loading={manualMutation.isPending}>
                Save Time Entry
              </Button>
            </div>
          </form>
        )}

        {showWaitingForm && (
          <form
            className="mt-4 flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (waitingReason.trim().length < 3) {
                setActionError('Please describe why execution is waiting.');
                return;
              }
              startWaitingMutation.mutate();
            }}
          >
            <div className="flex-1">
              <FormField label="Blocker / Waiting Reason" required>
                <input
                  type="text"
                  value={waitingReason}
                  onChange={(e) => setWaitingReason(e.target.value)}
                  placeholder="e.g., Waiting for legal contract review"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                />
              </FormField>
            </div>
            <Button type="submit" size="sm" loading={startWaitingMutation.isPending}>
              Start Waiting Period
            </Button>
          </form>
        )}
      </Card>

      {/* Time Entries History */}
      <Card title="Time Entries & Audit Ledger">
        {entries.length === 0 ? (
          <EmptyState
            title="No time logged yet"
            description="Start a live timer or log a manual work interval to track effort against estimates."
          />
        ) : (
          <div className="space-y-3">
            {entries.map((entry) => {
              const badge = TIME_ENTRY_STATUS_BADGES[entry.status] || {
                label: entry.status,
                variant: 'neutral',
              };
              const canStopThis =
                entry.status === 'running' &&
                (entry.employeeId === currentEmployeeId || canCorrect);
              return (
                <div
                  key={entry.id}
                  className="rounded-lg border border-slate-200 bg-white p-3 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900">
                          {entry.employee?.name || 'Employee'}
                        </span>
                        <StatusBadge variant={badge.variant}>{badge.label}</StatusBadge>
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                          {entry.entryType}
                        </span>
                        <span className="font-semibold text-slate-800">
                          {formatMinutes(entry.effectiveMinutes)}
                        </span>
                      </div>
                      <p className="text-slate-600">
                        {formatDateTime(entry.startedAt)} →{' '}
                        {entry.endedAt ? formatDateTime(entry.endedAt) : 'Active now'}
                      </p>
                      {entry.notes && <p className="text-slate-700">{entry.notes}</p>}
                    </div>

                    <div className="flex items-center gap-2">
                      {canStopThis && (
                        <Button
                          size="sm"
                          variant="danger"
                          loading={stopTimerMutation.isPending}
                          onClick={() => stopTimerMutation.mutate(entry.id)}
                        >
                          <Square className="h-3 w-3" />
                          Stop
                        </Button>
                      )}
                      {canCorrect && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            setEditingEntryId(editingEntryId === entry.id ? null : entry.id)
                          }
                        >
                          <Edit3 className="h-3 w-3" />
                          Correct
                        </Button>
                      )}
                    </div>
                  </div>

                  {editingEntryId === entry.id && (
                    <CorrectEntryModal
                      key={entry.id}
                      taskId={taskId}
                      entry={entry}
                      onClose={() => setEditingEntryId(null)}
                      onSaved={refreshTime}
                    />
                  )}

                  {(entry.audits || []).length > 0 && (
                    <div className="mt-2 space-y-1 border-t border-slate-100 pt-2">
                      <div className="flex items-center gap-1 font-semibold text-slate-500">
                        <History className="h-3 w-3" />
                        Correction History
                      </div>
                      {entry.audits.map((a) => (
                        <p key={a.id} className="text-[11px] text-slate-600">
                          {formatDateTime(a.createdAt)} —{' '}
                          <strong>{a.changedBy?.name || 'Manager'}</strong> changed{' '}
                          {formatMinutes(a.previousDurationMinutes)} →{' '}
                          <strong>{formatMinutes(a.newDurationMinutes)}</strong> ({a.reason})
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Waiting Periods Card */}
      <Card
        title="Waiting & Dependency Delay Periods"
        subtitle="Includes automatic blocking requirement delays and manually logged blockers (merged via interval union for total wait metrics)."
      >
        {waitingPeriods.length === 0 ? (
          <p className="text-xs text-slate-500">No dependency or blocker waiting periods recorded.</p>
        ) : (
          <div className="space-y-2">
            {waitingPeriods.map((wp) => (
              <div
                key={wp.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <StatusBadge variant={wp.isActive ? 'warning' : 'neutral'}>
                      {wp.isActive ? 'Open Delay' : 'Resolved'}
                    </StatusBadge>
                    <span className="font-semibold text-slate-800">
                      {formatMinutes(wp.durationMinutes)}
                    </span>
                    {wp.requirement && (
                      <span className="rounded bg-indigo-50 px-2 py-0.5 text-[11px] text-indigo-700">
                        Requirement: {wp.requirement.title}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-slate-600">
                    {wp.reason || 'Dependency wait'} ({formatDateTime(wp.startedAt)}
                    {wp.endedAt ? ` → ${formatDateTime(wp.endedAt)}` : ' → present'})
                  </p>
                </div>

                {wp.isActive && !wp.requirementId && canTrack && (
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={endWaitingMutation.isPending}
                    onClick={() => endWaitingMutation.mutate(wp.id)}
                  >
                    End Wait
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
