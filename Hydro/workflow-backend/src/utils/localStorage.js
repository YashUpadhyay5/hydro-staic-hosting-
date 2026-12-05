import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';

export function resolveLocalFilePath(storageKey) {
  const baseDir = path.resolve(env.LOCAL_STORAGE_DIR);
  const normalizedKey = String(storageKey || '').replace(/^\/+/, '').replace(/\.\./g, '');
  const resolved = path.resolve(baseDir, normalizedKey);
  if (resolved !== baseDir && !resolved.startsWith(baseDir + path.sep)) {
    throw new Error('Invalid local storage key');
  }
  return resolved;
}

export async function writeLocalFile(storageKey, buffer) {
  const fullPath = resolveLocalFilePath(storageKey);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, buffer);
  return fullPath;
}

export async function readLocalFile(storageKey) {
  const fullPath = resolveLocalFilePath(storageKey);
  return fs.readFile(fullPath);
}

export async function deleteLocalFile(storageKey) {
  const fullPath = resolveLocalFilePath(storageKey);
  await fs.unlink(fullPath).catch(() => {});
}
