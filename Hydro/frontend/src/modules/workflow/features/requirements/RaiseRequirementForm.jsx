import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AtSign, Send, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Alert } from '../../components/common/Alert.jsx';
import { Button } from '../../components/common/Button.jsx';
import { FormField } from '../../components/forms/FormField.jsx';
import { useOrganization } from '../../hooks/useOrganization.js';
import { extractApiError } from '../../services/apiClient.js';
import { departmentApi } from '../../services/departmentApi.js';
import { employeeApi } from '../../services/employeeApi.js';
import { requirementApi } from '../../services/requirementApi.js';
import { taskApi } from '../../services/taskApi.js';

export function RaiseRequirementForm({
  fixedTaskId = null,
  defaultTitle = '',
  defaultDescription = '',
  onSuccess,
  onCancel,
}) {
  const { activeOrganization, currentEmployeeId, hasPermission } = useOrganization();
  const orgId = activeOrganization?.organizationId;
  const isManager = hasPermission('task:create');
  const queryClient = useQueryClient();

  const [title, setTitle] = useState(defaultTitle);
  const [description, setDescription] = useState(defaultDescription);
  const [requestType, setRequestType] = useState('employee');
  const [selectedTaskId, setSelectedTaskId] = useState(fixedTaskId || '');
  const [targetDepartmentId, setTargetDepartmentId] = useState('');
  const [taggedIds, setTaggedIds] = useState([]);
  const [tagSearch, setTagSearch] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [showOptions, setShowOptions] = useState(false);
  const [priority, setPriority] = useState('medium');
  const [isBlocking, setIsBlocking] = useState(true);
  const [sampleFile, setSampleFile] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  const employeesQuery = useQuery({
    queryKey: ['employees', orgId, 'taggable'],
    queryFn: () => employeeApi.listEmployees({ employmentStatus: 'active', limit: 100 }),
    enabled: Boolean(orgId),
  });

  const departmentsQuery = useQuery({
    queryKey: ['departments', orgId, 'flat'],
    queryFn: () => departmentApi.listDepartments({ tree: 'false' }),
    enabled: Boolean(orgId && requestType === 'department'),
  });

  const tasksQuery = useQuery({
    queryKey: ['tasks', orgId, 'req-task-selector', isManager ? 'all' : 'mine'],
    queryFn: () =>
      taskApi.listTasks({
        limit: 50,
        ...(isManager ? {} : { mine: 'true' }),
      }),
    enabled: Boolean(orgId && !fixedTaskId),
  });

  const allColleagues = useMemo(() => {
    const rows = employeesQuery.data?.data || [];
    return rows.filter((emp) => emp.id !== currentEmployeeId);
  }, [employeesQuery.data, currentEmployeeId]);

  const taggedEmployees = useMemo(() => {
    const map = new Map(allColleagues.map((e) => [e.id, e]));
    return taggedIds.map((id) => map.get(id)).filter(Boolean);
  }, [allColleagues, taggedIds]);

  const filteredCandidates = useMemo(() => {
    const clean = tagSearch.trim().replace(/^@+/, '').toLowerCase();
    const selectedSet = new Set(taggedIds);
    return allColleagues.filter((emp) => {
      if (selectedSet.has(emp.id)) return false;
      if (!clean) return true;
      const haystack = [
        emp.user?.name,
        emp.user?.email,
        emp.employeeCode,
        emp.designation,
        emp.department?.name,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(clean);
    });
  }, [allColleagues, taggedIds, tagSearch]);

  const addTag = (empId) => {
    setTaggedIds((prev) => (prev.includes(empId) ? prev : [...prev, empId]));
    setTagSearch('');
    setShowSuggestions(false);
    setErrorMsg('');
  };

  const removeTag = (empId) => {
    setTaggedIds((prev) => prev.filter((id) => id !== empId));
  };

  const effectiveTaskId = fixedTaskId || selectedTaskId || null;

  const createMutation = useMutation({
    mutationFn: async () => {
      if (requestType === 'employee' && taggedIds.length === 0) {
        throw new Error('Please tag at least one person to request data or files from.');
      }
      const created = await requirementApi.createRequirement(effectiveTaskId, {
        title: title.trim(),
        description: description.trim() || undefined,
        requestType,
        targetDepartmentId: requestType === 'department' ? targetDepartmentId || undefined : undefined,
        recipientEmployeeIds: taggedIds.length > 0 ? taggedIds : undefined,
        priority,
        isBlocking: effectiveTaskId ? isBlocking : false,
      });

      if (sampleFile) {
        await requirementApi.uploadAttachment(created.id, sampleFile);
      }
      return created;
    },
    onSuccess: async (created) => {
      setTitle('');
      setDescription('');
      setTaggedIds([]);
      setTagSearch('');
      setTargetDepartmentId('');
      setSampleFile(null);
      setErrorMsg('');
      if (!fixedTaskId) setSelectedTaskId('');
      await queryClient.invalidateQueries({ queryKey: ['requirements', orgId] });
      await queryClient.invalidateQueries({ queryKey: ['notifications', orgId] });
      onSuccess?.(created);
    },
    onError: (err) => {
      setErrorMsg(extractApiError(err, 'Failed to raise dependency request'));
    },
  });

  const tasks = tasksQuery.data?.data || [];

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        createMutation.mutate();
      }}
      className="space-y-4"
    >
      {errorMsg && <Alert variant="error">{errorMsg}</Alert>}

      <FormField label="What data or file do you need?" name="dep-req-title" required>
        <input
          id="dep-req-title"
          type="text"
          required
          placeholder="e.g., Need Q3 revenue CSV or updated vendor credentials"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
      </FormField>

      {requestType === 'department' ? (
        <FormField label="Target Department" name="dep-req-dept" required>
          <select
            id="dep-req-dept"
            required
            value={targetDepartmentId}
            onChange={(e) => setTargetDepartmentId(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="">Select department...</option>
            {(departmentsQuery.data || []).map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </FormField>
      ) : (
        <FormField
          label={requestType === 'employee' ? 'Tag Person(s)' : 'Optional: Tag Manager(s)'}
          name="dep-req-tag-input"
          required={requestType === 'employee'}
        >
          <div className="space-y-2">
            {taggedEmployees.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {taggedEmployees.map((emp) => (
                  <span
                    key={emp.id}
                    className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-800"
                  >
                    <AtSign className="h-3 w-3" />
                    {emp.user?.name}
                    <button
                      type="button"
                      onClick={() => removeTag(emp.id)}
                      aria-label={`Remove ${emp.user?.name}`}
                      className="rounded-full p-0.5 text-indigo-600 hover:bg-indigo-200/60 hover:text-indigo-900"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="relative">
              <AtSign className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
              <input
                id="dep-req-tag-input"
                type="text"
                value={tagSearch}
                onFocus={() => setShowSuggestions(true)}
                onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
                onChange={(e) => {
                  setTagSearch(e.target.value);
                  setShowSuggestions(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && filteredCandidates.length > 0) {
                    e.preventDefault();
                    addTag(filteredCandidates[0].id);
                  }
                }}
                placeholder="Type @name or pick someone below..."
                className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
              />

              {showSuggestions && filteredCandidates.length > 0 && (
                <div className="absolute z-20 mt-1 max-h-48 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
                  {filteredCandidates.map((emp) => (
                    <button
                      key={emp.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        addTag(emp.id);
                      }}
                      className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-slate-50"
                    >
                      <span className="font-semibold text-slate-900">{emp.user?.name}</span>
                      {emp.department?.name && (
                        <span className="text-[11px] text-slate-500">{emp.department.name}</span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {filteredCandidates.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {filteredCandidates.slice(0, 8).map((emp) => (
                  <button
                    key={emp.id}
                    type="button"
                    onClick={() => addTag(emp.id)}
                    className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-800"
                  >
                    + @{emp.user?.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        </FormField>
      )}

      <FormField label="Details" name="dep-req-desc">
        <textarea
          id="dep-req-desc"
          rows={2}
          placeholder="Describe what file or data you need..."
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
      </FormField>

      <div>
        <button
          type="button"
          onClick={() => setShowOptions((v) => !v)}
          className="text-xs font-medium text-slate-500 hover:text-slate-800"
        >
          {showOptions ? 'Hide extra options' : 'More options (linked task, department, file)'}
        </button>

        {showOptions && (
          <div className="mt-3 grid gap-4 rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 sm:grid-cols-2">
            <FormField label="Request Target" name="dep-req-type">
              <select
                id="dep-req-type"
                value={requestType}
                onChange={(e) => setRequestType(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="employee">Specific Person(s)</option>
                <option value="department">Entire Department</option>
                <option value="manager">Manager / Approver</option>
              </select>
            </FormField>

            <FormField label="Priority" name="dep-req-priority">
              <select
                id="dep-req-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </FormField>

            {!fixedTaskId && (
              <FormField label="Related Task (Optional)" name="dep-req-task">
                <select
                  id="dep-req-task"
                  value={selectedTaskId}
                  onChange={(e) => setSelectedTaskId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">General request</option>
                  {tasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.taskNumber} — {t.title}
                    </option>
                  ))}
                </select>
              </FormField>
            )}

            <FormField label="Optional Reference File" name="dep-req-sample">
              <input
                id="dep-req-sample"
                type="file"
                onChange={(e) => setSampleFile(e.target.files?.[0] || null)}
                className="block w-full text-xs text-slate-600 file:mr-2.5 file:rounded-lg file:border file:border-slate-300 file:bg-white file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-slate-700"
              />
            </FormField>

            {effectiveTaskId && (
              <label className="flex items-center gap-2 text-xs text-slate-700 sm:col-span-2">
                <input
                  type="checkbox"
                  checked={isBlocking}
                  onChange={(e) => setIsBlocking(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                />
                Mark linked task as waiting until fulfilled
              </label>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={createMutation.isPending}>
          <Send className="h-3.5 w-3.5" />
          Send Request
        </Button>
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
