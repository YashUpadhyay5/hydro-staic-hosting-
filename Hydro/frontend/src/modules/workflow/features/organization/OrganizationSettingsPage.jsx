import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert } from '../../components/common/Alert.jsx';
import { Button } from '../../components/common/Button.jsx';
import { Card } from '../../components/common/Card.jsx';
import { LoadingSpinner } from '../../components/common/LoadingSpinner.jsx';
import { FormField } from '../../components/forms/FormField.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { extractApiError } from '../../services/apiClient.js';
import { organizationApi } from '../../services/organizationApi.js';

function OrganizationSettingsForm({ initialData, onSaved }) {
  const [formState, setFormState] = useState({
    requireEmailVerification: initialData.requireEmailVerification,
    allowOverlappingTimeEntries: initialData.allowOverlappingTimeEntries,
    autoRunComparisons: initialData.autoRunComparisons,
    defaultTaskRequiresApproval: initialData.defaultTaskRequiresApproval,
    workingHoursPerDay: initialData.workingHoursPerDay,
    timezone: initialData.timezone,
    maxFileSizeBytes: initialData.maxFileSizeBytes,
  });
  const [saved, setSaved] = useState('');
  const [errMsg, setErrMsg] = useState('');

  const mutation = useMutation({
    mutationFn: organizationApi.updateCurrentSettings,
    onSuccess: async () => {
      setSaved('Organization settings saved.');
      setErrMsg('');
      await onSaved();
    },
    onError: (err) => {
      setSaved('');
      setErrMsg(extractApiError(err, 'Unable to update settings'));
    },
  });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        mutation.mutate(formState);
      }}
      className="max-w-xl space-y-5"
    >
      {saved && <Alert variant="success">{saved}</Alert>}
      {errMsg && <Alert variant="error">{errMsg}</Alert>}

      <div className="space-y-3">
        {[
          ['requireEmailVerification', 'Require email verification before login'],
          ['autoRunComparisons', 'Automatically trigger file comparisons on version upload'],
          ['defaultTaskRequiresApproval', 'Require manager approval by default for new tasks'],
          ['allowOverlappingTimeEntries', 'Allow overlapping active time tracking sessions'],
        ].map(([field, label]) => (
          <label key={field} className="flex items-center gap-3 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={Boolean(formState[field])}
              onChange={(e) => setFormState((s) => ({ ...s, [field]: e.target.checked }))}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span>{label}</span>
          </label>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Working Hours / Day" name="workingHoursPerDay">
          <input
            id="workingHoursPerDay"
            type="number"
            step="0.5"
            min="1"
            max="24"
            value={formState.workingHoursPerDay}
            onChange={(e) => setFormState((s) => ({ ...s, workingHoursPerDay: Number(e.target.value) }))}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </FormField>

        <FormField label="Timezone" name="timezone">
          <input
            id="timezone"
            type="text"
            value={formState.timezone}
            onChange={(e) => setFormState((s) => ({ ...s, timezone: e.target.value }))}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </FormField>
      </div>

      <FormField label="Max Upload File Size (Bytes)" name="maxFileSizeBytes">
        <input
          id="maxFileSizeBytes"
          type="number"
          min="1024"
          value={formState.maxFileSizeBytes}
          onChange={(e) => setFormState((s) => ({ ...s, maxFileSizeBytes: Number(e.target.value) }))}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
      </FormField>

      <Button type="submit" loading={mutation.isPending}>
        Save Settings
      </Button>
    </form>
  );
}

export function OrganizationSettingsPage() {
  const { activeOrganization } = useAuth();
  const queryClient = useQueryClient();

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['organization', activeOrganization?.organizationId, 'settings'],
    queryFn: organizationApi.getCurrentSettings,
  });

  if (isLoading) return <LoadingSpinner label="Loading organization settings..." />;
  if (isError) return <Alert variant="error">{extractApiError(error)}</Alert>;

  return (
    <Card
      title="Organization Settings"
      subtitle="Configure security, file limits, comparison automation, and work-day rules."
    >
      <OrganizationSettingsForm
        key={`${data.id}-${data.updatedAt}`}
        initialData={data}
        onSaved={() =>
          queryClient.invalidateQueries({
            queryKey: ['organization', activeOrganization?.organizationId, 'settings'],
          })
        }
      />
    </Card>
  );
}
