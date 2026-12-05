import { ShieldAlert } from 'lucide-react';
import { Card } from '../components/common/Card.jsx';
import { useOrganization } from '../hooks/useOrganization.js';

export function RoleRoute({ allowedRoles = [], requiredPermissions = [], children }) {
  const { currentRole, hasPermission } = useOrganization();

  const roleAllowed = allowedRoles.length === 0 || allowedRoles.includes(currentRole);
  const permAllowed =
    requiredPermissions.length === 0 || requiredPermissions.every((code) => hasPermission(code));

  if (!roleAllowed || !permAllowed) {
    return (
      <Card>
        <div className="flex flex-col items-center py-8 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-600">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h2 className="text-base font-semibold text-slate-900">Permission Denied</h2>
          <p className="mt-1 max-w-md text-sm text-slate-600">
            Your current role and permissions in this organization do not allow access to this section.
          </p>
        </div>
      </Card>
    );
  }

  return children;
}
