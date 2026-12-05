import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isOwnTaskComment,
  resolveDeletableCommentId,
} from '../src/modules/workflow/utils/commentDeleteHelpers.js';

test('resolveDeletableCommentId unwraps prefixed mergeTaskComments IDs to raw UUIDs', () => {
  const uuid = '4d261d3a-9d13-4e28-89ec-1d2c7df79eb7';
  assert.equal(
    resolveDeletableCommentId({ id: `comment-${uuid}`, rawId: uuid, kind: 'comment' }),
    uuid
  );
  assert.equal(
    resolveDeletableCommentId({ id: `comment-${uuid}`, kind: 'comment' }),
    uuid
  );
});

test('resolveDeletableCommentId rejects revision notes and merged approval entries', () => {
  assert.equal(
    resolveDeletableCommentId({ id: 'approval-123', rawId: '123', kind: 'approval' }),
    null
  );
  assert.equal(
    resolveDeletableCommentId({ id: 'comment-123', rawId: '123', kind: 'revision' }),
    null
  );
  assert.equal(resolveDeletableCommentId(null), null);
});

test('isOwnTaskComment identifies ownership via author.id or authorEmployeeId cleanly', () => {
  assert.equal(
    isOwnTaskComment({ kind: 'comment', author: { id: 'emp-1' } }, 'emp-1'),
    true
  );
  assert.equal(
    isOwnTaskComment({ kind: 'comment', authorEmployeeId: 'emp-1' }, 'emp-1'),
    true
  );
  assert.equal(
    isOwnTaskComment({ kind: 'comment', author: { id: 'emp-2' } }, 'emp-1'),
    false
  );
  assert.equal(
    isOwnTaskComment({ kind: 'revision', author: { id: 'emp-1' } }, 'emp-1'),
    false
  );
});
