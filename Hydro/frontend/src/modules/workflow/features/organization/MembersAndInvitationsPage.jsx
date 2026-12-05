import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MailPlus, RefreshCw, Trash2, Users } from 'lucide-react';
import { useState } from 'react';
import { Alert } from '../../components/common/Alert.jsx';
import { Button } from '../../components/common/Button.jsx';
import { Card } from '../../components/common/Card.jsx';
import { EmptyState } from '../../components/common/EmptyState.jsx';
import { LoadingSpinner } from '../../components/common/LoadingSpinner.jsx';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { FormField } from '../../components/forms/FormField.jsx';
import { ADMIN_ROLES, ROLE_LABELS } from '../../constants/roles.js';
import { useAuth } from '../../hooks/useAuth.js';
import { extractApiError } from '../../services/apiClient.js';
import { departmentApi } from '../../services/departmentApi.js';
import { employeeApi } from '../../services/employeeApi.js';
import { membershipApi } from '../../services/membershipApi.js';

export function MembersAndInvitationsPage() {
  const { activeOrganization } = useAuth();
  const queryClient = useQueryClient();
  const isAdmin = ADMIN_ROLES.includes(activeOrganization?.role);
  const orgId = activeOrganization?.organizationId;

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('employee');
  const [inviteDesignation, setInviteDesignation] = useState('');
  const [inviteDepartmentId, setInviteDepartmentId] = useState('');
  const [inviteManagerId, setInviteManagerId] = useState('');
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const departmentsQuery = useQuery({
    queryKey: ['departments', orgId, 'flat'],
    queryFn: () => departmentApi.listDepartments({ tree: 'false' }),
    enabled: isAdmin,
  });

  const employeesQuery = useQuery({
    queryKey: ['employees', orgId, 'selector'],
    queryFn: () => employeeApi.listEmployees({ limit: 100 }),
    enabled: isAdmin,
  });

  const membersQuery = useQuery({
    queryKey: ['memberships', orgId],
    queryFn: () => membershipApi.listMembers({ limit: 50 }),
  });

  const invitesQuery = useQuery({
    queryKey: ['invitations', orgId],
    queryFn: () => membershipApi.listInvitations({ limit: 50 }),
    enabled: isAdmin,
  });

  const inviteMutation = useMutation({
    mutationFn: membershipApi.createInvitation,
    onSuccess: async () => {
      setFeedback({ type: 'success', text: 'Invitation sent (view email in Mailpit on port 8025).' });
      setInviteEmail('');
      setInviteDesignation('');
      setInviteDepartmentId('');
      setInviteManagerId('');
      await queryClient.invalidateQueries({ queryKey: ['invitations', orgId] });
    },
    onError: (err) => {
      setFeedback({ type: 'error', text: extractApiError(err, 'Failed to send invitation') });
    },
  });

  const updateMemberMutation = useMutation({
    mutationFn: ({ memberId, payload }) => membershipApi.updateMember(memberId, payload),
    onSuccess: async () => {
      setFeedback({ type: 'success', text: 'Member role updated.' });
      await queryClient.invalidateQueries({ queryKey: ['memberships', orgId] });
    },
    onError: (err) => {
      setFeedback({ type: 'error', text: extractApiError(err, 'Unable to update member') });
    },
  });

  const resendInviteMutation = useMutation({
    mutationFn: membershipApi.resendInvitation,
    onSuccess: () => setFeedback({ type: 'success', text: 'Invitation email re-sent.' }),
    onError: (err) => setFeedback({ type: 'error', text: extractApiError(err) }),
  });

  const revokeInviteMutation = useMutation({
    mutationFn: membershipApi.revokeInvitation,
    onSuccess: async () => {
      setFeedback({ type: 'success', text: 'Invitation revoked.' });
      await queryClient.invalidateQueries({ queryKey: ['invitations', orgId] });
    },
    onError: (err) => setFeedback({ type: 'error', text: extractApiError(err) }),
  });

  const members = membersQuery.data?.data || [];
  const invitations = invitesQuery.data?.data || [];

  return (
    <div className="space-y-6">
      {feedback.text && (
        <Alert variant={feedback.type === 'error' ? 'error' : 'success'}>{feedback.text}</Alert>
      )}

      {isAdmin && (
        <Card title="Invite Team Member" subtitle="Send a secure single-use invitation link to join this organization.">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              inviteMutation.mutate({
                email: inviteEmail,
                role: inviteRole,
                designation: inviteDesignation || undefined,
                departmentId: inviteDepartmentId || undefined,
                managerId: inviteManagerId || undefined,
              });
            }}
            className="grid gap-4 sm:grid-cols-3"
          >
            <FormField label="Email Address" name="invite-email" required>
              <input
                id="invite-email"
                type="email"
                required
                placeholder="colleague@company.com"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </FormField>

            <FormField label="Role" name="invite-role">
              <select
                id="invite-role"
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {Object.entries(ROLE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label="Designation" name="invite-designation">
              <input
                id="invite-designation"
                type="text"
                placeholder="e.g. Senior Analyst"
                value={inviteDesignation}
                onChange={(e) => setInviteDesignation(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </FormField>

            <FormField label="Department" name="invite-department">
              <select
                id="invite-department"
                value={inviteDepartmentId}
                onChange={(e) => setInviteDepartmentId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Unassigned</option>
                {(departmentsQuery.data || []).map((dept) => (
                  <option key={dept.id} value={dept.id}>
                    {dept.name}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label="Reporting Manager" name="invite-manager">
              <select
                id="invite-manager"
                value={inviteManagerId}
                onChange={(e) => setInviteManagerId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Unassigned</option>
                {(employeesQuery.data?.data || []).map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.user?.name} ({emp.employeeCode})
                  </option>
                ))}
              </select>
            </FormField>

            <div className="flex items-end">
              <Button type="submit" loading={inviteMutation.isPending} className="w-full">
                <MailPlus className="h-4 w-4" />
                Send Invite
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Card title="Organization Members" subtitle="Active and suspended memberships inside this tenant.">
        {membersQuery.isLoading ? (
          <LoadingSpinner label="Loading organization members..." />
        ) : membersQuery.isError ? (
          <Alert variant="error">{extractApiError(membersQuery.error)}</Alert>
        ) : members.length === 0 ? (
          <EmptyState icon={Users} title="No members found" />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead>
                <tr className="text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th className="py-3 pr-4">Member</th>
                  <th className="py-3 pr-4">Role</th>
                  <th className="py-3 pr-4">Status</th>
                  {isAdmin && <th className="py-3 text-right">Manage</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {members.map((m) => (
                  <tr key={m.id}>
                    <td className="py-3 pr-4">
                      <p className="font-medium text-slate-900">{m.user?.name}</p>
                      <p className="text-xs text-slate-500">{m.user?.email}</p>
                    </td>
                    <td className="py-3 pr-4 text-slate-700">{ROLE_LABELS[m.role] || m.role}</td>
                    <td className="py-3 pr-4">
                      <StatusBadge
                        label={m.status}
                        variant={m.status === 'active' ? 'success' : 'warning'}
                      />
                    </td>
                    {isAdmin && (
                      <td className="py-3 text-right">
                        <select
                          aria-label={`Change role for ${m.user?.name}`}
                          value={m.role}
                          onChange={(e) =>
                            updateMemberMutation.mutate({
                              memberId: m.id,
                              payload: { role: e.target.value },
                            })
                          }
                          className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs"
                        >
                          {Object.entries(ROLE_LABELS).map(([val, lbl]) => (
                            <option key={val} value={val}>
                              {lbl}
                            </option>
                          ))}
                        </select>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {isAdmin && (
        <Card title="Invitations" subtitle="Track pending, accepted, and revoked organization invitations.">
          {invitesQuery.isLoading ? (
            <LoadingSpinner label="Loading invitations..." />
          ) : invitations.length === 0 ? (
            <EmptyState icon={MailPlus} title="No invitations sent yet" description="Use the form above to invite employees." />
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead>
                  <tr className="text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <th className="py-3 pr-4">Email</th>
                    <th className="py-3 pr-4">Role</th>
                    <th className="py-3 pr-4">Status</th>
                    <th className="py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {invitations.map((inv) => (
                    <tr key={inv.id}>
                      <td className="py-3 pr-4 font-medium text-slate-900">{inv.email}</td>
                      <td className="py-3 pr-4 text-slate-700">{ROLE_LABELS[inv.role] || inv.role}</td>
                      <td className="py-3 pr-4">
                        <StatusBadge
                          label={inv.status}
                          variant={
                            inv.status === 'accepted'
                              ? 'success'
                              : inv.status === 'pending'
                                ? 'warning'
                                : 'neutral'
                          }
                        />
                      </td>
                      <td className="py-3 text-right">
                        {inv.status === 'pending' && (
                          <div className="inline-flex gap-2">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => resendInviteMutation.mutate(inv.id)}
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              Resend
                            </Button>
                            <Button
                              variant="danger"
                              size="sm"
                              onClick={() => revokeInviteMutation.mutate(inv.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Revoke
                            </Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
