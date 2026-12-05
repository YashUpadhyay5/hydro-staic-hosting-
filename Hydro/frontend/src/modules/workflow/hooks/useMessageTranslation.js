import { useState } from 'react';
import { extractApiError } from '../services/apiClient.js';
import { messageApi } from '../services/messageApi.js';

export function useMessageTranslation(sourceText) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [translatingLang, setTranslatingLang] = useState(null);
  const [translation, setTranslation] = useState(null);
  const [error, setError] = useState('');

  const canTranslate = Boolean(String(sourceText || '').trim());

  const togglePicker = () => {
    if (!canTranslate) return;
    setError('');
    setPickerOpen((prev) => !prev);
  };

  const openPicker = () => {
    if (!canTranslate) return;
    setError('');
    setPickerOpen(true);
  };

  const selectLanguage = async (lang) => {
    if (!canTranslate || !lang?.code) return;
    setPickerOpen(false);
    setError('');
    setTranslatingLang(lang);
    try {
      const data = await messageApi.translateMessage({
        text: String(sourceText).trim(),
        targetLanguage: lang.code,
      });
      setTranslation(data);
    } catch (err) {
      setError(extractApiError(err, `Could not translate to ${lang.label}`));
    } finally {
      setTranslatingLang(null);
    }
  };

  const clearTranslation = () => {
    setTranslation(null);
    setError('');
    setPickerOpen(false);
  };

  return {
    canTranslate,
    pickerOpen,
    setPickerOpen,
    togglePicker,
    openPicker,
    translatingLang,
    translation,
    error,
    selectLanguage,
    clearTranslation,
  };
}
