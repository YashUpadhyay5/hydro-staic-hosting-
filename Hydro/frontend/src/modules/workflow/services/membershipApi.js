import { apiClient } from './apiClient.js';

export const membershipApi = {
  async listMembers(params = {}) {
    const res = await apiClient.get('/memberships', { params });
    return res.data;
  },
  async updateMember(memberId, payload) {
    const res = await apiClient.patch(`/memberships/${memberId}`, payload);
    return res.data.data;
  },
  async listInvitations(params = {}) {
    const res = await apiClient.get('/memberships/invitations', { params });
    return res.data;
  },
  async createInvitation(payload) {
    const res = await apiClient.post('/memberships/invitations', payload);
    return res.data.data;
  },
  async resendInvitation(invitationId) {
    const res = await apiClient.post(`/memberships/invitations/${invitationId}/resend`);
    return res.data.data;
  },
  async revokeInvitation(invitationId) {
    const res = await apiClient.delete(`/memberships/invitations/${invitationId}`);
    return res.data.data;
  },
  async previewInvitation(token) {
    const res = await apiClient.get('/memberships/invitations/preview', { params: { token } });
    return res.data.data;
  },
  async acceptInvitation(payload) {
    const res = await apiClient.post('/memberships/invitations/accept', payload);
    return res.data.data;
  },
};
