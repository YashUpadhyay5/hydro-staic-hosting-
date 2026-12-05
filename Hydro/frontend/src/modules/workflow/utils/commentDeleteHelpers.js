/**
 * Extracts the raw backend comment UUID from a merged TaskChatTimeline comment item,
 * returning null for read-only system/approval/revision entries that cannot be deleted.
 */
export function resolveDeletableCommentId(comment) {
  if (!comment || comment.kind === 'revision' || comment.kind === 'approval') {
    return null;
  }
  if (comment.rawId) {
    return String(comment.rawId);
  }
  const id = String(comment.id || '');
  if (id.startsWith('comment-')) {
    return id.slice('comment-'.length) || null;
  }
  if (id.startsWith('approval-') || !id) {
    return null;
  }
  return id;
}

/**
 * Checks whether the current employee owns the task comment item (and therefore sees Delete for Everyone).
 */
export function isOwnTaskComment(comment, currentEmployeeId) {
  if (!comment || !currentEmployeeId || comment.kind === 'revision' || comment.kind === 'approval') {
    return false;
  }
  return comment.author?.id === currentEmployeeId || comment.authorEmployeeId === currentEmployeeId;
}
