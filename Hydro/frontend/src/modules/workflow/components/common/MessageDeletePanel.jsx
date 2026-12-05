import { Trash2, X } from 'lucide-react';

/**
 * Shared WhatsApp-style deletion selector rendered inside message cards.
 * Only shows "Delete for Everyone" on the author's own non-deleted messages;
 * "Delete for Me" is available on both own and received messages.
 */
export function MessageDeletePanel({
  isOpen,
  isOwn = false,
  isDeleted = false,
  busy = false,
  onSelectScope,
  onCancel,
  isOwnBubble = false,
}) {
  if (!isOpen) return null;

  const surfaceClass = isOwnBubble
    ? 'border-white/25 bg-white/15 text-white'
    : 'border-slate-200 bg-slate-50 text-slate-800';

  const forEveryoneClass = isOwnBubble
    ? 'border-rose-200/70 bg-rose-500/80 text-white hover:bg-rose-500'
    : 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100';

  const forMeClass = isOwnBubble
    ? 'border-white/30 bg-white/15 text-white hover:bg-white/25'
    : 'border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:text-blue-700';

  return (
    <div
      data-no-translate-click
      onClick={(e) => e.stopPropagation()}
      className={`mt-2 min-w-0 rounded-xl border p-2.5 text-xs ${surfaceClass}`}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-semibold">
          <Trash2 className="h-3.5 w-3.5 shrink-0" />
          Delete message
        </span>
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className={`rounded p-0.5 transition ${
            isOwnBubble ? 'hover:bg-white/20' : 'hover:bg-slate-200/70'
          }`}
          aria-label="Cancel delete"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {isOwn && !isDeleted && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onSelectScope('everyone')}
            className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-50 ${forEveryoneClass}`}
          >
            Delete for Everyone
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => onSelectScope('me')}
          className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-50 ${forMeClass}`}
        >
          Delete for Me
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onCancel}
          className={`rounded-lg px-2 py-1 text-[11px] font-medium transition ${
            isOwnBubble ? 'text-blue-100 hover:bg-white/15' : 'text-slate-500 hover:bg-slate-200/60'
          }`}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
