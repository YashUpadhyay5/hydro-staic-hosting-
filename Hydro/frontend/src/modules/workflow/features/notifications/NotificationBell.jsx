import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck, Settings2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { io as createSocketClient } from 'socket.io-client';
import { Button } from '../../components/common/Button.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { useOrganization } from '../../hooks/useOrganization.js';
import { getAuthToken } from '../../services/apiClient.js';
import { collaborationApi } from '../../services/collaborationApi.js';
import { formatDateTime } from '../../utils/fileHelpers.js';

export function NotificationBell({ variant = 'topbar', expanded = true }) {
  const { user } = useAuth();
  const { activeOrganization } = useOrganization();
  const orgId = activeOrganization?.organizationId;
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [open, setOpen] = useState(false);
  const [showPrefs, setShowPrefs] = useState(false);

  const notificationsQuery = useQuery({
    queryKey: ['notifications', orgId],
    queryFn: () => collaborationApi.listNotifications({ limit: 20 }),
    enabled: Boolean(user?.id && orgId),
  });

  const prefsQuery = useQuery({
    queryKey: ['notification-preferences', orgId],
    queryFn: () => collaborationApi.getNotificationPreferences(),
    enabled: Boolean(user?.id && orgId && open && showPrefs),
  });

  useEffect(() => {
    const token = getAuthToken();
    if (!user?.id || !orgId || !token) return undefined;

    const socketUrl = import.meta.env.VITE_SOCKET_URL || undefined;
    const socket = createSocketClient(socketUrl, {
      path: '/workflow-socket.io',
      auth: { token, organizationId: orgId },
      transports: ['websocket', 'polling'],
    });

    socket.on('notification:new', () => {
      queryClient.invalidateQueries({ queryKey: ['notifications', orgId] });
      queryClient.invalidateQueries({ queryKey: ['requirements', orgId] });
    });

    const invalidateMessages = () => {
      queryClient.invalidateQueries({ queryKey: ['messages', orgId, 'conversations'] });
    };
    socket.on('chat:message', invalidateMessages);
    socket.on('chat:read', invalidateMessages);
    socket.on('chat:deleted', invalidateMessages);

    return () => {
      socket.disconnect();
    };
  }, [user?.id, orgId, queryClient]);

  const markReadMutation = useMutation({
    mutationFn: (id) => collaborationApi.markNotificationRead(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications', orgId] }),
  });

  const markAllMutation = useMutation({
    mutationFn: () => collaborationApi.markAllNotificationsRead(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications', orgId] }),
  });

  const updatePrefsMutation = useMutation({
    mutationFn: (payload) => collaborationApi.updateNotificationPreferences(payload),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notification-preferences', orgId] }),
  });

  const items = notificationsQuery.data?.data?.items || [];
  const unreadCount = notificationsQuery.data?.data?.unreadCount || 0;
  const prefs = prefsQuery.data;

  const handleNotificationClick = async (n) => {
    if (!n.isRead) {
      await markReadMutation.mutateAsync(n.id);
    }
    setOpen(false);
    if (n.actionUrl) {
      navigate(n.actionUrl);
    }
  };

  const isSidebar = variant === 'sidebar';

  return (
    <div className="relative">
      {isSidebar ? (
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className={`wf-nav-item w-full text-left ${open ? 'active' : ''}`}
          style={{
            justifyContent: !expanded ? 'center' : 'flex-start',
            width: 'calc(100% - 12px)',
          }}
          title={!expanded ? `Notifications (${unreadCount})` : undefined}
          aria-label="Notifications"
        >
          <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
            <Bell size={15} className="wf-nav-icon shrink-0" />
            {!expanded && unreadCount > 0 && (
              <span
                style={{
                  position: 'absolute',
                  top: '-6px',
                  right: '-8px',
                  background: '#DC2626',
                  color: '#ffffff',
                  width: '15px',
                  height: '15px',
                  borderRadius: '50%',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '9px',
                  fontWeight: 700,
                }}
              >
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </div>
          {expanded && <span>Notifications</span>}
          {expanded && unreadCount > 0 && (
            <span
              style={{
                marginLeft: 'auto',
                background: '#DC2626',
                color: '#ffffff',
                fontSize: '11px',
                fontWeight: 700,
                minWidth: '19px',
                height: '19px',
                padding: '0 5px',
                borderRadius: '9999px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className="glass-btn relative inline-flex items-center justify-center rounded-lg border border-slate-200 p-2 text-slate-700"
          aria-label="Notifications"
        >
          <Bell className="h-4 w-4" />
          {unreadCount > 0 && (
            <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </button>
      )}

      {open && (
        <div
          className={
            isSidebar
              ? 'fixed bottom-4 left-[76px] z-[120] w-80 rounded-xl border border-slate-200 bg-white shadow-2xl sm:left-[246px] sm:w-96'
              : 'absolute right-0 z-50 mt-2 w-80 rounded-xl border border-slate-200 bg-white shadow-xl sm:w-96'
          }
          style={{
            background: 'var(--glass-bg-elevated, rgba(255, 255, 255, 0.92))',
            backdropFilter: 'var(--glass-blur, blur(18px) saturate(170%))',
            WebkitBackdropFilter: 'var(--glass-blur, blur(18px) saturate(170%))',
          }}
        >
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
            <span className="text-sm font-semibold text-slate-900">Notifications</span>
            <div className="flex items-center gap-2">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => markAllMutation.mutate()}
                  className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  Mark all read
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowPrefs((prev) => !prev)}
                className="rounded p-1 text-slate-500 hover:bg-slate-100"
                title="Notification preferences"
              >
                <Settings2 className="h-4 w-4" />
              </button>
            </div>
          </div>

          {showPrefs && prefs && (
            <div className="space-y-2 border-b border-slate-200 bg-slate-50 px-4 py-3 text-xs">
              <p className="font-semibold text-slate-700">Delivery Preferences</p>
              <label className="flex items-center justify-between">
                <span>In-app notifications</span>
                <input
                  type="checkbox"
                  checked={prefs.inAppEnabled}
                  onChange={(e) =>
                    updatePrefsMutation.mutate({ inAppEnabled: e.target.checked })
                  }
                />
              </label>
              <label className="flex items-center justify-between">
                <span>Email notifications</span>
                <input
                  type="checkbox"
                  checked={prefs.emailEnabled}
                  onChange={(e) =>
                    updatePrefsMutation.mutate({ emailEnabled: e.target.checked })
                  }
                />
              </label>
            </div>
          )}

          <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto custom-scrollbar">
            {items.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-slate-500">
                No notifications yet.
              </p>
            ) : (
              items.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => handleNotificationClick(n)}
                  className={`block w-full px-4 py-2.5 text-left transition hover:bg-slate-50 ${
                    n.isRead ? '' : 'bg-indigo-50/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">{n.title}</span>
                    {!n.isRead && <span className="h-2 w-2 shrink-0 rounded-full bg-indigo-600" />}
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-xs text-slate-600">{n.body}</p>
                  <p className="mt-1 text-[10px] text-slate-400">
                    {formatDateTime(n.createdAt)}
                  </p>
                </button>
              ))
            )}
          </div>

          <div className="border-t border-slate-200 px-4 py-2 text-right">
            <Button size="sm" variant="secondary" onClick={() => setOpen(false)}>
              Close
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
