import { describe, expect, it } from 'vitest';
import { assertCanReviewOrDecideTask } from '../../src/modules/tasks/tasks.service.js';

describe('Task review / approve / reject authorization', () => {
  const task = {
    id: 'task-1',
    created_by: 'emp-assigner',
    assigned_to: 'emp-worker',
  };

  it('allows the employee who assigned the task', () => {
    expect(() =>
      assertCanReviewOrDecideTask(task, {
        employeeId: 'emp-assigner',
        role: 'line_manager',
      })
    ).not.toThrow();
  });

  it('rejects another manager with 403 NOT_TASK_ASSIGNER', () => {
    expect(() =>
      assertCanReviewOrDecideTask(task, {
        employeeId: 'emp-other-manager',
        role: 'department_manager',
      })
    ).toThrowError(
      expect.objectContaining({
        statusCode: 403,
        code: 'NOT_TASK_ASSIGNER',
      })
    );
  });

  it('rejects even an organization_owner if someone else assigned the task', () => {
    expect(() =>
      assertCanReviewOrDecideTask(task, {
        employeeId: 'emp-owner',
        role: 'organization_owner',
      })
    ).toThrowError(
      expect.objectContaining({
        statusCode: 403,
        code: 'NOT_TASK_ASSIGNER',
      })
    );
  });

  it('rejects the assigned worker trying to review/approve their own task', () => {
    expect(() =>
      assertCanReviewOrDecideTask(task, {
        employeeId: 'emp-worker',
        role: 'employee',
      })
    ).toThrowError(
      expect.objectContaining({
        statusCode: 403,
        code: 'NOT_TASK_ASSIGNER',
      })
    );
  });

  it('rejects non-owner self-approval even if created_by === assigned_to', () => {
    const selfTask = {
      id: 'task-2',
      created_by: 'emp-mgr',
      assigned_to: 'emp-mgr',
    };

    expect(() =>
      assertCanReviewOrDecideTask(selfTask, {
        employeeId: 'emp-mgr',
        role: 'line_manager',
      })
    ).toThrowError(
      expect.objectContaining({
        statusCode: 403,
      })
    );
  });
});
