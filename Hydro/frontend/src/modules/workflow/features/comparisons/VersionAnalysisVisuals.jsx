import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  PieChart,
  TrendingUp,
} from 'lucide-react';

function DonutChart({ added, modified, removed, changes = [] }) {
  const total = added + modified + removed;
  const radius = 44;
  const circumference = 2 * Math.PI * radius;

  const kindCounts = changes.reduce((acc, c) => {
    acc[c.kind] = (acc[c.kind] || 0) + 1;
    return acc;
  }, {});

  const segments = [
    { key: 'added', label: 'Added', count: added, color: '#3b9c7a', dotClass: 'bg-emerald-600/80' },
    { key: 'modified', label: 'Modified', count: modified, color: '#cc8b33', dotClass: 'bg-amber-600/80' },
    { key: 'removed', label: 'Removed', count: removed, color: '#c9616d', dotClass: 'bg-rose-600/80' },
  ];

  let offset = 0;
  const arcs = segments.map((seg) => {
    const length = total > 0 ? (seg.count / total) * circumference : 0;
    const arc = {
      ...seg,
      pct: total > 0 ? Math.round((seg.count / total) * 100) : 0,
      length,
      offset,
    };
    offset += length;
    return arc;
  });

  return (
    <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
      <div>
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
            <PieChart className="h-4 w-4 text-slate-500" />
            Change Distribution
          </span>
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
            {total} total
          </span>
        </div>

        <div className="mt-5 flex flex-col items-center gap-6 sm:flex-row">
          <div className="relative h-36 w-36 shrink-0">
            <svg viewBox="0 0 120 120" className="h-full w-full">
              <circle
                cx="60"
                cy="60"
                r={radius}
                fill="none"
                stroke="#e2e8f0"
                strokeWidth="14"
              />
              {total > 0 &&
                arcs
                  .filter((a) => a.count > 0)
                  .map((arc) => (
                    <circle
                      key={arc.key}
                      cx="60"
                      cy="60"
                      r={radius}
                      fill="none"
                      stroke={arc.color}
                      strokeWidth="14"
                      strokeLinecap="butt"
                      strokeDasharray={`${arc.length} ${circumference - arc.length}`}
                      strokeDashoffset={-arc.offset}
                      transform="rotate(-90 60 60)"
                    />
                  ))}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-2xl font-bold tracking-tight text-slate-800">{total}</span>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Changes
              </span>
            </div>
          </div>

          <div className="w-full flex-1 space-y-3 text-xs">
            {arcs.map((seg) => (
              <div key={seg.key} className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 font-medium text-slate-700">
                    <span className={`h-2.5 w-2.5 rounded-full ${seg.dotClass}`} />
                    {seg.label}
                  </span>
                  <span className="font-semibold text-slate-800">
                    {seg.count}{' '}
                    <span className="font-normal text-slate-500">({seg.pct}%)</span>
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full transition-all ${seg.dotClass}`}
                    style={{ width: `${seg.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {Object.keys(kindCounts).length > 0 && (
        <div className="mt-5 flex flex-wrap gap-1.5 border-t border-slate-100 pt-3 text-[11px]">
          {kindCounts.value_change ? (
            <span className="rounded-md bg-slate-100 px-2 py-1 font-medium text-slate-700">
              {kindCounts.value_change} Value Updates
            </span>
          ) : null}
          {kindCounts.formula_change ? (
            <span className="rounded-md bg-slate-100 px-2 py-1 font-medium text-slate-700">
              {kindCounts.formula_change} Formula Updates
            </span>
          ) : null}
          {kindCounts.added ? (
            <span className="rounded-md bg-emerald-50/70 px-2 py-1 font-medium text-emerald-800">
              {kindCounts.added} New Cells
            </span>
          ) : null}
          {kindCounts.removed ? (
            <span className="rounded-md bg-rose-50/70 px-2 py-1 font-medium text-rose-800">
              {kindCounts.removed} Removed Cells
            </span>
          ) : null}
          {kindCounts.format_change ? (
            <span className="rounded-md bg-slate-100 px-2 py-1 font-medium text-slate-600">
              {kindCounts.format_change} Style Changes
            </span>
          ) : null}
        </div>
      )}
    </div>
  );
}

function SheetComparisonChart({ sheetsSummary, selectedSheet, onSelectSheet }) {
  const maxSingleBar = Math.max(
    1,
    ...sheetsSummary.flatMap((s) => [s.addedCells || 0, s.modifiedCells || 0, s.removedCells || 0])
  );
  const grandTotal = Math.max(
    1,
    sheetsSummary.reduce(
      (sum, s) => sum + (s.addedCells || 0) + (s.modifiedCells || 0) + (s.removedCells || 0),
      0
    )
  );

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
          <BarChart3 className="h-4 w-4 text-slate-500" />
          Worksheet Visual Comparison
        </span>
        <div className="flex items-center gap-3 text-[11px] font-medium text-slate-600">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-xs bg-emerald-600/80" /> Added
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-xs bg-amber-600/80" /> Modified
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-xs bg-rose-600/80" /> Removed
          </span>
        </div>
      </div>

      {sheetsSummary.length === 0 ? (
        <p className="py-8 text-center text-xs text-slate-500">No worksheet breakdown available.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {sheetsSummary.map((s) => {
            const added = s.addedCells || 0;
            const modified = s.modifiedCells || 0;
            const removed = s.removedCells || 0;
            const total = added + modified + removed;
            const sharePct = Math.round((total / grandTotal) * 100);
            const isSelected = selectedSheet === s.sheet;

            const addH = Math.round((added / maxSingleBar) * 100);
            const modH = Math.round((modified / maxSingleBar) * 100);
            const remH = Math.round((removed / maxSingleBar) * 100);

            return (
              <button
                key={s.sheet}
                type="button"
                onClick={() => onSelectSheet?.(isSelected ? '' : s.sheet)}
                className={`group flex flex-col justify-between rounded-xl border p-4 text-left transition-all ${
                  isSelected
                    ? 'border-slate-500 bg-slate-100/70 ring-1 ring-slate-400'
                    : 'border-slate-200 bg-slate-50/70 hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{s.sheet}</p>
                    <p className="text-[11px] text-slate-500">
                      {total} changes ({sharePct}% of total)
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      isSelected
                        ? 'bg-slate-800 text-white'
                        : 'bg-slate-200/80 text-slate-700'
                    }`}
                  >
                    {isSelected ? 'Filtered' : 'Filter'}
                  </span>
                </div>

                {/* Vertical Grouped Bar Visual */}
                <div className="mt-4 flex h-24 items-end gap-3 rounded-lg bg-white p-3 ring-1 ring-slate-200/80">
                  <div className="flex flex-1 flex-col items-center gap-1">
                    <span className="text-[11px] font-semibold text-emerald-800">{added}</span>
                    <div className="flex h-12 w-full items-end justify-center rounded bg-slate-100">
                      <div
                        className="w-full rounded bg-emerald-600/75 transition-all"
                        style={{ height: `${Math.max(addH, added > 0 ? 14 : 0)}%` }}
                      />
                    </div>
                    <span className="text-[10px] text-slate-500">Add</span>
                  </div>

                  <div className="flex flex-1 flex-col items-center gap-1">
                    <span className="text-[11px] font-semibold text-amber-800">{modified}</span>
                    <div className="flex h-12 w-full items-end justify-center rounded bg-slate-100">
                      <div
                        className="w-full rounded bg-amber-600/75 transition-all"
                        style={{ height: `${Math.max(modH, modified > 0 ? 14 : 0)}%` }}
                      />
                    </div>
                    <span className="text-[10px] text-slate-500">Mod</span>
                  </div>

                  <div className="flex flex-1 flex-col items-center gap-1">
                    <span className="text-[11px] font-semibold text-rose-800">{removed}</span>
                    <div className="flex h-12 w-full items-end justify-center rounded bg-slate-100">
                      <div
                        className="w-full rounded bg-rose-600/75 transition-all"
                        style={{ height: `${Math.max(remH, removed > 0 ? 14 : 0)}%` }}
                      />
                    </div>
                    <span className="text-[10px] text-slate-500">Rem</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function NumericHighlightsStrip({ changes }) {
  const numericChanges = (changes || [])
    .map((c) => {
      const oldNum =
        typeof c.evaluatedOldValue === 'number'
          ? c.evaluatedOldValue
          : typeof c.oldValue === 'number'
            ? c.oldValue
            : null;
      const newNum =
        typeof c.evaluatedNewValue === 'number'
          ? c.evaluatedNewValue
          : typeof c.newValue === 'number'
            ? c.newValue
            : null;
      return { ...c, oldNum, newNum };
    })
    .filter(
      (c) =>
        (c.kind === 'value_change' || c.kind === 'formula_change') &&
        c.oldNum !== null &&
        c.newNum !== null &&
        Number.isFinite(c.oldNum) &&
        Number.isFinite(c.newNum) &&
        c.oldNum !== c.newNum
    )
    .slice(0, 6);

  if (numericChanges.length === 0) return null;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="mb-4 flex items-center justify-between">
        <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
          <TrendingUp className="h-4 w-4 text-slate-500" />
          Key Numeric Value Shifts (Previous → Updated)
        </span>
        <span className="text-xs text-slate-400">Including evaluated formulas</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {numericChanges.map((item, idx) => {
          const delta = Math.round((item.newNum - item.oldNum) * 100) / 100;
          const isUp = delta >= 0;
          const pctChange =
            item.oldNum !== 0 ? Math.round((delta / Math.abs(item.oldNum)) * 1000) / 10 : null;
          const maxBar = Math.max(Math.abs(item.oldNum), Math.abs(item.newNum), 1);
          const heading = item.displayLabel
            ? `${item.sheet} • ${item.displayLabel}`
            : `${item.sheet} • ${item.cell}`;

          return (
            <div
              key={`${item.sheet}-${item.cell}-${idx}`}
              className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 text-xs transition hover:bg-white"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-semibold text-slate-800" title={heading}>
                  {heading}
                </span>
                <span
                  className={`inline-flex shrink-0 items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    isUp ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'
                  }`}
                >
                  {isUp ? (
                    <ArrowUpRight className="h-3 w-3" />
                  ) : (
                    <ArrowDownRight className="h-3 w-3" />
                  )}
                  {isUp ? `+${delta.toLocaleString()}` : delta.toLocaleString()}
                  {pctChange !== null ? ` (${isUp ? '+' : ''}${pctChange}%)` : ''}
                </span>
              </div>

              <div className="mt-3 space-y-2">
                <div>
                  <div className="mb-1 flex justify-between text-[11px] text-slate-500">
                    <span>Previous</span>
                    <span className="font-mono font-medium text-slate-700">
                      {item.oldNum.toLocaleString()}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full bg-slate-400"
                      style={{ width: `${Math.round((Math.abs(item.oldNum) / maxBar) * 100)}%` }}
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-[11px] text-slate-600">
                    <span>Updated</span>
                    <span className="font-mono font-semibold text-slate-800">
                      {item.newNum.toLocaleString()}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className={`h-full rounded-full ${isUp ? 'bg-emerald-600/75' : 'bg-rose-600/75'}`}
                      style={{ width: `${Math.round((Math.abs(item.newNum) / maxBar) * 100)}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function VersionAnalysisVisuals({
  comp,
  resultJson,
  selectedSheet = '',
  onSelectSheet,
}) {
  const added = comp?.addedCount ?? 0;
  const modified = comp?.modifiedCount ?? 0;
  const removed = comp?.removedCount ?? 0;
  const rj = resultJson || {};
  const sheetsSummary = rj.sheetsSummary || [];
  const pdfPages = rj.pages || [];

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <DonutChart
            added={added}
            modified={modified}
            removed={removed}
            changes={rj.changes || []}
          />
        </div>

        <div className="lg:col-span-7">
          {comp?.engineUsed === 'excel' ? (
            <SheetComparisonChart
              sheetsSummary={sheetsSummary}
              selectedSheet={selectedSheet}
              onSelectSheet={onSelectSheet}
            />
          ) : comp?.engineUsed === 'pdf' && pdfPages.length > 0 ? (
            <SheetComparisonChart
              sheetsSummary={pdfPages.map((p) => ({
                sheet: `Page ${p.page}`,
                addedCells: p.addedLines || 0,
                modifiedCells: p.modifiedLines || 0,
                removedCells: p.removedLines || 0,
              }))}
            />
          ) : (
            <div className="flex h-full flex-col justify-center rounded-2xl border border-slate-200 bg-white p-5 text-xs shadow-xs">
              <div className="mb-3 flex items-center gap-2 font-semibold uppercase tracking-wide text-slate-600">
                <BarChart3 className="h-4 w-4 text-slate-500" />
                Change Impact Summary
              </div>
              <p className="text-sm text-slate-700">
                {comp?.summary || 'Structural comparison completed cleanly.'}
              </p>
              <div className="mt-4 grid grid-cols-3 gap-3 text-center">
                <div className="rounded-xl border border-slate-200 bg-emerald-50/60 p-3">
                  <p className="text-xl font-bold text-emerald-800">+{added}</p>
                  <p className="text-[11px] font-medium text-emerald-700">Added</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-amber-50/60 p-3">
                  <p className="text-xl font-bold text-amber-800">~{modified}</p>
                  <p className="text-[11px] font-medium text-amber-700">Modified</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-rose-50/60 p-3">
                  <p className="text-xl font-bold text-rose-800">-{removed}</p>
                  <p className="text-[11px] font-medium text-rose-700">Removed</p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {comp?.engineUsed === 'excel' && (
        <NumericHighlightsStrip changes={rj.changes || []} />
      )}
    </div>
  );
}
