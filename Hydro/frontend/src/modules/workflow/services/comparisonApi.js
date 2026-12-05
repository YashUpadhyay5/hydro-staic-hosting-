import { apiClient } from './apiClient.js';

export const comparisonApi = {
  async listTaskComparisons(taskId, params = {}) {
    const res = await apiClient.get(`/tasks/${taskId}/comparisons`, { params });
    return res.data;
  },

  async getComparison(taskId, comparisonId) {
    const res = await apiClient.get(`/tasks/${taskId}/comparisons/${comparisonId}`);
    return res.data.data;
  },

  async triggerComparison(taskId, payload) {
    const res = await apiClient.post(`/tasks/${taskId}/comparisons`, payload);
    return res.data.data;
  },

  async getArtifactDownloadUrl(taskId, comparisonId, artifactId) {
    const res = await apiClient.get(
      `/tasks/${taskId}/comparisons/${comparisonId}/artifacts/${artifactId}/download`
    );
    return res.data.data;
  },
};
