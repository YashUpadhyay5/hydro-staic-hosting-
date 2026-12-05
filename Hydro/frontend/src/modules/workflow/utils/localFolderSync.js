const DB_NAME = 'opsflow-local-sync';
const STORE_NAME = 'directory-handles';

const BLOCKED_EXTS = new Set([
  '.exe',
  '.dll',
  '.bat',
  '.cmd',
  '.sh',
  '.msi',
  '.scr',
  '.ps1',
  '.vbs',
  '.com',
  '.pif',
]);

const IGNORED_FILES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);

export function isLocalFolderPickerSupported() {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
}

function openSyncDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed opening IndexedDB'));
  });
}

export async function getSavedDirectoryHandle(orgId) {
  if (!orgId) return null;
  try {
    const db = await openSyncDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(orgId);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function saveDirectoryHandle(orgId, handle) {
  if (!orgId || !handle) return;
  try {
    const db = await openSyncDb();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(handle, orgId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore storage persistence failures in restricted contexts
  }
}

export async function clearSavedDirectoryHandle(orgId) {
  if (!orgId) return;
  try {
    const db = await openSyncDb();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(orgId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore cleanup errors
  }
}

export async function pickAndSaveDirectoryHandle(orgId) {
  if (!isLocalFolderPickerSupported()) {
    throw new Error(
      'Local folder mapping requires a Chromium browser (Chrome or Edge) in a top-level secure context.'
    );
  }
  const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
  await saveDirectoryHandle(orgId, handle);
  return handle;
}

function sanitizeSegment(name, fallback = 'General') {
  const withoutReserved = String(name || '').replace(/[<>:"/\\|?*]/g, '_');
  const clean = Array.from(withoutReserved, (ch) => (ch.charCodeAt(0) < 32 ? '_' : ch))
    .join('')
    .trim();
  return clean || fallback;
}

/**
 * Write a file into <MappedRoot>/<Department>/<TaskNumber>/<subpath?>/<filename> when permitted.
 */
export async function mirrorFileToMappedFolder(
  orgId,
  { departmentName, taskNumber, relativePath, file }
) {
  if (!orgId || !file || !isLocalFolderPickerSupported()) {
    return { mirrored: false };
  }

  const rootHandle = await getSavedDirectoryHandle(orgId);
  if (!rootHandle) {
    return { mirrored: false };
  }

  try {
    let perm = await rootHandle.queryPermission({ mode: 'readwrite' });
    if (perm !== 'granted') {
      perm = await rootHandle.requestPermission({ mode: 'readwrite' });
    }
    if (perm !== 'granted') {
      return { mirrored: false };
    }

    const segments = [
      sanitizeSegment(departmentName, 'General'),
      sanitizeSegment(taskNumber, 'Files'),
    ];

    if (relativePath) {
      const parts = String(relativePath)
        .replace(/\\/g, '/')
        .split('/')
        .filter(Boolean);
      for (const dirSeg of parts.slice(0, -1)) {
        segments.push(sanitizeSegment(dirSeg, 'Folder'));
      }
    }

    let currentDir = rootHandle;
    for (const seg of segments) {
      currentDir = await currentDir.getDirectoryHandle(seg, { create: true });
    }

    const fileHandle = await currentDir.getFileHandle(sanitizeSegment(file.name, 'file'), {
      create: true,
    });
    const writable = await fileHandle.createWritable();
    await writable.write(file);
    await writable.close();

    return {
      mirrored: true,
      displayPath: `${rootHandle.name}/${segments.join('/')}/${file.name}`,
    };
  } catch {
    return { mirrored: false };
  }
}

/**
 * Filter a FileList / File[] chosen from a folder picker, skipping OS metadata and blocked binaries.
 */
export function filterUploadableFolderFiles(fileList) {
  const files = Array.from(fileList || []);
  const accepted = [];
  const skipped = [];

  for (const file of files) {
    const lower = String(file.name || '').toLowerCase();
    const dotIdx = lower.lastIndexOf('.');
    const ext = dotIdx >= 0 ? lower.slice(dotIdx) : '';

    if (!file.size || IGNORED_FILES.has(lower) || BLOCKED_EXTS.has(ext)) {
      skipped.push(file.name);
      continue;
    }
    accepted.push(file);
  }

  return { accepted, skipped };
}
