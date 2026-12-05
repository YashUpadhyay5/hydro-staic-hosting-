import { apiClient } from './apiClient.js';
import { computeFileSha256Hex } from '../utils/sha256.js';

export { computeFileSha256Hex };

export const requirementApi = {
  async listRequirements(params = {}) {
    const res = await apiClient.get('/requirements', { params });
    return res.data;
  },
  async getRequirement(requirementId) {
    const res = await apiClient.get(`/requirements/${requirementId}`);
    return res.data.data;
  },
  async createRequirement(taskId, payload) {
    const endpoint = taskId ? `/tasks/${taskId}/requirements` : '/requirements';
    const res = await apiClient.post(endpoint, payload);
    return res.data.data;
  },
  async respond(requirementId, payload) {
    const res = await apiClient.post(`/requirements/${requirementId}/respond`, payload);
    return res.data.data;
  },
  async fulfil(requirementId, message, mentionEmployeeIds = []) {
    const res = await apiClient.post(`/requirements/${requirementId}/fulfil`, {
      message,
      ...(mentionEmployeeIds?.length ? { mentionEmployeeIds } : {}),
    });
    return res.data.data;
  },
  async cancel(requirementId, reason) {
    const res = await apiClient.post(`/requirements/${requirementId}/cancel`, { reason });
    return res.data.data;
  },
  async uploadAttachment(requirementId, file) {
    const mimeType = file.type || 'application/octet-stream';
    const sha256 = await computeFileSha256Hex(file);

    const initRes = await apiClient.post(
      `/requirements/${requirementId}/attachments/initiate-upload`,
      {
        filename: file.name,
        mimeType,
        fileSize: file.size,
      }
    );
    const { uploadUrl, storageKey } = initRes.data.data;

    const putRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': mimeType },
      body: file,
    });
    if (!putRes.ok) {
      throw new Error(`Object storage upload failed (${putRes.status})`);
    }

    const confirmRes = await apiClient.post(
      `/requirements/${requirementId}/attachments/confirm-upload`,
      {
        storageKey,
        filename: file.name,
        mimeType,
        expectedSha256: sha256,
      }
    );
    return confirmRes.data.data;
  },
  async getAttachmentDownloadUrl(requirementId, attachmentId) {
    const res = await apiClient.get(
      `/requirements/${requirementId}/attachments/${attachmentId}/download`
    );
    return res.data.data;
  },
};
