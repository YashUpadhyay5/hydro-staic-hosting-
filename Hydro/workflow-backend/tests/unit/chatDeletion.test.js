import { describe, expect, it } from 'vitest';
import {
  appendDeletedForEmployeeId,
  isHiddenForEmployee,
  normalizeDeleteScope,
} from '../../src/utils/chatDeletion.js';

describe('Chat Delete for Me / Delete for Everyone helpers', () => {
  it('defaults delete scope to everyone unless scope === me', () => {
    expect(normalizeDeleteScope(undefined)).toBe('everyone');
    expect(normalizeDeleteScope('everyone')).toBe('everyone');
    expect(normalizeDeleteScope('me')).toBe('me');
    expect(normalizeDeleteScope('other')).toBe('everyone');
  });

  it('tracks hidden employee IDs without duplicates and leaves others unaffected', () => {
    const initial = [];
    const afterEmpA = appendDeletedForEmployeeId(initial, 'emp-a');
    expect(afterEmpA).toEqual(['emp-a']);
    expect(appendDeletedForEmployeeId(afterEmpA, 'emp-a')).toEqual(['emp-a']);

    const afterEmpB = appendDeletedForEmployeeId(afterEmpA, 'emp-b');
    expect(afterEmpB).toEqual(['emp-a', 'emp-b']);

    const msg = { id: 'm1', deleted_for_employee_ids: afterEmpB };
    expect(isHiddenForEmployee(msg, 'emp-a')).toBe(true);
    expect(isHiddenForEmployee(msg, 'emp-b')).toBe(true);
    expect(isHiddenForEmployee(msg, 'emp-c')).toBe(false);
  });
});
