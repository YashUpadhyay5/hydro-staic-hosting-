import { apiClient } from './apiClient.js';

export const analyticsApi = {
  async getManagerAnalytics(params = {}) {
    const res = await apiClient.get('/analytics/manager', { params });
    return res.data.data;
  },

  async getEmployeeProductivity(params = {}) {
    const res = await apiClient.get('/analytics/employee', { params });
    return res.data.data;
  },

  async listAuditLogs(params = {}) {
    const res = await apiClient.get('/analytics/audit-logs', { params });
    return res.data;
  },
};
