import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { useAuth } from '../hooks/useAuth.js';
import { organizationApi } from '../services/organizationApi.js';
import { OrganizationContext } from './organizationContext.js';

export function OrganizationProvider({ children }) {
  const { isAuthenticated, activeOrganization, organizations, switchOrganization } = useAuth();

  const currentOrgQuery = useQuery({
    queryKey: ['organization', activeOrganization?.organizationId, 'current-context'],
    queryFn: organizationApi.getCurrentOrganization,
    enabled: Boolean(isAuthenticated && activeOrganization?.organizationId),
  });

  const permissions = useMemo(
    () => new Set(currentOrgQuery.data?.currentPermissions || []),
    [currentOrgQuery.data]
  );

  const hasPermission = useCallback(
    (code) => {
      if (activeOrganization?.role === 'organization_owner') return true;
      return permissions.has(code);
    },
    [activeOrganization?.role, permissions]
  );

  const value = useMemo(
    () => ({
      activeOrganization,
      organizations,
      currentRole: activeOrganization?.role || null,
      currentEmployeeId: currentOrgQuery.data?.currentEmployeeId || null,
      currentDesignation: currentOrgQuery.data?.currentEmployeeDesignation || null,
      currentUserRoles: currentOrgQuery.data?.currentUserRoles || [],
      permissions,
      hasPermission,
      switchOrganization,
    }),
    [
      activeOrganization,
      organizations,
      currentOrgQuery.data,
      permissions,
      hasPermission,
      switchOrganization,
    ]
  );

  return <OrganizationContext.Provider value={value}>{children}</OrganizationContext.Provider>;
}
