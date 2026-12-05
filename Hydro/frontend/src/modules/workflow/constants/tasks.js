export const TASK_STATUS_META = {
  assigned: { label: 'Assigned', variant: 'neutral' },
  accepted: { label: 'Accepted', variant: 'neutral' },
  in_progress: { label: 'In Progress', variant: 'warning' },
  blocked: { label: 'Blocked', variant: 'danger' },
  submitted: { label: 'Submitted', variant: 'warning' },
  under_review: { label: 'Under Review', variant: 'warning' },
  revision_requested: { label: 'Revision Requested', variant: 'danger' },
  completed: { label: 'Completed', variant: 'success' },
  cancelled: { label: 'Cancelled', variant: 'neutral' },
};

export const TASK_PRIORITY_META = {
  low: { label: 'Low', variant: 'neutral' },
  medium: { label: 'Medium', variant: 'neutral' },
  high: { label: 'High', variant: 'warning' },
  urgent: { label: 'Urgent', variant: 'danger' },
};

export const REQUIREMENT_STATUS_BADGES = {
  pending: { label: 'Pending', variant: 'warning' },
  accepted: { label: 'Accepted', variant: 'neutral' },
  clarification_requested: { label: 'Clarification Requested', variant: 'warning' },
  rejected: { label: 'Rejected', variant: 'danger' },
  fulfilled: { label: 'Fulfilled', variant: 'success' },
  cancelled: { label: 'Cancelled', variant: 'neutral' },
};

export const FILE_CATEGORY_META = {
  manager_reference: { label: 'Manager Reference', variant: 'warning' },
  employee_working: { label: 'Employee Working', variant: 'neutral' },
  supporting: { label: 'Supporting Document', variant: 'neutral' },
  final_submission: { label: 'Final Submission', variant: 'success' },
};

export const FILE_SCAN_STATUS_BADGES = {
  pending: { label: 'Scanning', variant: 'warning' },
  clean: { label: 'Clean', variant: 'success' },
  infected: { label: 'Quarantined', variant: 'danger' },
  failed: { label: 'Scan Failed', variant: 'danger' },
};

export const COMPARISON_TYPE_META = {
  reference_vs_latest: { label: 'Reference Comparison', variant: 'warning' },
  previous_vs_latest: { label: 'Previous Version Comparison', variant: 'neutral' },
  custom: { label: 'Manual Comparison', variant: 'neutral' },
};

export const COMPARISON_STATUS_BADGES = {
  queued: { label: 'Queued', variant: 'warning' },
  processing: { label: 'Processing', variant: 'warning' },
  completed: { label: 'Completed', variant: 'success' },
  failed: { label: 'Failed', variant: 'danger' },
};

export const TIME_ENTRY_STATUS_BADGES = {
  running: { label: 'Running', variant: 'warning' },
  stopped: { label: 'Logged', variant: 'success' },
  corrected: { label: 'Corrected', variant: 'neutral' },
};
