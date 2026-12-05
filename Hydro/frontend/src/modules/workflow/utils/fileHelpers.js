/**
 * Format raw byte count into human-readable units.
 */
export function formatBytes(bytes) {
  const num = Number(bytes);
  if (!Number.isFinite(num) || num <= 0) return '0 B';
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Format an ISO timestamp safely into a localized short date/time string.
 */
export function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/**
 * Format a due date safely into a concise date string.
 */
export function formatShortDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/**
 * Format an ISO calendar date string (YYYY-MM-DD) cleanly for dense table cells.
 */
export function formatDueDateIso(dueDate) {
  if (!dueDate) return '—';
  const date = new Date(dueDate);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toISOString().slice(0, 10);
}

/**
 * Extract normalized lowercase extension without dot.
 */
export function getFileExtension(filename = '') {
  const clean = String(filename || '').trim().toLowerCase();
  const idx = clean.lastIndexOf('.');
  return idx >= 0 ? clean.slice(idx + 1) : '';
}

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp']);
const TEXT_EXTS = new Set(['txt', 'md', 'json', 'log', 'xml', 'yml', 'yaml']);
const OFFICE_LABELS = {
  xlsx: 'Excel Workbook',
  xls: 'Excel 97-2003 Workbook',
  xlsm: 'Macro-Enabled Workbook',
  docx: 'Word Document',
  doc: 'Word 97-2003 Document',
  pptx: 'PowerPoint Presentation',
  ppt: 'PowerPoint 97-2003 Presentation',
};

/**
 * Classify a file version for inline modal preview handling.
 */
export function detectPreviewKind(filename = '', mimeType = '') {
  const ext = getFileExtension(filename);
  const mime = String(mimeType || '').toLowerCase();

  if (mime.startsWith('image/') || IMAGE_EXTS.has(ext)) {
    return { kind: 'image', label: ext ? ext.toUpperCase() : 'Image' };
  }
  if (mime === 'application/pdf' || ext === 'pdf') {
    return { kind: 'pdf', label: 'PDF Document' };
  }
  if (mime === 'text/csv' || ext === 'csv') {
    return { kind: 'csv', label: 'CSV Spreadsheet' };
  }
  if (mime.startsWith('text/') || mime === 'application/json' || TEXT_EXTS.has(ext)) {
    return { kind: 'text', label: ext === 'json' ? 'JSON Data' : 'Text Document' };
  }
  if (OFFICE_LABELS[ext]) {
    return { kind: 'office', label: OFFICE_LABELS[ext] };
  }
  return { kind: 'other', label: ext ? `${ext.toUpperCase()} File` : 'Binary File' };
}

/**
 * Parse CSV text into rows of cell strings, handling quoted fields and escaped quotes.
 */
export function parseCsvRows(text = '', maxRows = 150) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  const input = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      if (rows.length >= maxRows) {
        return { rows, truncated: i < input.length - 1 };
      }
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return { rows, truncated: false };
}

/**
 * Format employee display name from user/employee objects returned by API.
 */
export function formatPersonName(person) {
  if (!person) return 'Unassigned';
  if (person.name) return person.name;
  if (person.fullName) return person.fullName;
  const full = [person.firstName, person.lastName].filter(Boolean).join(' ').trim();
  return full || person.email || 'Team member';
}

/**
 * Check whether a task due date has passed while task is still open.
 */
export function isTaskOverdue(task) {
  if (!task?.dueDate) return false;
  if (task.status === 'completed' || task.status === 'cancelled') return false;
  const due = new Date(task.dueDate);
  if (Number.isNaN(due.getTime())) return false;
  return due.getTime() < Date.now();
}

/**
 * Check whether an open requirement has remained unresolved beyond the threshold hours (default 24h).
 */
export function isRequirementEscalated(reqItem, referenceNowMs = Date.now(), hours = 24) {
  if (!reqItem?.createdAt) return false;
  if (['fulfilled', 'rejected', 'cancelled'].includes(reqItem.status)) return false;
  const created = new Date(reqItem.createdAt).getTime();
  if (Number.isNaN(created)) return false;
  return referenceNowMs - created > hours * 60 * 60 * 1000;
}

/**
 * Format age of an open requirement cleanly (e.g. "28h" or "2d").
 */
export function formatRequirementAge(createdAt, referenceNowMs = Date.now()) {
  if (!createdAt) return '';
  const created = new Date(createdAt).getTime();
  if (Number.isNaN(created)) return '';
  const hours = Math.max(1, Math.floor((referenceNowMs - created) / (60 * 60 * 1000)));
  if (hours < 48) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

/**
 * Muted editorial pill classes for departments based on deterministic name hash.
 */
const DEPT_PILL_STYLES = [
  'bg-slate-100 text-slate-700 ring-slate-200',
  'bg-stone-100 text-stone-700 ring-stone-200',
  'bg-sky-50/70 text-sky-800 ring-sky-200/80',
  'bg-emerald-50/70 text-emerald-800 ring-emerald-200/80',
  'bg-amber-50/70 text-amber-800 ring-amber-200/80',
];

export function getDepartmentPillClass(deptName = '') {
  let hash = 0;
  for (let i = 0; i < deptName.length; i += 1) {
    hash = (hash * 31 + deptName.charCodeAt(i)) % DEPT_PILL_STYLES.length;
  }
  return DEPT_PILL_STYLES[Math.abs(hash) % DEPT_PILL_STYLES.length];
}

/**
 * Normalize a task summary latestFile payload into FilePreviewModal props.
 */
export function normalizeSummaryFileForPreview(latestFile) {
  if (!latestFile) return null;
  return {
    fileItem: {
      id: latestFile.taskFileId,
      title: latestFile.title || latestFile.originalFilename,
      category: latestFile.category,
    },
    version: {
      id: latestFile.versionId,
      versionNumber: latestFile.versionNumber,
      originalFilename: latestFile.originalFilename,
      mimeType: latestFile.mimeType,
      fileSize: latestFile.fileSize,
      scanStatus: latestFile.scanStatus,
      changeDescription: latestFile.changeDescription,
      uploadedAt: latestFile.uploadedAt,
      uploader: latestFile.uploadedByName ? { name: latestFile.uploadedByName } : null,
    },
  };
}
