import { apiClient } from './apiClient.js';

export const timeTrackingApi = {
  async getTaskOverview(taskId, params = {}) {
    const res = await apiClient.get(`/tasks/${taskId}/time-entries`, { params });
    return res.data;
  },

  async getMyActiveTimers() {
    const res = await apiClient.get('/time-entries/active');
    return res.data.data;
  },

  async startTimer(taskId, payload = {}) {
    const res = await apiClient.post(`/tasks/${taskId}/time-entries/timer/start`, payload);
    return res.data.data;
  },

  async stopTimer(taskId, entryId, payload = {}) {
    const res = await apiClient.post(`/tasks/${taskId}/time-entries/${entryId}/stop`, payload);
    return res.data.data;
  },

  async logManualEntry(taskId, payload) {
    const res = await apiClient.post(`/tasks/${taskId}/time-entries/manual`, payload);
    return res.data.data;
  },

  async correctEntry(taskId, entryId, payload) {
    const res = await apiClient.patch(`/tasks/${taskId}/time-entries/${entryId}`, payload);
    return res.data.data;
  },

  async startWaitingPeriod(taskId, reason) {
    const res = await apiClient.post(`/tasks/${taskId}/time-entries/waiting-periods`, { reason });
    return res.data.data;
  },

  async endWaitingPeriod(taskId, waitingId) {
    const res = await apiClient.post(
      `/tasks/${taskId}/time-entries/waiting-periods/${waitingId}/end`,
      {}
    );
    return res.data.data;
  },
};
