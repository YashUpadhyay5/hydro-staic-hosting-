import { AtSign, Send, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from './Button.jsx';

/**
 * Highlights @Name mentions inside plain message text using known colleague names
 * or generic @Word spans while keeping normal prose legible.
 */
export function MentionText({ text = '', knownNames = [], isOwnBubble = false }) {
  const raw = String(text || '');
  if (!raw) return null;

  const cleanNames = [...new Set(knownNames.filter(Boolean))].sort((a, b) => b.length - a.length);
  const escaped = cleanNames.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const pattern = escaped.length
    ? new RegExp(`(@(?:${escaped.join('|')})|@[A-Za-z0-9._-]+(?:\\s+[A-Z][a-zA-Z0-9._-]+)?)`, 'g')
    : /(@[A-Za-z0-9._-]+(?:\s+[A-Z][a-zA-Z0-9._-]+)?)/g;

  const parts = raw.split(pattern);
  return (
    <>
      {parts.map((part, idx) => {
        if (part.startsWith('@') && part.length > 1) {
          return (
            <span
              key={`${idx}-${part}`}
              className={
                isOwnBubble
                  ? 'mx-0.5 inline-flex items-center rounded px-1.5 py-0.5 text-[12px] font-semibold bg-white/25 text-white'
                  : 'mx-0.5 inline-flex items-center rounded px-1.5 py-0.5 text-[12px] font-semibold bg-blue-100/80 text-blue-800'
              }
            >
              {part}
            </span>
          );
        }
        return part;
      })}
    </>
  );
}

/**
 * Chat input with live `@` colleague mention autocomplete and tag pills.
 * Emits `{ text, mentionEmployeeIds }` on submit.
 */
export function MentionComposer({
  colleagues = [],
  value,
  onChange,
  mentionIds = [],
  onMentionIdsChange,
  onSubmit,
  placeholder = 'Write a message... type @ to tag someone',
  submitLabel = 'Send',
  busy = false,
  compact = false,
  allowEmptySubmit = false,
  leadingSlot = null,
  extraActions = null,
  autoFocus = false,
  inputRef: externalRef = null,
  dropdownPlacement = 'up',
}) {
  const internalRef = useRef(null);
  const inputRef = externalRef || internalRef;
  const [mentionQuery, setMentionQuery] = useState(null);
  const [highlightIdx, setHighlightIdx] = useState(0);

  const colleagueById = useMemo(
    () => new Map(colleagues.map((emp) => [emp.id, emp])),
    [colleagues]
  );

  const taggedColleagues = useMemo(
    () => mentionIds.map((id) => colleagueById.get(id)).filter(Boolean),
    [mentionIds, colleagueById]
  );

  const candidates = useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.trim().toLowerCase();
    return colleagues
      .filter((emp) => {
        if (!q) return true;
        const hay = [emp.user?.name, emp.designation, emp.department?.name, emp.employeeCode]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 7);
  }, [colleagues, mentionQuery]);

  useEffect(() => {
    setHighlightIdx(0);
  }, [mentionQuery]);

  const detectMentionTrigger = (nextValue, caretPos) => {
    const pos = typeof caretPos === 'number' ? caretPos : nextValue.length;
    const beforeCaret = nextValue.slice(0, pos);
    const match = beforeCaret.match(/(?:^|\s)@([^\s@]*)$/);
    if (match) {
      setMentionQuery(match[1]);
    } else {
      setMentionQuery(null);
    }
  };

  const insertMention = (emp) => {
    const name = emp.user?.name || emp.employeeCode || 'Teammate';
    const currentVal = value || '';
    const caret = inputRef.current?.selectionStart ?? currentVal.length;
    const before = currentVal.slice(0, caret);
    const after = currentVal.slice(caret);
    const triggerMatch = before.match(/(?:^|\s)@([^\s@]*)$/);

    let nextText;
    if (triggerMatch) {
      const prefixSpace = triggerMatch[0].startsWith(' ') || triggerMatch[0].startsWith('\n')
        ? triggerMatch[0].charAt(0)
        : '';
      const startIdx = caret - triggerMatch[0].length;
      nextText = `${currentVal.slice(0, startIdx)}${prefixSpace}@${name} ${after.replace(/^\s*/, '')}`;
    } else {
      const sep = currentVal && !/\s$/.test(currentVal) ? ' ' : '';
      nextText = `${currentVal}${sep}@${name} `;
    }

    onChange(nextText);
    if (!mentionIds.includes(emp.id)) {
      onMentionIdsChange?.([...mentionIds, emp.id]);
    }
    setMentionQuery(null);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const removeTag = (empId) => {
    onMentionIdsChange?.(mentionIds.filter((id) => id !== empId));
  };

  const handleKeyDown = (e) => {
    if (mentionQuery !== null && candidates.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightIdx((i) => (i + 1) % candidates.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightIdx((i) => (i - 1 + candidates.length) % candidates.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        insertMention(candidates[highlightIdx] || candidates[0]);
        return;
      }
      if (e.key === 'Escape') {
        setMentionQuery(null);
        return;
      }
    }
  };

  const openTagPicker = () => {
    const cur = value || '';
    const next = cur && !/\s$/.test(cur) ? `${cur} @` : `${cur}@`;
    onChange(next);
    setMentionQuery('');
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const handleFormSubmit = (e) => {
    e.preventDefault();
    const trimmed = String(value || '').trim();
    if (!trimmed && !allowEmptySubmit) return;
    // Also detect any typed @FullName even if pasted without picker
    const autoIds = new Set(mentionIds);
    const lowerText = trimmed.toLowerCase();
    for (const emp of colleagues) {
      const name = emp.user?.name?.trim();
      if (name && lowerText.includes(`@${name.toLowerCase()}`)) {
        autoIds.add(emp.id);
      }
    }
    setMentionQuery(null);
    onSubmit?.({ text: trimmed, mentionEmployeeIds: [...autoIds] });
  };

  const dropdownPositionClass =
    dropdownPlacement === 'down' ? 'top-full mt-1.5' : 'bottom-full mb-1.5';

  return (
    <div className="min-w-0 max-w-full space-y-2">
      {taggedColleagues.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-slate-500">Tagged:</span>
          {taggedColleagues.map((emp) => (
            <span
              key={emp.id}
              className="inline-flex max-w-full items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-700 ring-1 ring-blue-200/80"
            >
              <AtSign className="h-3 w-3 shrink-0" />
              <span className="truncate">{emp.user?.name}</span>
              <button
                type="button"
                onClick={() => removeTag(emp.id)}
                className="ml-0.5 shrink-0 rounded-full p-0.5 hover:bg-blue-100"
                aria-label={`Remove ${emp.user?.name}`}
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </span>
          ))}
        </div>
      )}

      <form onSubmit={handleFormSubmit} className="relative flex flex-wrap items-center gap-2 sm:flex-nowrap">
        {leadingSlot}

        <div className="relative min-w-[160px] flex-1">
          {mentionQuery !== null && candidates.length > 0 && (
            <div
              className={`absolute ${dropdownPositionClass} left-0 z-50 max-h-56 w-full min-w-[230px] max-w-sm overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl custom-scrollbar`}
              style={{
                background: 'var(--glass-bg-elevated, rgba(255, 255, 255, 0.96))',
                backdropFilter: 'var(--glass-blur, blur(16px))',
                WebkitBackdropFilter: 'var(--glass-blur, blur(16px))',
              }}
            >
              <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Tag Colleague (@mention)
              </p>
              {candidates.map((emp, idx) => (
                <button
                  key={emp.id}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    insertMention(emp);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                    idx === highlightIdx
                      ? 'bg-blue-50 text-blue-900'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[10px] font-bold text-white">
                      {(emp.user?.name || 'U').charAt(0).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{emp.user?.name}</p>
                      <p className="truncate text-[10.5px] text-slate-500">
                        {[emp.designation, emp.department?.name].filter(Boolean).join(' · ') ||
                          emp.employeeCode}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-slate-400">
                    {emp.employeeCode}
                  </span>
                </button>
              ))}
            </div>
          )}

          <input
            ref={inputRef}
            type="text"
            autoFocus={autoFocus}
            value={value}
            onChange={(e) => {
              onChange(e.target.value);
              detectMentionTrigger(e.target.value, e.target.selectionStart);
            }}
            onKeyDown={handleKeyDown}
            onClick={(e) => detectMentionTrigger(e.target.value, e.target.selectionStart)}
            placeholder={placeholder}
            className={`w-full rounded-lg border border-slate-300 bg-white pr-9 pl-3 ${
              compact ? 'py-1.5 text-xs' : 'py-2 text-sm'
            } text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none`}
          />

          <button
            type="button"
            onClick={openTagPicker}
            title="Tag someone (@mention)"
            className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-slate-400 transition hover:bg-slate-100 hover:text-blue-600"
          >
            <AtSign className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {extraActions}
          <Button
            type="submit"
            size="sm"
            loading={busy}
            disabled={!allowEmptySubmit && !String(value || '').trim()}
          >
            <Send className="h-3.5 w-3.5" />
            {submitLabel}
          </Button>
        </div>
      </form>
    </div>
  );
}
