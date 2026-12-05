import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  apiClient,
  getCookieValue,
  registerUnauthorizedHandler,
  setActiveOrganizationHeader,
  setAuthToken,
} from '../services/apiClient.js';
import { authApi } from '../services/authApi.js';
import { AuthContext } from './authContext.js';

let startupRefreshInFlight = null;

export function AuthProvider({ children }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState(null);
  const [activeOrganization, setActiveOrganization] = useState(null);
  const [organizations, setOrganizations] = useState([]);
  const [isInitializing, setIsInitializing] = useState(true);

  const applySessionPayload = useCallback((payload) => {
    setAuthToken(payload.accessToken);
    setUser(payload.user || null);
    setActiveOrganization(payload.activeOrganization || null);
    setOrganizations(payload.organizations || []);
    setActiveOrganizationHeader(payload.activeOrganization?.organizationId || null);
  }, []);

  const clearSessionState = useCallback(() => {
    setAuthToken(null);
    setActiveOrganizationHeader(null);
    setUser(null);
    setActiveOrganization(null);
    setOrganizations([]);
    queryClient.clear();
  }, [queryClient]);

  useEffect(() => {
    registerUnauthorizedHandler(clearSessionState);
    return () => registerUnauthorizedHandler(null);
  }, [clearSessionState]);

  useEffect(() => {
    let cancelled = false;

    async function bootstrapSession() {
      const hydroToken = localStorage.getItem('adminToken');
      if (hydroToken) {
        try {
          if (!startupRefreshInFlight) {
            startupRefreshInFlight = apiClient
              .post('/auth/hydro-sso', { token: hydroToken })
              .then((res) => res.data?.data)
              .finally(() => {
                startupRefreshInFlight = null;
              });
          }
          const data = await startupRefreshInFlight;
          if (!cancelled && data?.accessToken) {
            applySessionPayload(data);
            return;
          }
        } catch (err) {
          console.warn('Hydro SSO bridge failed, falling back to refresh cookie:', err?.message);
        } finally {
          if (!cancelled) {
            setIsInitializing(false);
          }
        }
      }

      const hasCsrfCookie = Boolean(getCookieValue('wm_csrf'));
      if (!hasCsrfCookie) {
        if (!cancelled) setIsInitializing(false);
        return;
      }

      try {
        if (!startupRefreshInFlight) {
          startupRefreshInFlight = authApi.refresh().finally(() => {
            startupRefreshInFlight = null;
          });
        }
        const data = await startupRefreshInFlight;
        if (!cancelled) {
          applySessionPayload(data);
        }
      } catch {
        if (!cancelled) {
          clearSessionState();
        }
      } finally {
        if (!cancelled) {
          setIsInitializing(false);
        }
      }
    }

    bootstrapSession();
    return () => {
      cancelled = true;
    };
  }, [applySessionPayload, clearSessionState]);

  const login = useCallback(
    async (credentials) => {
      const data = await authApi.login(credentials);
      applySessionPayload(data);
      return data;
    },
    [applySessionPayload]
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // Clear client state even if server session was already invalidated
    } finally {
      clearSessionState();
    }
  }, [clearSessionState]);

  const switchOrganization = useCallback(
    async (organizationId) => {
      const data = await authApi.switchOrganization(organizationId);
      setAuthToken(data.accessToken);
      setActiveOrganization(data.activeOrganization);
      setOrganizations(data.organizations || []);
      setActiveOrganizationHeader(data.activeOrganization?.organizationId || null);
      queryClient.invalidateQueries();
      return data;
    },
    [queryClient]
  );

  const refreshMe = useCallback(async () => {
    const data = await authApi.getMe();
    setUser(data.user);
    setActiveOrganization(data.activeOrganization);
    setOrganizations(data.organizations || []);
    setActiveOrganizationHeader(data.activeOrganization?.organizationId || null);
    return data;
  }, []);

  const value = useMemo(
    () => ({
      user,
      activeOrganization,
      organizations,
      isAuthenticated: Boolean(user && activeOrganization),
      isInitializing,
      login,
      logout,
      switchOrganization,
      refreshMe,
      clearSessionState,
    }),
    [
      user,
      activeOrganization,
      organizations,
      isInitializing,
      login,
      logout,
      switchOrganization,
      refreshMe,
      clearSessionState,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
