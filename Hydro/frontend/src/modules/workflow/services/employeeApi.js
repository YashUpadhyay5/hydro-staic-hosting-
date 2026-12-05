import { apiClient } from './apiClient.js';

export const employeeApi = {
  async listEmployees(params = {}) {
    const res = await apiClient.get('/employees', { params });
    return res.data;
  },
  async listAssignableEmployees() {
    const res = await apiClient.get('/employees/assignable');
    return res.data.data;
  },
  async getHierarchy() {
    const res = await apiClient.get('/employees/hierarchy');
    return res.data.data;
  },
  async getMe() {
    const res = await apiClient.get('/employees/me');
    return res.data.data;
  },
  async updateEmployee(employeeId, payload) {
    const res = await apiClient.patch(`/employees/${employeeId}`, payload);
    return res.data.data;
  },
  async assignDepartment(employeeId, departmentId) {
    const res = await apiClient.patch(`/employees/${employeeId}/department`, { departmentId });
    return res.data.data;
  },
  async assignManager(employeeId, managerId) {
    const res = await apiClient.patch(`/employees/${employeeId}/manager`, { managerId });
    return res.data.data;
  },
  async assignRoles(employeeId, roleIds) {
    const res = await apiClient.put(`/employees/${employeeId}/roles`, { roleIds });
    return res.data.data;
  },
};
