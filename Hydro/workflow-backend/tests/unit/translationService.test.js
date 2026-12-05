import { describe, expect, it } from 'vitest';
import {
  SUPPORTED_TRANSLATION_LANGUAGES,
  translateMessageText,
} from '../../src/modules/messages/translation.service.js';

describe('Message translation service & Indian language priority', () => {
  it('lists Tamil, Telugu, Hindi, and Punjabi at the top in exact priority order', () => {
    expect(SUPPORTED_TRANSLATION_LANGUAGES.slice(0, 4).map((l) => l.code)).toEqual([
      'ta',
      'te',
      'hi',
      'pa',
    ]);
    expect(SUPPORTED_TRANSLATION_LANGUAGES.slice(0, 4).every((l) => l.priority)).toBe(true);
    expect(SUPPORTED_TRANSLATION_LANGUAGES.length).toBeGreaterThan(4);
  });

  it('rejects unsupported language codes cleanly', async () => {
    await expect(
      translateMessageText({ text: 'Hello', targetLanguage: 'xx' }, { bypassCache: true })
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'UNSUPPORTED_TRANSLATION_LANGUAGE',
    });
  });

  it('parses GTX response and falls back to MyMemory when primary provider fails', async () => {
    const mockFetchGtx = async () => ({
      ok: true,
      async json() {
        return [[['நன்றி நண்பரே', 'Thank you friend']], null, 'en'];
      },
    });
    const gtxRes = await translateMessageText(
      { text: 'Thank you friend', targetLanguage: 'ta' },
      { fetchImpl: mockFetchGtx, bypassCache: true }
    );
    expect(gtxRes.translatedText).toBe('நன்றி நண்பரே');
    expect(gtxRes.targetLabel).toBe('Tamil');

    const mockFallbackFetch = async (url) => {
      if (url.includes('translate.googleapis.com')) {
        return { ok: false, status: 503 };
      }
      return {
        ok: true,
        async json() {
          return {
            responseStatus: 200,
            responseData: { translatedText: 'धन्यवाद दोस्त' },
          };
        },
      };
    };
    const fallbackRes = await translateMessageText(
      { text: 'Thank you friend', targetLanguage: 'hi' },
      { fetchImpl: mockFallbackFetch, bypassCache: true }
    );
    expect(fallbackRes.translatedText).toBe('धन्यवाद दोस्त');
    expect(fallbackRes.targetLabel).toBe('Hindi');
  });
});
