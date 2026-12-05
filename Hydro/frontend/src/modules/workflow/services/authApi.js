import { apiClient } from './apiClient.js';

export const authApi = {
  async ensureCsrfToken() {
    const res = await apiClient.get('/auth/csrf-token');
    return res.data.data;
  },
  async registerOrganization(payload) {
    const res = await apiClient.post('/auth/register-organization', payload);
    return res.data.data;
  },
  async verifyEmail(token) {
    const res = await apiClient.post('/auth/verify-email', { token });
    return res.data.data;
  },
  async resendVerification(email) {
    const res = await apiClient.post('/auth/resend-verification', { email });
    return res.data.data;
  },
  async login(payload) {
    const res = await apiClient.post('/auth/login', payload);
    return res.data.data;
  },
  async refresh() {
    const res = await apiClient.post('/auth/refresh');
    return res.data.data;
  },
  async logout() {
    const res = await apiClient.post('/auth/logout');
    return res.data.data;
  },
  async forgotPassword(email) {
    const res = await apiClient.post('/auth/forgot-password', { email });
    return res.data.data;
  },
  async resetPassword(payload) {
    const res = await apiClient.post('/auth/reset-password', payload);
    return res.data.data;
  },
  async getMe() {
    const res = await apiClient.get('/auth/me');
    return res.data.data;
  },
  async switchOrganization(organizationId) {
    const res = await apiClient.post('/auth/switch-organization', { organizationId });
    return res.data.data;
  },
  async listSessions() {
    const res = await apiClient.get('/auth/sessions');
    return res.data.data;
  },
  async revokeSession(sessionId) {
    const res = await apiClient.delete(`/auth/sessions/${sessionId}`);
    return res.data.data;
  },
};
