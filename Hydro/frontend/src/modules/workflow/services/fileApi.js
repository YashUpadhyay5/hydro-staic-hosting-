import { apiClient } from './apiClient.js';
import { computeFileSha256Hex } from './requirementApi.js';

export const fileApi = {
  async listOrganizationFiles(params = {}) {
    const res = await apiClient.get('/files', { params });
    return res.data;
  },

  async listTaskFiles(taskId, params = {}) {
    const res = await apiClient.get(`/tasks/${taskId}/files`, { params });
    return res.data;
  },

  async listFileVersions(taskId, fileId) {
    const res = await apiClient.get(`/tasks/${taskId}/files/${fileId}/versions`);
    return res.data.data;
  },

  async uploadTaskFileVersion(
    taskId,
    {
      file,
      taskFileId,
      title,
      category = 'employee_working',
      changeDescription,
      sourceFolderPath = null,
      designateAsReference = false,
      mentionEmployeeIds = [],
    }
  ) {
    const mimeType = file.type || 'application/octet-stream';
    const sha256 = await computeFileSha256Hex(file);

    const initRes = await apiClient.post(`/tasks/${taskId}/files/initiate-upload`, {
      taskFileId: taskFileId || undefined,
      title: taskFileId ? undefined : title,
      category: taskFileId ? undefined : category,
      filename: file.name,
      mimeType,
      fileSize: file.size,
    });
    const { uploadUrl, storageKey } = initRes.data.data;

    const putRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': mimeType },
      body: file,
    });
    if (!putRes.ok) {
      throw new Error(`Object storage upload failed (${putRes.status})`);
    }

    const confirmRes = await apiClient.post(`/tasks/${taskId}/files/confirm-upload`, {
      taskFileId: taskFileId || undefined,
      title: taskFileId ? undefined : title,
      category: taskFileId ? undefined : category,
      storageKey,
      filename: file.name,
      mimeType,
      expectedSha256: sha256,
      changeDescription: changeDescription || null,
      sourceFolderPath: sourceFolderPath || file.webkitRelativePath || null,
      designateAsReference,
      ...(mentionEmployeeIds?.length ? { mentionEmployeeIds } : {}),
    });

    return confirmRes.data.data;
  },

  async uploadWorkingBatch(
    taskId,
    {
      files,
      existingTaskFiles = [],
      fallbackTitle,
      changeDescription,
      designateAsReference = false,
      mentionEmployeeIds = [],
    }
  ) {
    const workingFiles = existingTaskFiles.filter((tf) => tf.category !== 'manager_reference');
    const primaryWorking = workingFiles[0] || null;
    const isSingle = files.length === 1;
    const uploadedResults = [];

    for (const file of files) {
      const relativePath = file.webkitRelativePath ? file.webkitRelativePath.replace(/\\/g, '/') : null;
      const matchedFile =
        workingFiles.find(
          (tf) =>
            (relativePath && tf.title === relativePath) ||
            tf.title === file.name ||
            tf.versions?.[0]?.originalFilename === file.name
        ) || (isSingle ? primaryWorking : null);

      const res = await this.uploadTaskFileVersion(taskId, {
        file,
        taskFileId: matchedFile?.id,
        title: matchedFile ? undefined : relativePath || (isSingle && fallbackTitle ? fallbackTitle : file.name),
        category: matchedFile ? undefined : 'employee_working',
        changeDescription: changeDescription || `Uploaded ${relativePath || file.name}`,
        sourceFolderPath: relativePath,
        designateAsReference,
        mentionEmployeeIds,
      });

      uploadedResults.push(res);
    }

    return uploadedResults;
  },

  async designateReference(taskId, fileId, versionId) {
    const res = await apiClient.post(`/tasks/${taskId}/files/${fileId}/reference`, {
      versionId,
    });
    return res.data.data;
  },

  async getVersionDownloadUrl(taskId, fileId, versionId) {
    const res = await apiClient.get(
      `/tasks/${taskId}/files/${fileId}/versions/${versionId}/download`
    );
    return res.data.data;
  },
};
