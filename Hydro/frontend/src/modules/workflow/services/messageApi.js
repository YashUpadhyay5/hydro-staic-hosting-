import { apiClient } from './apiClient.js';
import { computeFileSha256Hex } from './requirementApi.js';

export const messageApi = {
  async listConversations() {
    const res = await apiClient.get('/messages/conversations');
    return res.data.data;
  },

  async listMessages(params) {
    const res = await apiClient.get('/messages', { params });
    return res.data;
  },

  async sendMessage(payload) {
    const res = await apiClient.post('/messages', payload);
    return res.data.data;
  },

  async markRead(payload) {
    const res = await apiClient.post('/messages/read', payload);
    return res.data.data;
  },

  async deleteMessage(messageId, scope = 'everyone') {
    const res = await apiClient.delete(`/messages/${messageId}`, {
      params: { scope },
    });
    return res.data.data;
  },

  async uploadAttachment(file) {
    const mimeType = file.type || 'application/octet-stream';
    const expectedSha256 = await computeFileSha256Hex(file);

    const initRes = await apiClient.post('/messages/attachments/initiate-upload', {
      filename: file.name,
      mimeType,
      fileSize: file.size,
    });
    const { storageKey, uploadUrl } = initRes.data.data;

    const putRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': mimeType },
      body: file,
    });
    if (!putRes.ok) {
      throw new Error(`Upload failed (${putRes.status})`);
    }

    return {
      attachmentKey: storageKey,
      attachmentName: file.name,
      attachmentMime: mimeType,
      expectedSha256,
    };
  },

  async getAttachmentDownloadUrl(messageId) {
    const res = await apiClient.get(`/messages/${messageId}/attachment/download`);
    return res.data.data;
  },

  async translateMessage({ text, targetLanguage, sourceLanguage = 'auto' }) {
    const res = await apiClient.post('/messages/translate', {
      text,
      targetLanguage,
      sourceLanguage,
    });
    return res.data.data;
  },
};
