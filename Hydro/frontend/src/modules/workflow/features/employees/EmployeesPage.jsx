import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GitFork, List, Pencil, ShieldCheck, Users } from 'lucide-react';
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
import { roleApi } from '../../services/roleApi.js';

function ReportingNode({ node, depth = 0 }) {
  return (
    <div className="space-y-2">
      <div
        style={{ marginLeft: `${depth * 24}px` }}
        className="flex flex-col justify-between gap-2 rounded-lg border border-slate-200 bg-white p-3.5 sm:flex-row sm:items-center"
      >
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-slate-900">{node.user?.name}</span>
            <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-mono text-slate-600">
              {node.employeeCode}
            </span>
            {node.designation && <span className="text-xs text-slate-500">• {node.designation}</span>}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Department: {node.department?.name || 'Unassigned'} • Roles:{' '}
            {(node.roles || []).map((r) => r.name).join(', ') || 'None'}
          </p>
        </div>
        <StatusBadge
          label={node.employmentStatus}
          variant={node.employmentStatus === 'active' ? 'success' : 'warning'}
        />
      </div>
      {(node.directReports || []).map((rep) => (
        <ReportingNode key={rep.id} node={rep} depth={depth + 1} />
      ))}
    </div>
  );
}

export function EmployeesPage() {
  const { activeOrganization, hasPermission } = useOrganization();
  const orgId = activeOrganization?.organizationId;
  const canManageEmployees = hasPermission('employee:manage');
  const canManageRoles = hasPermission('role:manage');
  const queryClient = useQueryClient();

  const [viewMode, setViewMode] = useState('list');
  const [search, setSearch] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [editingEmployee, setEditingEmployee] = useState(null);
  const [roleEditingEmployee, setRoleEditingEmployee] = useState(null);
  const [selectedRoleIds, setSelectedRoleIds] = useState([]);
  const [editState, setEditState] = useState({
    employeeCode: '',
    designation: '',
    departmentId: '',
    managerId: '',
    employmentType: 'full_time',
    employmentStatus: 'active',
  });
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const employeesQuery = useQuery({
    queryKey: ['employees', orgId, search, departmentFilter],
    queryFn: () =>
      employeeApi.listEmployees({
        limit: 100,
        ...(search ? { search } : {}),
        ...(departmentFilter ? { departmentId: departmentFilter } : {}),
      }),
  });

  const hierarchyQuery = useQuery({
    queryKey: ['employees', orgId, 'hierarchy'],
    queryFn: employeeApi.getHierarchy,
    enabled: viewMode === 'hierarchy',
  });

  const departmentsQuery = useQuery({
    queryKey: ['departments', orgId, 'flat'],
    queryFn: () => departmentApi.listDepartments({ tree: 'false' }),
  });

  const rolesQuery = useQuery({
    queryKey: ['roles', orgId],
    queryFn: roleApi.listRoles,
    enabled: canManageRoles,
  });

  const updateEmployeeMutation = useMutation({
    mutationFn: ({ employeeId, payload }) => employeeApi.updateEmployee(employeeId, payload),
    onSuccess: async () => {
      setFeedback({ type: 'success', text: 'Employee details updated.' });
      setEditingEmployee(null);
      await queryClient.invalidateQueries({ queryKey: ['employees', orgId] });
    },
    onError: (err) => setFeedback({ type: 'error', text: extractApiError(err) }),
  });

  const updateRolesMutation = useMutation({
    mutationFn: ({ employeeId, roleIds }) => employeeApi.assignRoles(employeeId, roleIds),
    onSuccess: async () => {
      setFeedback({ type: 'success', text: 'Employee roles updated.' });
      setRoleEditingEmployee(null);
      await queryClient.invalidateQueries({ queryKey: ['employees', orgId] });
      await queryClient.invalidateQueries({ queryKey: ['organization', orgId] });
    },
    onError: (err) => setFeedback({ type: 'error', text: extractApiError(err) }),
  });

  const startEdit = (emp) => {
    setRoleEditingEmployee(null);
    setEditingEmployee(emp);
    setEditState({
      employeeCode: emp.employeeCode || '',
      designation: emp.designation || '',
      departmentId: emp.departmentId || '',
      managerId: emp.managerId || '',
      employmentType: emp.employmentType || 'full_time',
      employmentStatus: emp.employmentStatus || 'active',
    });
  };

  const startRoleEdit = (emp) => {
    setEditingEmployee(null);
    setRoleEditingEmployee(emp);
    setSelectedRoleIds((emp.roles || []).map((r) => r.id));
  };

  const employees = employeesQuery.data?.data || [];
  const departments = departmentsQuery.data || [];
  const allRoles = rolesQuery.data || [];
  const hierarchy = hierarchyQuery.data || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Employees</h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage employee profiles, department assignments, independent reporting lines, and multi-role access.
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant={viewMode === 'list' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setViewMode('list')}
          >
            <List className="h-4 w-4" />
            Directory
          </Button>
          <Button
            variant={viewMode === 'hierarchy' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setViewMode('hierarchy')}
          >
            <GitFork className="h-4 w-4" />
            Reporting Tree
          </Button>
        </div>
      </div>

      {feedback.text && (
        <Alert variant={feedback.type === 'error' ? 'error' : 'success'}>{feedback.text}</Alert>
      )}

      {editingEmployee && canManageEmployees && (
        <Card title={`Edit Employee: ${editingEmployee.user?.name}`}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateEmployeeMutation.mutate({
                employeeId: editingEmployee.id,
                payload: {
                  employeeCode: editState.employeeCode,
                  designation: editState.designation || null,
                  departmentId: editState.departmentId || null,
                  managerId: editState.managerId || null,
                  employmentType: editState.employmentType,
                  employmentStatus: editState.employmentStatus,
                },
              });
            }}
            className="grid gap-4 sm:grid-cols-3"
          >
            <FormField label="Employee Code" name="emp-code" required>
              <input
                id="emp-code"
                type="text"
                required
                value={editState.employeeCode}
                onChange={(e) => setEditState((s) => ({ ...s, employeeCode: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </FormField>

            <FormField label="Designation" name="emp-designation">
              <input
                id="emp-designation"
                type="text"
                value={editState.designation}
                onChange={(e) => setEditState((s) => ({ ...s, designation: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </FormField>

            <FormField label="Department" name="emp-dept">
              <select
                id="emp-dept"
                value={editState.departmentId}
                onChange={(e) => setEditState((s) => ({ ...s, departmentId: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Unassigned</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label="Reporting Manager" name="emp-manager">
              <select
                id="emp-manager"
                value={editState.managerId}
                onChange={(e) => setEditState((s) => ({ ...s, managerId: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">No Manager (Top Level)</option>
                {employees
                  .filter((candidate) => candidate.id !== editingEmployee.id)
                  .map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.user?.name} ({candidate.employeeCode})
                    </option>
                  ))}
              </select>
            </FormField>

            <FormField label="Employment Type" name="emp-type">
              <select
                id="emp-type"
                value={editState.employmentType}
                onChange={(e) => setEditState((s) => ({ ...s, employmentType: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="full_time">Full Time</option>
                <option value="part_time">Part Time</option>
                <option value="contract">Contract</option>
                <option value="intern">Intern</option>
              </select>
            </FormField>

            <FormField label="Employment Status" name="emp-status">
              <select
                id="emp-status"
                value={editState.employmentStatus}
                onChange={(e) => setEditState((s) => ({ ...s, employmentStatus: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="active">Active</option>
                <option value="on_leave">On Leave</option>
                <option value="resigned">Resigned</option>
                <option value="terminated">Terminated</option>
              </select>
            </FormField>

            <div className="flex gap-2 sm:col-span-3">
              <Button type="submit" loading={updateEmployeeMutation.isPending}>
                Save Employee
              </Button>
              <Button variant="ghost" onClick={() => setEditingEmployee(null)}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}

      {roleEditingEmployee && canManageRoles && (
        <Card
          title={`Assign Roles: ${roleEditingEmployee.user?.name}`}
          subtitle="Employees can hold multiple roles simultaneously; effective permissions are combined."
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateRolesMutation.mutate({
                employeeId: roleEditingEmployee.id,
                roleIds: selectedRoleIds,
              });
            }}
            className="space-y-4"
          >
            <div className="grid gap-3 sm:grid-cols-3">
              {allRoles.map((role) => {
                const checked = selectedRoleIds.includes(role.id);
                return (
                  <label
                    key={role.id}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-sm ${
                      checked ? 'border-indigo-500 bg-indigo-50/50' : 'border-slate-200'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        setSelectedRoleIds((prev) =>
                          e.target.checked
                            ? [...prev, role.id]
                            : prev.filter((id) => id !== role.id)
                        );
                      }}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600"
                    />
                    <div>
                      <p className="font-medium text-slate-900">{role.name}</p>
                      <p className="text-xs text-slate-500">{role.permissions.length} permissions</p>
                    </div>
                  </label>
                );
              })}
            </div>
            <div className="flex gap-2">
              <Button type="submit" loading={updateRolesMutation.isPending} disabled={selectedRoleIds.length === 0}>
                Save Roles
              </Button>
              <Button variant="ghost" onClick={() => setRoleEditingEmployee(null)}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}

      {viewMode === 'list' ? (
        <Card>
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            <input
              type="search"
              placeholder="Search name, email, code, designation..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm sm:col-span-2"
            />
            <select
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">All Departments</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          {employeesQuery.isLoading ? (
            <LoadingSpinner label="Loading employees..." />
          ) : employeesQuery.isError ? (
            <Alert variant="error">{extractApiError(employeesQuery.error)}</Alert>
          ) : employees.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No matching employees"
              description="Invite employees from Members & Invitations to add team members."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead>
                  <tr className="text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <th className="py-3 pr-4">Employee</th>
                    <th className="py-3 pr-4">Department</th>
                    <th className="py-3 pr-4">Reports To</th>
                    <th className="py-3 pr-4">Roles</th>
                    <th className="py-3 pr-4">Status</th>
                    {(canManageEmployees || canManageRoles) && <th className="py-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {employees.map((emp) => (
                    <tr key={emp.id}>
                      <td className="py-3 pr-4">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-slate-900">{emp.user?.name}</span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-600">
                            {emp.employeeCode}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500">
                          {emp.designation || emp.user?.email}
                        </p>
                      </td>
                      <td className="py-3 pr-4 text-slate-700">{emp.department?.name || '—'}</td>
                      <td className="py-3 pr-4 text-slate-700">
                        {emp.manager ? `${emp.manager.name} (${emp.manager.employeeCode})` : '—'}
                      </td>
                      <td className="py-3 pr-4">
                        <div className="flex flex-wrap gap-1">
                          {(emp.roles || []).map((r) => (
                            <span
                              key={r.id}
                              className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700"
                            >
                              {r.name}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="py-3 pr-4">
                        <StatusBadge
                          label={emp.employmentStatus}
                          variant={emp.employmentStatus === 'active' ? 'success' : 'warning'}
                        />
                      </td>
                      {(canManageEmployees || canManageRoles) && (
                        <td className="py-3 text-right">
                          <div className="inline-flex gap-2">
                            {canManageEmployees && (
                              <Button variant="secondary" size="sm" onClick={() => startEdit(emp)}>
                                <Pencil className="h-3.5 w-3.5" />
                                Edit
                              </Button>
                            )}
                            {canManageRoles && (
                              <Button variant="secondary" size="sm" onClick={() => startRoleEdit(emp)}>
                                <ShieldCheck className="h-3.5 w-3.5" />
                                Roles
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
          )}
        </Card>
      ) : hierarchyQuery.isLoading ? (
        <LoadingSpinner label="Building reporting hierarchy..." />
      ) : hierarchy.length === 0 ? (
        <EmptyState icon={GitFork} title="No reporting hierarchy found" />
      ) : (
        <div className="space-y-3">
          {hierarchy.map((node) => (
            <ReportingNode key={node.id} node={node} />
          ))}
        </div>
      )}
    </div>
  );
}
