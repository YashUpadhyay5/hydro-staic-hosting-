import { apiClient } from './apiClient.js';

export const taskApi = {
  async listTasks(params = {}) {
    const res = await apiClient.get('/tasks', { params });
    return res.data;
  },
  async getTask(taskId) {
    const res = await apiClient.get(`/tasks/${taskId}`);
    return res.data.data;
  },
  async createTask(payload) {
    const res = await apiClient.post('/tasks', payload);
    return res.data.data;
  },
  async updateTask(taskId, payload) {
    const res = await apiClient.patch(`/tasks/${taskId}`, payload);
    return res.data.data;
  },
  async assignTask(taskId, payload) {
    const res = await apiClient.post(`/tasks/${taskId}/assign`, payload);
    return res.data.data;
  },
  async runLifecycleAction(taskId, action, payload = {}) {
    const res = await apiClient.post(`/tasks/${taskId}/${action}`, payload);
    return res.data.data;
  },
  async replaceMilestones(taskId, milestones) {
    const res = await apiClient.put(`/tasks/${taskId}/milestones`, { milestones });
    return res.data.data;
  },
  async completeMilestone(taskId, milestoneId) {
    const res = await apiClient.post(`/tasks/${taskId}/milestones/${milestoneId}/complete`);
    return res.data.data;
  },
  async reopenMilestone(taskId, milestoneId) {
    const res = await apiClient.post(`/tasks/${taskId}/milestones/${milestoneId}/reopen`);
    return res.data.data;
  },
};
