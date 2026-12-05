import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALL_TRANSLATION_LANGUAGES,
  OTHER_TRANSLATION_LANGUAGES,
  PRIORITY_TRANSLATION_LANGUAGES,
  shouldHandleMessageBubbleClick,
} from '../src/modules/workflow/utils/translationLanguages.js';

test('Indian languages prioritize Tamil, Telugu, Hindi, and Punjabi at the top', () => {
  assert.deepEqual(
    PRIORITY_TRANSLATION_LANGUAGES.map((l) => l.code),
    ['ta', 'te', 'hi', 'pa']
  );
  assert.deepEqual(
    ALL_TRANSLATION_LANGUAGES.slice(0, 4).map((l) => l.label),
    ['Tamil', 'Telugu', 'Hindi', 'Punjabi']
  );
  assert.ok(OTHER_TRANSLATION_LANGUAGES.length >= 8);
});

test('shouldHandleMessageBubbleClick skips nested interactive controls cleanly', () => {
  assert.equal(
    shouldHandleMessageBubbleClick({
      target: {
        closest(selector) {
          return selector.includes('button') ? {} : null;
        },
      },
    }),
    false
  );
  assert.equal(
    shouldHandleMessageBubbleClick({
      target: {
        closest() {
          return null;
        },
      },
    }),
    true
  );
});
