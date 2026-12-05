import { Link } from 'react-router-dom';
import { BarChart3, Paperclip, Play } from 'lucide-react';
import { TASK_PRIORITY_META } from '../../constants/tasks.js';
import {
  formatDueDateIso,
  formatPersonName,
  getDepartmentPillClass,
  isTaskOverdue,
} from '../../utils/fileHelpers.js';
import { HUB_STATUS_STYLE, PRIORITY_PILL_STYLE } from '../../utils/taskHelpers.js';

/**
 * Compact single-line task table matching the Admin Hub specification.
 * Clicking any row opens the Slide-Over Detail Drawer (or custom onSelectTask handler).
 * File comparison deltas remain strictly hidden for Employees.
 */
export function TaskListTable({ tasks = [], isManager = false, onSelectTask }) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50/70">
            <tr className="text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <th className="px-5 py-3.5">Task &amp; Files</th>
              <th className="px-4 py-3.5">Department</th>
              <th className="px-4 py-3.5">{isManager ? 'Owner' : 'Manager'}</th>
              <th className="px-4 py-3.5">Status</th>
              {isManager && <th className="px-4 py-3.5">Analysis</th>}
              <th className="px-4 py-3.5">Due</th>
              <th className="px-5 py-3.5 text-right">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {tasks.map((task) => {
              const statusInfo = HUB_STATUS_STYLE[task.status] || {
                label: task.status,
                dotClass: 'bg-slate-400',
                pillClass: 'bg-slate-100 text-slate-700',
              };
              const prioLabel = TASK_PRIORITY_META[task.priority]?.label || task.priority;
              const prioClass = PRIORITY_PILL_STYLE[task.priority] || PRIORITY_PILL_STYLE.medium;
              const fileCount = task.summary?.fileCount ?? 0;
              const versionCount = task.summary?.versionCount ?? 0;
              const deptName = task.department?.name || null;
              const cmp = isManager ? task.summary?.latestComparison : null;
              const overdue = isTaskOverdue(task);

              return (
                <tr
                  key={task.id}
                  onClick={() => onSelectTask?.(task)}
                  className="cursor-pointer transition-colors hover:bg-slate-50/80"
                >
                  <td className="px-5 py-3.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono font-semibold text-slate-700">
                        {task.taskNumber}
                      </span>
                      <span className={`rounded-md px-2 py-0.5 font-semibold ${prioClass}`}>
                        {prioLabel}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-600">
                        <Paperclip className="h-3 w-3 text-slate-400" />
                        {fileCount === 1 ? '1 file' : `${fileCount} files`}
                        {versionCount > 0 ? ` • v${versionCount}` : ''}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectTask?.(task);
                      }}
                      className="mt-1.5 block text-left font-semibold text-slate-900 hover:text-slate-700 hover:underline"
                    >
                      {task.title}
                    </button>
                  </td>

                  <td className="whitespace-nowrap px-4 py-3.5">
                    {deptName ? (
                      <span
                        className={`inline-flex rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset ${getDepartmentPillClass(
                          deptName
                        )}`}
                      >
                        {deptName}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                  </td>

                  <td className="whitespace-nowrap px-4 py-3.5 text-sm font-medium text-slate-800">
                    {isManager ? (
                      <div>
                        <span>{formatPersonName(task.assignee)}</span>
                        {task.creator?.name && task.assignedToId !== task.createdById && (
                          <span className="block text-[11px] font-normal text-slate-500">
                            by {formatPersonName(task.creator)}
                          </span>
                        )}
                      </div>
                    ) : (
                      formatPersonName(task.creator)
                    )}
                  </td>

                  <td className="whitespace-nowrap px-4 py-3.5">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${statusInfo.pillClass}`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${statusInfo.dotClass}`} />
                      {statusInfo.label}
                    </span>
                  </td>

                  {isManager && (
                    <td className="whitespace-nowrap px-4 py-3.5">
                      {cmp ? (
                        cmp.status === 'completed' ? (
                          <Link
                            to={`/workflow/tasks/${task.id}/analysis/${cmp.id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-100"
                          >
                            <BarChart3 className="h-3.5 w-3.5 text-slate-600" />
                            <span className="text-emerald-700">+{cmp.addedCount}</span>
                            <span className="text-amber-700">~{cmp.modifiedCount}</span>
                            <span className="text-rose-700">-{cmp.removedCount}</span>
                          </Link>
                        ) : (
                          <span className="text-xs text-slate-500">{cmp.status}...</span>
                        )
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                  )}

                  <td
                    className={`whitespace-nowrap px-4 py-3.5 font-mono text-xs font-medium ${
                      overdue ? 'text-rose-700' : 'text-slate-600'
                    }`}
                  >
                    {formatDueDateIso(task.dueDate)}
                  </td>

                  <td className="whitespace-nowrap px-5 py-3.5 text-right">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectTask?.(task);
                      }}
                      title="Open task details"
                      aria-label={`Open details for ${task.taskNumber}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900"
                    >
                      <Play className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
