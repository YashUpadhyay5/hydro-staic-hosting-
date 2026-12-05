import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, Plus, Shield, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Alert } from '../../components/common/Alert.jsx';
import { Button } from '../../components/common/Button.jsx';
import { Card } from '../../components/common/Card.jsx';
import { LoadingSpinner } from '../../components/common/LoadingSpinner.jsx';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { FormField } from '../../components/forms/FormField.jsx';
import { useOrganization } from '../../hooks/useOrganization.js';
import { extractApiError } from '../../services/apiClient.js';
import { roleApi } from '../../services/roleApi.js';

export function RolesAndPermissionsPage() {
  const { activeOrganization, hasPermission } = useOrganization();
  const orgId = activeOrganization?.organizationId;
  const canManage = hasPermission('role:manage');
  const queryClient = useQueryClient();

  const [selectedRole, setSelectedRole] = useState(null);
  const [showCreate, setShowCreate] = useState(false);
  const [formState, setFormState] = useState({ name: '', description: '', permissionCodes: [] });
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const rolesQuery = useQuery({
    queryKey: ['roles', orgId],
    queryFn: roleApi.listRoles,
  });

  const permissionsQuery = useQuery({
    queryKey: ['permissions-catalog'],
    queryFn: roleApi.listPermissionCatalog,
  });

  const createMutation = useMutation({
    mutationFn: roleApi.createRole,
    onSuccess: async () => {
      setFeedback({ type: 'success', text: 'Custom role created.' });
      setShowCreate(false);
      setFormState({ name: '', description: '', permissionCodes: [] });
      await queryClient.invalidateQueries({ queryKey: ['roles', orgId] });
    },
    onError: (err) => setFeedback({ type: 'error', text: extractApiError(err) }),
  });

  const updateMutation = useMutation({
    mutationFn: ({ roleId, payload }) => roleApi.updateRole(roleId, payload),
    onSuccess: async (updated) => {
      setFeedback({ type: 'success', text: `Permissions updated for ${updated.name}.` });
      setSelectedRole(updated);
      await queryClient.invalidateQueries({ queryKey: ['roles', orgId] });
      await queryClient.invalidateQueries({ queryKey: ['organization', orgId] });
    },
    onError: (err) => setFeedback({ type: 'error', text: extractApiError(err) }),
  });

  const deleteMutation = useMutation({
    mutationFn: roleApi.deleteRole,
    onSuccess: async () => {
      setFeedback({ type: 'success', text: 'Custom role deleted.' });
      setSelectedRole(null);
      await queryClient.invalidateQueries({ queryKey: ['roles', orgId] });
    },
    onError: (err) => setFeedback({ type: 'error', text: extractApiError(err) }),
  });

  if (rolesQuery.isLoading || permissionsQuery.isLoading) {
    return <LoadingSpinner label="Loading roles and permissions..." />;
  }

  const roles = rolesQuery.data || [];
  const catalog = permissionsQuery.data || [];
  const groupedPermissions = catalog.reduce((acc, p) => {
    if (!acc[p.resource]) acc[p.resource] = [];
    acc[p.resource].push(p);
    return acc;
  }, {});

  const activeRole = selectedRole
    ? roles.find((r) => r.id === selectedRole.id) || selectedRole
    : roles[0] || null;

  const togglePermissionOnActiveRole = (code) => {
    if (!canManage || !activeRole || activeRole.slug === 'organization_owner') return;
    const current = new Set(activeRole.permissions || []);
    if (current.has(code)) {
      current.delete(code);
    } else {
      current.add(code);
    }
    if (current.size === 0) return;
    updateMutation.mutate({
      roleId: activeRole.id,
      payload: { permissionCodes: [...current] },
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Roles & Permissions</h1>
          <p className="mt-1 text-sm text-slate-600">
            Configure granular organization permissions across default and custom roles.
          </p>
        </div>
        {canManage && (
          <Button size="sm" onClick={() => setShowCreate((v) => !v)}>
            <Plus className="h-4 w-4" />
            New Custom Role
          </Button>
        )}
      </div>

      {feedback.text && (
        <Alert variant={feedback.type === 'error' ? 'error' : 'success'}>{feedback.text}</Alert>
      )}

      {showCreate && canManage && (
        <Card title="Create Custom Role">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMutation.mutate(formState);
            }}
            className="space-y-4"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Role Name" name="role-name" required>
                <input
                  id="role-name"
                  type="text"
                  required
                  placeholder="e.g. Quality Auditor"
                  value={formState.name}
                  onChange={(e) => setFormState((s) => ({ ...s, name: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </FormField>
              <FormField label="Description" name="role-desc">
                <input
                  id="role-desc"
                  type="text"
                  value={formState.description}
                  onChange={(e) => setFormState((s) => ({ ...s, description: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </FormField>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              {catalog.map((perm) => {
                const checked = formState.permissionCodes.includes(perm.code);
                return (
                  <label key={perm.code} className="flex items-start gap-2 rounded-lg border border-slate-200 p-2.5 text-xs">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        setFormState((s) => ({
                          ...s,
                          permissionCodes: e.target.checked
                            ? [...s.permissionCodes, perm.code]
                            : s.permissionCodes.filter((c) => c !== perm.code),
                        }));
                      }}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600"
                    />
                    <div>
                      <p className="font-mono font-medium text-slate-900">{perm.code}</p>
                      <p className="text-slate-500">{perm.description}</p>
                    </div>
                  </label>
                );
              })}
            </div>

            <div className="flex gap-2">
              <Button
                type="submit"
                loading={createMutation.isPending}
                disabled={formState.permissionCodes.length === 0}
              >
                Create Role
              </Button>
              <Button variant="ghost" onClick={() => setShowCreate(false)}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-2.5">
          {roles.map((role) => {
            const isSelected = activeRole?.id === role.id;
            return (
              <button
                key={role.id}
                type="button"
                onClick={() => setSelectedRole(role)}
                className={`w-full rounded-xl border p-4 text-left transition-colors ${
                  isSelected
                    ? 'border-indigo-500 bg-indigo-50/40'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Shield className="h-4 w-4 text-indigo-600" />
                    <span className="font-semibold text-slate-900">{role.name}</span>
                  </div>
                  {role.isSystemDefault ? (
                    <StatusBadge label="Default" variant="neutral" />
                  ) : (
                    <StatusBadge label="Custom" variant="success" />
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {role.permissions.length} permissions • {role.employeeCount} assigned
                </p>
              </button>
            );
          })}
        </div>

        <div className="lg:col-span-2">
          {activeRole && (
            <Card
              title={activeRole.name}
              subtitle={activeRole.description || activeRole.slug}
            >
              <div className="mb-4 flex items-center justify-between">
                {activeRole.slug === 'organization_owner' ? (
                  <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                    <Lock className="h-3.5 w-3.5" />
                    Owner role retains full organization permissions.
                  </div>
                ) : (
                  <span className="text-xs text-slate-500">
                    {canManage ? 'Toggle checkboxes to update role permissions immediately.' : 'Read-only view.'}
                  </span>
                )}

                {canManage && !activeRole.isSystemDefault && (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => deleteMutation.mutate(activeRole.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete Role
                  </Button>
                )}
              </div>

              <div className="space-y-5">
                {Object.entries(groupedPermissions).map(([resource, perms]) => (
                  <div key={resource}>
                    <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                      {resource}
                    </h3>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {perms.map((perm) => {
                        const enabled = activeRole.permissions.includes(perm.code);
                        const locked = !canManage || activeRole.slug === 'organization_owner';
                        return (
                          <label
                            key={perm.code}
                            className={`flex items-start gap-2.5 rounded-lg border p-2.5 text-xs ${
                              enabled ? 'border-indigo-200 bg-indigo-50/30' : 'border-slate-200'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={enabled}
                              disabled={locked || updateMutation.isPending}
                              onChange={() => togglePermissionOnActiveRole(perm.code)}
                              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 disabled:opacity-60"
                            />
                            <div>
                              <p className="font-mono font-medium text-slate-900">{perm.code}</p>
                              <p className="text-slate-500">{perm.description}</p>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
