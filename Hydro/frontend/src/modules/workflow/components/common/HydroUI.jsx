/**
 * Shared Hydro design-system primitives for Workflow views.
 * Keeps headers, KPI cards, and segmented filter bars visually identical
 * to Core HRMS and Operations screens across light and dark themes.
 */

const KPI_TONES = {
  blue: {
    color: '#2563EB',
    bg: 'rgba(37, 99, 235, 0.12)',
    border: 'rgba(37, 99, 235, 0.24)',
  },
  indigo: {
    color: '#4F46E5',
    bg: 'rgba(79, 70, 229, 0.12)',
    border: 'rgba(79, 70, 229, 0.24)',
  },
  emerald: {
    color: '#16A34A',
    bg: 'rgba(22, 163, 74, 0.12)',
    border: 'rgba(22, 163, 74, 0.24)',
  },
  amber: {
    color: '#D97706',
    bg: 'rgba(217, 119, 6, 0.12)',
    border: 'rgba(217, 119, 6, 0.24)',
  },
  rose: {
    color: '#DC2626',
    bg: 'rgba(220, 38, 38, 0.12)',
    border: 'rgba(220, 38, 38, 0.24)',
  },
  violet: {
    color: '#7C3AED',
    bg: 'rgba(124, 58, 237, 0.12)',
    border: 'rgba(124, 58, 237, 0.24)',
  },
  slate: {
    color: '#475569',
    bg: 'rgba(71, 85, 105, 0.12)',
    border: 'rgba(71, 85, 105, 0.24)',
  },
};

export function PageHeader({ title, subtitle, actions, className = '' }) {
  return (
    <div
      className={`flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between ${className}`}
    >
      <div className="min-w-0">
        <h1 className="wf-page-title">{title}</h1>
        {subtitle && <p className="wf-page-subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

export function KpiCard({
  label,
  value,
  subtext,
  icon: Icon,
  tone = 'blue',
  active = false,
  onClick,
  title,
  valueClassName = '',
}) {
  const palette = KPI_TONES[tone] || KPI_TONES.blue;
  const Element = onClick ? 'button' : 'div';

  return (
    <Element
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      title={title}
      className={`wf-kpi-card ${onClick ? 'cursor-pointer' : ''} ${active ? 'is-active' : ''}`}
    >
      {Icon && (
        <div
          className="wf-kpi-icon"
          style={{
            background: palette.bg,
            borderColor: palette.border,
            color: palette.color,
          }}
        >
          <Icon className="h-[18px] w-[18px]" />
        </div>
      )}
      <div className="min-w-0 flex-1">
        <p className="wf-kpi-label">{label}</p>
        <p className={`wf-kpi-value ${valueClassName}`}>{value}</p>
        {subtext && <span className="wf-kpi-subtext">{subtext}</span>}
      </div>
    </Element>
  );
}

export function SegmentedTabs({ options, value, onChange, className = '' }) {
  return (
    <div className={`wf-pill-track ${className}`} role="tablist">
      {options.map((opt) => {
        const isActive = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(opt.value)}
            className={`wf-pill-btn ${isActive ? 'active' : ''}`}
          >
            {opt.icon}
            <span>{opt.label}</span>
            {typeof opt.count === 'number' && (
              <span className={`wf-pill-count ${isActive ? 'active' : ''}`}>{opt.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
