import { apiClient } from './apiClient.js';

export const roleApi = {
  async listPermissionCatalog() {
    const res = await apiClient.get('/roles/permissions');
    return res.data.data;
  },
  async listRoles() {
    const res = await apiClient.get('/roles');
    return res.data.data;
  },
  async createRole(payload) {
    const res = await apiClient.post('/roles', payload);
    return res.data.data;
  },
  async updateRole(roleId, payload) {
    const res = await apiClient.patch(`/roles/${roleId}`, payload);
    return res.data.data;
  },
  async deleteRole(roleId) {
    const res = await apiClient.delete(`/roles/${roleId}`);
    return res.data.data;
  },
};
