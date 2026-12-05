import { useContext } from 'react';
import { OrganizationContext } from '../contexts/organizationContext.js';

export function useOrganization() {
  const context = useContext(OrganizationContext);
  if (!context) {
    throw new Error('useOrganization must be used within OrganizationProvider');
  }
  return context;
}
