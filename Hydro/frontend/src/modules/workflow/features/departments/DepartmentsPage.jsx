import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderTree, GitBranch, List, Pencil, Plus, PowerOff } from 'lucide-react';
import { useState } from 'react';
import { Alert } from '../../components/common/Alert.jsx';
import { Button } from '../../components/common/Button.jsx';
import { Card } from '../../components/common/Card.jsx';
import { EmptyState } from '../../components/common/EmptyState.jsx';
import { LoadingSpinner } from '../../components/common/LoadingSpinner.jsx';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { FormField } from '../../components/forms/FormField.jsx';
import { useOrganization } from '../../hooks/useOrganization.js';
import { extractApiError } from '../../services/apiClient.js';
import { departmentApi } from '../../services/departmentApi.js';
import { employeeApi } from '../../services/employeeApi.js';

function DepartmentTreeNode({ node, depth = 0, canManage, onEdit, onDeactivate }) {
  return (
    <div className="space-y-2">
      <div
        style={{ marginLeft: `${depth * 24}px` }}
        className="flex flex-col justify-between gap-2 rounded-lg border border-slate-200 bg-white p-3.5 sm:flex-row sm:items-center"
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-indigo-600" />
            <span className="font-medium text-slate-900">{node.name}</span>
            <StatusBadge
              label={node.status}
              variant={node.status === 'active' ? 'success' : 'neutral'}
            />
          </div>
          {node.description && <p className="mt-1 text-xs text-slate-500">{node.description}</p>}
          {node.manager && (
            <p className="mt-1 text-xs text-slate-600">
              Manager: <span className="font-medium">{node.manager.name}</span> ({node.manager.employeeCode})
            </p>
          )}
        </div>
        {canManage && (
          <div className="flex shrink-0 gap-2">
            <Button variant="secondary" size="sm" onClick={() => onEdit(node)}>
              <Pencil className="h-3.5 w-3.5" />
              Edit
            </Button>
            {node.status === 'active' && (
              <Button variant="danger" size="sm" onClick={() => onDeactivate(node.id)}>
                <PowerOff className="h-3.5 w-3.5" />
                Deactivate
              </Button>
            )}
          </div>
        )}
      </div>
      {(node.children || []).map((child) => (
        <DepartmentTreeNode
          key={child.id}
          node={child}
          depth={depth + 1}
          canManage={canManage}
          onEdit={onEdit}
          onDeactivate={onDeactivate}
        />
      ))}
    </div>
  );
}

export function DepartmentsPage() {
  const { activeOrganization, hasPermission } = useOrganization();
  const orgId = activeOrganization?.organizationId;
  const canManage = hasPermission('department:manage');
  const queryClient = useQueryClient();

  const [viewMode, setViewMode] = useState('tree');
  const [editingDept, setEditingDept] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [formState, setFormState] = useState({
    name: '',
    description: '',
    parentDepartmentId: '',
    managerEmployeeId: '',
    status: 'active',
  });
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const flatQuery = useQuery({
    queryKey: ['departments', orgId, 'flat'],
    queryFn: () => departmentApi.listDepartments({ tree: 'false' }),
  });

  const treeQuery = useQuery({
    queryKey: ['departments', orgId, 'tree'],
    queryFn: () => departmentApi.listDepartments({ tree: 'true' }),
  });

  const employeesQuery = useQuery({
    queryKey: ['employees', orgId, 'selector'],
    queryFn: () => employeeApi.listEmployees({ limit: 100 }),
    enabled: canManage,
  });

  const saveMutation = useMutation({
    mutationFn: (payload) =>
      editingDept
        ? departmentApi.updateDepartment(editingDept.id, payload)
        : departmentApi.createDepartment(payload),
    onSuccess: async () => {
      setFeedback({ type: 'success', text: editingDept ? 'Department updated.' : 'Department created.' });
      setShowForm(false);
      setEditingDept(null);
      await queryClient.invalidateQueries({ queryKey: ['departments', orgId] });
    },
    onError: (err) => setFeedback({ type: 'error', text: extractApiError(err) }),
  });

  const deactivateMutation = useMutation({
    mutationFn: (id) => departmentApi.deactivateDepartment(id, false),
    onSuccess: async () => {
      setFeedback({ type: 'success', text: 'Department deactivated.' });
      await queryClient.invalidateQueries({ queryKey: ['departments', orgId] });
    },
    onError: (err) => setFeedback({ type: 'error', text: extractApiError(err) }),
  });

  const openCreate = () => {
    setEditingDept(null);
    setFormState({ name: '', description: '', parentDepartmentId: '', managerEmployeeId: '', status: 'active' });
    setShowForm(true);
  };

  const openEdit = (dept) => {
    setEditingDept(dept);
    setFormState({
      name: dept.name || '',
      description: dept.description || '',
      parentDepartmentId: dept.parentDepartmentId || '',
      managerEmployeeId: dept.managerEmployeeId || '',
      status: dept.status || 'active',
    });
    setShowForm(true);
  };

  const flatList = flatQuery.data || [];
  const treeList = treeQuery.data || [];
  const employees = employeesQuery.data?.data || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Departments</h1>
          <p className="mt-1 text-sm text-slate-600">
            Organize nested departments and assign department managers independently of employee reporting chains.
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant={viewMode === 'tree' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setViewMode('tree')}
          >
            <FolderTree className="h-4 w-4" />
            Hierarchy
          </Button>
          <Button
            variant={viewMode === 'list' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setViewMode('list')}
          >
            <List className="h-4 w-4" />
            List
          </Button>
          {canManage && (
            <Button size="sm" onClick={openCreate}>
              <Plus className="h-4 w-4" />
              New Department
            </Button>
          )}
        </div>
      </div>

      {feedback.text && (
        <Alert variant={feedback.type === 'error' ? 'error' : 'success'}>{feedback.text}</Alert>
      )}

      {showForm && canManage && (
        <Card title={editingDept ? `Edit ${editingDept.name}` : 'Create Department'}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveMutation.mutate({
                name: formState.name,
                description: formState.description || null,
                parentDepartmentId: formState.parentDepartmentId || null,
                managerEmployeeId: formState.managerEmployeeId || null,
                status: formState.status,
              });
            }}
            className="grid gap-4 sm:grid-cols-2"
          >
            <FormField label="Department Name" name="dept-name" required>
              <input
                id="dept-name"
                type="text"
                required
                value={formState.name}
                onChange={(e) => setFormState((s) => ({ ...s, name: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </FormField>

            <FormField label="Parent Department" name="dept-parent">
              <select
                id="dept-parent"
                value={formState.parentDepartmentId}
                onChange={(e) => setFormState((s) => ({ ...s, parentDepartmentId: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">None (Top-level)</option>
                {flatList
                  .filter((d) => d.id !== editingDept?.id)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
              </select>
            </FormField>

            <FormField label="Department Manager" name="dept-manager">
              <select
                id="dept-manager"
                value={formState.managerEmployeeId}
                onChange={(e) => setFormState((s) => ({ ...s, managerEmployeeId: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Unassigned</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.user?.name} ({emp.employeeCode})
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label="Status" name="dept-status">
              <select
                id="dept-status"
                value={formState.status}
                onChange={(e) => setFormState((s) => ({ ...s, status: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </FormField>

            <div className="sm:col-span-2">
              <FormField label="Description" name="dept-desc">
                <textarea
                  id="dept-desc"
                  rows={2}
                  value={formState.description}
                  onChange={(e) => setFormState((s) => ({ ...s, description: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </FormField>
            </div>

            <div className="flex gap-2 sm:col-span-2">
              <Button type="submit" loading={saveMutation.isPending}>
                {editingDept ? 'Save Changes' : 'Create Department'}
              </Button>
              <Button variant="ghost" onClick={() => setShowForm(false)}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}

      {flatQuery.isLoading || treeQuery.isLoading ? (
        <LoadingSpinner label="Loading departments..." />
      ) : flatList.length === 0 ? (
        <EmptyState
          icon={FolderTree}
          title="No departments created yet"
          description="Create top-level and nested departments to structure teams."
          action={canManage ? <Button onClick={openCreate}>Create First Department</Button> : null}
        />
      ) : viewMode === 'tree' ? (
        <div className="space-y-3">
          {treeList.map((node) => (
            <DepartmentTreeNode
              key={node.id}
              node={node}
              canManage={canManage}
              onEdit={openEdit}
              onDeactivate={(id) => deactivateMutation.mutate(id)}
            />
          ))}
        </div>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead>
                <tr className="text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th className="py-3 pr-4">Department</th>
                  <th className="py-3 pr-4">Manager</th>
                  <th className="py-3 pr-4">Status</th>
                  {canManage && <th className="py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {flatList.map((dept) => (
                  <tr key={dept.id}>
                    <td className="py-3 pr-4">
                      <p className="font-medium text-slate-900">{dept.name}</p>
                      {dept.description && <p className="text-xs text-slate-500">{dept.description}</p>}
                    </td>
                    <td className="py-3 pr-4 text-slate-700">
                      {dept.manager ? `${dept.manager.name} (${dept.manager.employeeCode})` : '—'}
                    </td>
                    <td className="py-3 pr-4">
                      <StatusBadge
                        label={dept.status}
                        variant={dept.status === 'active' ? 'success' : 'neutral'}
                      />
                    </td>
                    {canManage && (
                      <td className="py-3 text-right">
                        <div className="inline-flex gap-2">
                          <Button variant="secondary" size="sm" onClick={() => openEdit(dept)}>
                            Edit
                          </Button>
                          {dept.status === 'active' && (
                            <Button
                              variant="danger"
                              size="sm"
                              onClick={() => deactivateMutation.mutate(dept.id)}
                            >
                              Deactivate
                            </Button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
