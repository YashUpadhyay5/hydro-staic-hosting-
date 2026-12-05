import { apiClient } from './apiClient.js';

export const departmentApi = {
  async listDepartments(params = {}) {
    const res = await apiClient.get('/departments', { params });
    return res.data.data;
  },
  async createDepartment(payload) {
    const res = await apiClient.post('/departments', payload);
    return res.data.data;
  },
  async updateDepartment(departmentId, payload) {
    const res = await apiClient.patch(`/departments/${departmentId}`, payload);
    return res.data.data;
  },
  async deactivateDepartment(departmentId, hard = false) {
    const res = await apiClient.delete(`/departments/${departmentId}`, {
      params: hard ? { hard: 'true' } : {},
    });
    return res.data.data;
  },
};
