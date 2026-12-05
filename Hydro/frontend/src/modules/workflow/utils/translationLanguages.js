export const PRIORITY_TRANSLATION_LANGUAGES = Object.freeze([
  { code: 'ta', label: 'Tamil', nativeLabel: 'தமிழ்' },
  { code: 'te', label: 'Telugu', nativeLabel: 'తెలుగు' },
  { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी' },
  { code: 'pa', label: 'Punjabi', nativeLabel: 'ਪੰਜਾਬੀ' },
]);

export const OTHER_TRANSLATION_LANGUAGES = Object.freeze([
  { code: 'bn', label: 'Bengali', nativeLabel: 'বাংলা' },
  { code: 'mr', label: 'Marathi', nativeLabel: 'मराठी' },
  { code: 'gu', label: 'Gujarati', nativeLabel: 'ગુજરાતી' },
  { code: 'kn', label: 'Kannada', nativeLabel: 'ಕನ್ನಡ' },
  { code: 'ml', label: 'Malayalam', nativeLabel: 'മലയാളം' },
  { code: 'or', label: 'Odia', nativeLabel: 'ଓଡ଼ିଆ' },
  { code: 'as', label: 'Assamese', nativeLabel: 'অসমীয়া' },
  { code: 'ur', label: 'Urdu', nativeLabel: 'اردو' },
  { code: 'en', label: 'English', nativeLabel: 'English' },
]);

export const ALL_TRANSLATION_LANGUAGES = Object.freeze([
  ...PRIORITY_TRANSLATION_LANGUAGES,
  ...OTHER_TRANSLATION_LANGUAGES,
]);

/**
 * Ignores clicks on nested controls or active text selections so bubble-click
 * translation does not interfere with Reply, Download, Preview, or copy/paste.
 */
export function shouldHandleMessageBubbleClick(event) {
  if (typeof window !== 'undefined' && window.getSelection?.()?.toString().trim()) {
    return false;
  }
  const target = event?.target;
  if (target && typeof target.closest === 'function') {
    if (target.closest('button, a, input, textarea, select, label, [data-no-translate-click]')) {
      return false;
    }
  }
  return true;
}
