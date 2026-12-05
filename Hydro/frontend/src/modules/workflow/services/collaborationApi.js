import { apiClient } from './apiClient.js';

export const collaborationApi = {
  async listComments(taskId, params = {}) {
    const res = await apiClient.get(`/tasks/${taskId}/comments`, { params });
    return res.data;
  },

  async createComment(taskId, payload) {
    const res = await apiClient.post(`/tasks/${taskId}/comments`, payload);
    return res.data.data;
  },

  async updateComment(taskId, commentId, body) {
    const res = await apiClient.patch(`/tasks/${taskId}/comments/${commentId}`, { body });
    return res.data.data;
  },

  async deleteComment(taskId, commentId, scope = 'everyone') {
    const res = await apiClient.delete(`/tasks/${taskId}/comments/${commentId}`, {
      params: { scope },
    });
    return res.data.data;
  },

  async listActivities(taskId, params = {}) {
    const res = await apiClient.get(`/tasks/${taskId}/activities`, { params });
    return res.data;
  },

  async listNotifications(params = {}) {
    const res = await apiClient.get('/notifications', { params });
    return res.data;
  },

  async markNotificationRead(notificationId) {
    const res = await apiClient.patch(`/notifications/${notificationId}/read`);
    return res.data.data;
  },

  async markAllNotificationsRead() {
    const res = await apiClient.post('/notifications/read-all');
    return res.data.data;
  },

  async getNotificationPreferences() {
    const res = await apiClient.get('/notifications/preferences');
    return res.data.data;
  },

  async updateNotificationPreferences(payload) {
    const res = await apiClient.put('/notifications/preferences', payload);
    return res.data.data;
  },
};
