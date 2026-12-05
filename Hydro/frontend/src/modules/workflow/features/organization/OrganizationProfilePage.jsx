import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert } from '../../components/common/Alert.jsx';
import { Button } from '../../components/common/Button.jsx';
import { Card } from '../../components/common/Card.jsx';
import { LoadingSpinner } from '../../components/common/LoadingSpinner.jsx';
import { FormField } from '../../components/forms/FormField.jsx';
import { ADMIN_ROLES } from '../../constants/roles.js';
import { useAuth } from '../../hooks/useAuth.js';
import { extractApiError } from '../../services/apiClient.js';
import { organizationApi } from '../../services/organizationApi.js';

function OrganizationProfileForm({ initialData, isAdmin, onSaved }) {
  const [formState, setFormState] = useState({
    name: initialData.name || '',
    email: initialData.email || '',
    phone: initialData.phone || '',
    address: initialData.address || '',
  });
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const mutation = useMutation({
    mutationFn: organizationApi.updateCurrentOrganization,
    onSuccess: async () => {
      setSuccessMsg('Organization profile updated.');
      setErrorMsg('');
      await onSaved();
    },
    onError: (err) => {
      setSuccessMsg('');
      setErrorMsg(extractApiError(err, 'Unable to update organization profile'));
    },
  });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        mutation.mutate({
          name: formState.name,
          email: formState.email,
          phone: formState.phone || null,
          address: formState.address || null,
        });
      }}
      className="max-w-xl space-y-4"
    >
      {successMsg && <Alert variant="success">{successMsg}</Alert>}
      {errorMsg && <Alert variant="error">{errorMsg}</Alert>}

      <FormField label="Organization Name" name="org-name" required>
        <input
          id="org-name"
          type="text"
          disabled={!isAdmin}
          value={formState.name}
          onChange={(e) => setFormState((s) => ({ ...s, name: e.target.value }))}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100"
        />
      </FormField>

      <FormField label="Contact Email" name="org-email" required>
        <input
          id="org-email"
          type="email"
          disabled={!isAdmin}
          value={formState.email}
          onChange={(e) => setFormState((s) => ({ ...s, email: e.target.value }))}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100"
        />
      </FormField>

      <FormField label="Phone" name="org-phone">
        <input
          id="org-phone"
          type="text"
          disabled={!isAdmin}
          value={formState.phone}
          onChange={(e) => setFormState((s) => ({ ...s, phone: e.target.value }))}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100"
        />
      </FormField>

      <FormField label="Address" name="org-address">
        <textarea
          id="org-address"
          rows={3}
          disabled={!isAdmin}
          value={formState.address}
          onChange={(e) => setFormState((s) => ({ ...s, address: e.target.value }))}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100"
        />
      </FormField>

      {isAdmin ? (
        <Button type="submit" loading={mutation.isPending}>
          Save Profile
        </Button>
      ) : (
        <Alert variant="info">Only organization owners or administrators can modify profile details.</Alert>
      )}
    </form>
  );
}

export function OrganizationProfilePage() {
  const { activeOrganization, refreshMe } = useAuth();
  const queryClient = useQueryClient();
  const isAdmin = ADMIN_ROLES.includes(activeOrganization?.role);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['organization', activeOrganization?.organizationId, 'profile'],
    queryFn: organizationApi.getCurrentOrganization,
  });

  if (isLoading) return <LoadingSpinner label="Loading organization profile..." />;
  if (isError) return <Alert variant="error">{extractApiError(error)}</Alert>;

  return (
    <Card
      title="Organization Profile"
      subtitle="Manage primary organization identity and contact information."
    >
      <OrganizationProfileForm
        key={`${data.id}-${data.updatedAt}`}
        initialData={data}
        isAdmin={isAdmin}
        onSaved={async () => {
          await queryClient.invalidateQueries({ queryKey: ['organization'] });
          await refreshMe();
        }}
      />
    </Card>
  );
}
