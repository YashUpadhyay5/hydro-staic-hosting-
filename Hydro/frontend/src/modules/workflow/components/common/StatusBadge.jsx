const VARIANT_CLASSES = {
  success: 'bg-emerald-50/70 text-emerald-800 ring-emerald-200',
  warning: 'bg-amber-50/70 text-amber-800 ring-amber-200',
  danger: 'bg-rose-50/70 text-rose-800 ring-rose-200',
  neutral: 'bg-slate-100/80 text-slate-700 ring-slate-200',
};

export function StatusBadge({ label, children, variant = 'neutral' }) {
  const classes = VARIANT_CLASSES[variant] || VARIANT_CLASSES.neutral;
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${classes}`}>
      {label || children}
    </span>
  );
}
