import { apiClient } from './apiClient.js';

export const organizationApi = {
  async createOrganization(payload) {
    const res = await apiClient.post('/organizations', payload);
    return res.data.data;
  },
  async getCurrentOrganization() {
    const res = await apiClient.get('/organizations/current');
    return res.data.data;
  },
  async updateCurrentOrganization(payload) {
    const res = await apiClient.patch('/organizations/current', payload);
    return res.data.data;
  },
  async getCurrentSettings() {
    const res = await apiClient.get('/organizations/current/settings');
    return res.data.data;
  },
  async updateCurrentSettings(payload) {
    const res = await apiClient.patch('/organizations/current/settings', payload);
    return res.data.data;
  },
};
