import {
  Activity,
  BarChart3,
  ClipboardCheck,
  ClipboardList,
  Clock,
  FolderOpen,
  GitBranch,
  GitPullRequest,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Plus,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { NotificationBell } from '../features/notifications/NotificationBell.jsx';
import { useAuth } from '../hooks/useAuth.js';
import { useOrganization } from '../hooks/useOrganization.js';
import { messageApi } from '../services/messageApi.js';
import { requirementApi } from '../services/requirementApi.js';
import { taskApi } from '../services/taskApi.js';
import { timeTrackingApi } from '../services/timeTrackingApi.js';

export function AppShellLayout() {
  const { user, activeOrganization, logout } = useAuth();
  const { hasPermission, currentDesignation } = useOrganization();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(() => localStorage.getItem('wf_sidebar_collapsed') === 'true');
  const [isHovered, setIsHovered] = useState(false);
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('platform-theme') === 'dark');
  const [isDesktopViewport, setIsDesktopViewport] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 769px)').matches : true
  );

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const mq = window.matchMedia('(min-width: 769px)');
    const onChange = (e) => {
      setIsDesktopViewport(e.matches);
      if (e.matches) setMobileMenuOpen(false);
    };
    setIsDesktopViewport(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (darkMode) {
      document.body.classList.add('dark-theme');
      localStorage.setItem('platform-theme', 'dark');
    } else {
      document.body.classList.remove('dark-theme');
      localStorage.setItem('platform-theme', 'light');
    }
  }, [darkMode]);

  const toggleCollapse = () => {
    setIsCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem('wf_sidebar_collapsed', String(next));
      return next;
    });
  };

  const isExpanded = mobileMenuOpen || !isCollapsed || isHovered;
  const isManager = hasPermission('task:create');

  const reviewBadgeQuery = useQuery({
    queryKey: ['tasks', activeOrganization?.organizationId, 'nav-review-badge'],
    queryFn: () => taskApi.listTasks({ limit: 50, createdByMe: 'true' }),
    enabled: Boolean(activeOrganization?.organizationId && isManager),
    staleTime: 20_000,
  });

  const requirementsBadgeQuery = useQuery({
    queryKey: ['requirements', activeOrganization?.organizationId, 'nav-incoming-badge'],
    queryFn: () => requirementApi.listRequirements({ scope: 'assigned_to_me', limit: 50 }),
    enabled: Boolean(activeOrganization?.organizationId),
    staleTime: 20_000,
  });

  const messagesBadgeQuery = useQuery({
    queryKey: ['messages', activeOrganization?.organizationId, 'conversations'],
    queryFn: () => messageApi.listConversations(),
    enabled: Boolean(activeOrganization?.organizationId),
    staleTime: 15_000,
  });

  const canTrackTime = hasPermission('time:track');
  const activeTimersQuery = useQuery({
    queryKey: ['active-timers', activeOrganization?.organizationId],
    queryFn: () => timeTrackingApi.getMyActiveTimers(),
    enabled: Boolean(activeOrganization?.organizationId && canTrackTime),
    refetchInterval: 30_000,
  });

  const pendingReviewCount = (reviewBadgeQuery.data?.data || []).filter(
    (t) => t.status === 'submitted' || t.status === 'under_review'
  ).length;

  const openRequestsCount = (requirementsBadgeQuery.data?.data || []).filter(
    (r) => !['fulfilled', 'rejected', 'cancelled'].includes(r.status)
  ).length;

  const unreadMessagesCount = messagesBadgeQuery.data?.totalUnread || 0;
  const activeTimer = (activeTimersQuery.data || [])[0] || null;
  const canViewManagerAnalytics = hasPermission('report:manager');
  const canViewMyMetrics = hasPermission('report:employee');
  const canViewAuditLogs = hasPermission('audit:read');

  const workflowNavItems = [
    { to: '/workflow/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/workflow/tasks', label: 'Tasks', icon: ClipboardList },
    { to: '/workflow/files', label: 'Files', icon: FolderOpen },
    {
      to: '/workflow/requirements',
      label: 'Requests',
      icon: GitPullRequest,
      badge: openRequestsCount,
      badgeBg: '#D97706',
    },
    {
      to: '/workflow/messages',
      label: 'Messages',
      icon: MessageSquare,
      badge: unreadMessagesCount,
      badgeBg: '#DC2626',
    },
    ...(isManager
      ? [
          {
            to: '/workflow/reviews',
            label: 'Review Queue',
            icon: ClipboardCheck,
            badge: pendingReviewCount,
            badgeBg: '#0284C7',
          },
        ]
      : []),
    ...(canViewManagerAnalytics
      ? [{ to: '/workflow/analytics', label: 'Analytics', icon: BarChart3 }]
      : []),
    ...(canViewMyMetrics
      ? [{ to: '/workflow/productivity', label: 'My Metrics', icon: Activity }]
      : []),
    ...(canViewAuditLogs
      ? [{ to: '/workflow/audit-logs', label: 'Audit Logs', icon: ShieldCheck }]
      : []),
  ];

  const handleLogout = async () => {
    await logout();
    navigate('/', { replace: true });
  };

  const renderSidebarContent = (onClickItem, forceExpanded = false) => {
    const showExpanded = forceExpanded || isExpanded;
    const initials = user?.name ? user.name.substring(0, 2).toUpperCase() : 'WF';

    return (
      <>
        {/* Header Brand (matches Core HRMS Sidebar) */}
        <div
          style={{
            justifyContent: !showExpanded ? 'center' : 'flex-start',
            padding: !showExpanded ? '10px 0' : '12px 14px',
            gap: '10px',
            borderBottom: '1px solid var(--border-glass, rgba(226, 232, 240, 0.85))',
            minHeight: '54px',
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
          }}
        >
          {!forceExpanded && (
            <button
              type="button"
              onClick={toggleCollapse}
              className="wf-collapse-btn"
              title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{
                  transition: 'transform 0.2s ease',
                  transform: isCollapsed ? 'rotate(0deg)' : 'rotate(180deg)',
                }}
              >
                <polyline points="9 18 15 12 9 6" />
              </svg>
            </button>
          )}

          <div
            style={{
              width: '30px',
              height: '30px',
              borderRadius: '8px',
              background: '#2563EB',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 2px 6px rgba(37, 99, 235, 0.24)',
              flexShrink: 0,
            }}
          >
            <GitBranch size={15} color="#ffffff" />
          </div>

          {showExpanded && (
            <div style={{ minWidth: 0, flex: 1 }}>
              <h2
                style={{
                  fontSize: '14px',
                  fontWeight: 700,
                  margin: 0,
                  color: 'var(--text-primary, #0f172a)',
                  letterSpacing: '-0.2px',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                Workflow
              </h2>
              <span
                style={{
                  fontSize: '9.5px',
                  fontWeight: 700,
                  color: '#2563EB',
                  letterSpacing: '0.7px',
                  textTransform: 'uppercase',
                  display: 'block',
                  marginTop: '1px',
                }}
              >
                {activeOrganization?.name || 'TASKS & OPS'}
              </span>
            </div>
          )}

          {forceExpanded && (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="ml-auto rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              aria-label="Close menu"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Nav Sections matching Core HRMS */}
        <nav style={{ overflowY: 'auto', flex: 1, padding: '8px 4px' }}>
          <div style={{ marginBottom: '10px' }}>
            {showExpanded && (
              <div
                style={{
                  fontSize: '10px',
                  fontWeight: 700,
                  color: 'var(--text-muted, #64748b)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  padding: '4px 12px 4px 12px',
                }}
              >
                MODULES
              </div>
            )}
            <Link
              to="/"
              onClick={onClickItem}
              className="wf-nav-item"
              style={{ justifyContent: !showExpanded ? 'center' : 'flex-start' }}
              title={!showExpanded ? 'Platform Hub' : undefined}
            >
              <Home size={15} className="wf-nav-icon shrink-0" />
              {showExpanded && <span>Platform Hub</span>}
            </Link>
          </div>

          <div>
            {showExpanded ? (
              <div
                style={{
                  fontSize: '10px',
                  fontWeight: 700,
                  color: 'var(--text-muted, #64748b)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  padding: '4px 12px 4px 12px',
                }}
              >
                WORKFLOW
              </div>
            ) : (
              <div
                style={{
                  margin: '6px 10px',
                  borderTop: '1px solid var(--border-glass, rgba(226, 232, 240, 0.8))',
                }}
              />
            )}

            {workflowNavItems.map(({ to, label, icon: Icon, badge, badgeBg }) => {
              const hasBadge = badge > 0;
              return (
                <NavLink
                  key={to}
                  to={to}
                  onClick={onClickItem}
                  className={({ isActive }) => `wf-nav-item ${isActive ? 'active' : ''}`}
                  style={{ justifyContent: !showExpanded ? 'center' : 'flex-start' }}
                  title={!showExpanded ? label : undefined}
                >
                  <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Icon size={15} className="wf-nav-icon shrink-0" />
                    {!showExpanded && hasBadge && (
                      <span
                        style={{
                          position: 'absolute',
                          top: '-6px',
                          right: '-8px',
                          background: badgeBg || '#DC2626',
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
                        {badge > 9 ? '9+' : badge}
                      </span>
                    )}
                  </div>
                  {showExpanded && <span>{label}</span>}
                  {showExpanded && hasBadge && (
                    <span
                      style={{
                        marginLeft: 'auto',
                        background: badgeBg || '#DC2626',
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
                      {badge > 99 ? '99+' : badge}
                    </span>
                  )}
                </NavLink>
              );
            })}

            {!forceExpanded && isDesktopViewport && (
              <div style={{ marginTop: '6px' }}>
                <NotificationBell variant="sidebar" expanded={showExpanded} />
              </div>
            )}

            {activeTimer && (
              <Link
                to={`/workflow/tasks/${activeTimer.taskId}?tab=time`}
                onClick={onClickItem}
                className="wf-nav-item"
                style={{
                  justifyContent: !showExpanded ? 'center' : 'flex-start',
                  marginTop: '6px',
                  background: 'rgba(22, 163, 74, 0.1)',
                  borderColor: 'rgba(22, 163, 74, 0.24)',
                  color: '#15803d',
                }}
                title={`Active timer: ${activeTimer.task?.taskNumber || 'Timer'} (${activeTimer.effectiveMinutes ?? 0}m)`}
              >
                <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-emerald-600" />
                {showExpanded && (
                  <>
                    <span className="font-mono text-xs font-semibold">
                      {activeTimer.task?.taskNumber || 'Timer'}
                    </span>
                    <span className="ml-auto text-xs font-bold">
                      {activeTimer.effectiveMinutes ?? 0}m
                    </span>
                  </>
                )}
              </Link>
            )}
          </div>
        </nav>

        {/* Bottom Profile & Quick Controls matching Core HRMS */}
        <div
          style={{
            padding: '12px 14px',
            borderTop: '1px solid var(--border-glass, rgba(226, 232, 240, 0.85))',
            background: 'var(--bg-glass, rgba(255, 255, 255, 0.45))',
            borderBottomLeftRadius: '12px',
            borderBottomRightRadius: '12px',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: !showExpanded ? 'center' : 'space-between',
              gap: '10px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
              <div
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '50%',
                  background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
                  color: '#ffffff',
                  fontSize: '12px',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                {initials}
              </div>
              {showExpanded && (
                <div style={{ minWidth: 0 }}>
                  <span
                    style={{
                      fontSize: '12.5px',
                      fontWeight: 600,
                      color: 'var(--text-primary, #0f172a)',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      display: 'block',
                    }}
                  >
                    {user?.name || 'User'}
                  </span>
                  <span
                    style={{
                      fontSize: '10px',
                      color: 'var(--text-muted, #64748b)',
                      fontWeight: 600,
                      display: 'block',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                    title={currentDesignation || (isManager ? 'Manager' : 'Employee')}
                  >
                    {currentDesignation || (isManager ? 'Manager' : 'Employee')}
                  </span>
                </div>
              )}
            </div>

            {showExpanded && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                <button
                  type="button"
                  onClick={() => setDarkMode((prev) => !prev)}
                  title={darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-muted, #64748b)',
                    cursor: 'pointer',
                    width: '28px',
                    height: '28px',
                    borderRadius: '8px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {darkMode ? <Sun size={15} /> : <Moon size={15} />}
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  title="Back to Platform Hub"
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-muted, #64748b)',
                    cursor: 'pointer',
                    width: '28px',
                    height: '28px',
                    borderRadius: '8px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <LogOut size={15} />
                </button>
              </div>
            )}
          </div>
        </div>
      </>
    );
  };

  return (
    <div className="min-h-screen text-slate-900" style={{ background: 'transparent' }}>
      <div className="flex min-h-screen">
        {/* Desktop Floating Glassmorphic Sidebar (Matches Core HRMS) */}
        <aside
          className={`wf-sidebar ${isCollapsed ? 'collapsed' : ''} ${isHovered ? 'hover-expanded' : ''}`}
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
        >
          {renderSidebarContent(undefined, false)}
        </aside>

        {/* Mobile Sidebar Drawer */}
        {mobileMenuOpen && !isDesktopViewport && (
          <div className="fixed inset-0 z-40 flex">
            <div
              className="fixed inset-0 bg-slate-900/40"
              onClick={() => setMobileMenuOpen(false)}
            />
            <div
              className="relative z-50 flex w-64 flex-col shadow-xl backdrop-blur-lg"
              style={{
                background: 'var(--glass-bg, rgba(255, 255, 255, 0.88))',
                borderRight: '1px solid var(--border-subtle, #e2e8f0)',
              }}
            >
              {renderSidebarContent(() => setMobileMenuOpen(false), true)}
            </div>
          </div>
        )}

        {/* Main Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          {!isDesktopViewport && (
            <header className="wf-top-header flex items-center justify-between gap-3 px-3.5 py-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(true)}
                  className="glass-btn rounded-lg p-1.5 text-slate-700"
                  aria-label="Open menu"
                >
                  <Menu className="h-5 w-5" />
                </button>

                <div className="flex items-center gap-2 min-w-0">
                  <span className="truncate text-sm font-bold" style={{ color: 'var(--text-primary, #0f172a)' }}>
                    {activeOrganization?.name || 'Hydro Materials'}
                  </span>
                  <span
                    className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase"
                    style={{
                      background: 'rgba(37, 99, 235, 0.1)',
                      color: 'var(--accent-primary, #2563EB)',
                      border: '1px solid rgba(37, 99, 235, 0.22)',
                    }}
                  >
                    {currentDesignation || (isManager ? 'Manager' : 'Employee')}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {activeTimer && (
                  <Link
                    to={`/workflow/tasks/${activeTimer.taskId}?tab=time`}
                    className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800"
                  >
                    <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-600" />
                    <Clock className="h-3 w-3" />
                    <span className="font-mono font-semibold">{activeTimer.effectiveMinutes ?? 0}m</span>
                  </Link>
                )}
                {isManager && (
                  <Link
                    to="/workflow/tasks?new=1"
                    className="glass-btn-primary inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-white"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Task
                  </Link>
                )}
                <Link
                  to="/workflow/messages"
                  className="glass-btn relative inline-flex items-center justify-center rounded-lg p-2 text-slate-700"
                  aria-label="Messages"
                >
                  <MessageSquare className="h-4 w-4" />
                  {unreadMessagesCount > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                      {unreadMessagesCount > 99 ? '99+' : unreadMessagesCount}
                    </span>
                  )}
                </Link>
                <NotificationBell variant="topbar" />
              </div>
            </header>
          )}

          <main className="wf-main-canvas">
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  );
}
