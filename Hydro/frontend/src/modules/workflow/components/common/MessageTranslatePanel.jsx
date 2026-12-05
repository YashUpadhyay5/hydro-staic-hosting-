import { Languages, Loader2, X } from 'lucide-react';
import {
  OTHER_TRANSLATION_LANGUAGES,
  PRIORITY_TRANSLATION_LANGUAGES,
} from '../../utils/translationLanguages.js';

export function MessageTranslatePanel({ state, isOwnBubble = false }) {
  const {
    pickerOpen,
    setPickerOpen,
    openPicker,
    translatingLang,
    translation,
    error,
    selectLanguage,
    clearTranslation,
  } = state;

  if (!pickerOpen && !translatingLang && !translation && !error) {
    return null;
  }

  const surfaceClass = isOwnBubble
    ? 'border-white/25 bg-white/15 text-white'
    : 'border-slate-200 bg-slate-50 text-slate-800';

  const mutedTextClass = isOwnBubble ? 'text-blue-100' : 'text-slate-500';

  const priorityBtnClass = isOwnBubble
    ? 'border-white/30 bg-white/15 text-white hover:bg-white/25'
    : 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100';

  const otherBtnClass = isOwnBubble
    ? 'border-white/20 bg-white/10 text-blue-50 hover:bg-white/20'
    : 'border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:text-blue-700';

  return (
    <div
      data-no-translate-click
      onClick={(e) => e.stopPropagation()}
      className={`mt-2 min-w-0 rounded-xl border p-2.5 text-xs ${surfaceClass}`}
    >
      {pickerOpen && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <Languages className="h-3.5 w-3.5 shrink-0" />
              Translate to language
            </span>
            <button
              type="button"
              onClick={() => setPickerOpen(false)}
              className={`rounded p-0.5 transition ${
                isOwnBubble ? 'hover:bg-white/20' : 'hover:bg-slate-200/70'
              }`}
              aria-label="Close language picker"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div>
            <p className={`mb-1 text-[10px] font-bold uppercase tracking-wider ${mutedTextClass}`}>
              Priority Languages
            </p>
            <div className="flex flex-wrap gap-1.5">
              {PRIORITY_TRANSLATION_LANGUAGES.map((lang) => (
                <button
                  key={lang.code}
                  type="button"
                  onClick={() => selectLanguage(lang)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${priorityBtnClass}`}
                >
                  <span>{lang.label}</span>
                  <span className="opacity-80">({lang.nativeLabel})</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className={`mb-1 text-[10px] font-bold uppercase tracking-wider ${mutedTextClass}`}>
              Other Indian &amp; Regional
            </p>
            <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto pr-0.5 custom-scrollbar">
              {OTHER_TRANSLATION_LANGUAGES.map((lang) => (
                <button
                  key={lang.code}
                  type="button"
                  onClick={() => selectLanguage(lang)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-medium transition ${otherBtnClass}`}
                >
                  <span>{lang.label}</span>
                  <span className="opacity-75">({lang.nativeLabel})</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {translatingLang && (
        <div className="flex items-center gap-2 py-0.5">
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
          <span>Translating to {translatingLang.label}...</span>
        </div>
      )}

      {error && (
        <div className="flex items-center justify-between gap-2 text-rose-200 sm:text-current">
          <span className={isOwnBubble ? 'text-rose-100' : 'text-rose-600'}>{error}</span>
          <button
            type="button"
            onClick={openPicker}
            className="shrink-0 font-semibold underline"
          >
            Try another
          </button>
        </div>
      )}

      {!translatingLang && translation && (
        <div className={pickerOpen ? 'mt-2 border-t border-current/15 pt-2' : ''}>
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <span className={`inline-flex items-center gap-1 text-[10.5px] font-semibold ${mutedTextClass}`}>
              <Languages className="h-3 w-3 shrink-0" />
              {translation.targetLabel} ({translation.nativeLabel})
            </span>
            <div className="flex items-center gap-2 text-[10.5px]">
              <button
                type="button"
                onClick={openPicker}
                className="font-medium underline opacity-90 hover:opacity-100"
              >
                Change
              </button>
              <button
                type="button"
                onClick={clearTranslation}
                className="font-medium underline opacity-80 hover:opacity-100"
              >
                Hide
              </button>
            </div>
          </div>
          <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed [overflow-wrap:anywhere]">
            {translation.translatedText}
          </p>
        </div>
      )}
    </div>
  );
}
