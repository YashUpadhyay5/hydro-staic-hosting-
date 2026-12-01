import React from 'react';
import { Link } from 'react-router-dom';
import { api } from '../services/api';
import { filterSidebarItemForRole, getModuleConfig } from '../moduleScopes';

const prefetchViewChunk = (viewId) => {
    switch (viewId) {
        case 'leaves-view': 
            import('./views/LeavesView'); 
            api.getLeaves().catch(() => {});
            break;
        case 'expenses-view': import('./views/ExpensesView'); break;
        case 'payroll-view': import('./views/PayrollView/index.jsx'); break;
        case 'operations-dashboard-view': import('./views/OperationsDashboardView'); break;
        case 'live-tracking-view': import('./views/LiveTrackingView'); break;
        case 'route-replay-view': import('./views/RouteReplayView'); break;
        case 'geofence-view': import('./views/GeofenceView'); break;
        case 'site-info-view': import('./views/SiteInfoView'); break;
        case 'documents-view': import('./views/DocumentsView'); break;
        case 'media-view': import('./views/MediaView'); break;
        case 'notifications-view': import('./views/NotificationCenter/NotificationCenter'); break;
        case 'whatsapp-settings-view': import('./views/WhatsAppNotificationSettingsView'); break;
        case 'settings-view': import('./views/SettingsView'); break;
        default: break;
    }
};

export default function Sidebar({ adminUser, moduleId = 'core-hrms', currentView, trackingOrigin, onViewChange, onLogout, theme = 'light', onToggleTheme, isSidebarOpen, isCollapsed, onToggleCollapse, badgeCounts = {}, onClose }) {
    const [isHovered, setIsHovered] = React.useState(false);
    const activeModule = getModuleConfig(moduleId);

    const navSections = [
        {
            title: 'MODULES',
            items: [
                { id: 'platform-hub', label: 'Platform Hub', icon: 'fa-house', isExternal: true, path: '/' }
            ]
        },
        {
            title: activeModule.label.toUpperCase(),
            items: activeModule.items
        }
    ];

    const isExpanded = isSidebarOpen || !isCollapsed || isHovered;

    // Determine parent route if viewing sub-views
    const effectiveActiveView = currentView === 'employee-tracking-view'
        ? (trackingOrigin || 'attendance-view')
        : (currentView === 'leave-balances-view' || currentView === 'leave-balance-detail-view') ? 'leaves-view'
            : currentView === 'weekend-shifts-view' ? 'attendance-view'
                : currentView === 'regularization-view' ? 'dashboard-view' : currentView;

    const filterItem = (item) => filterSidebarItemForRole(item, adminUser);

    return (
        <aside 
            className={`sidebar glass ${isSidebarOpen ? 'open' : ''} ${isCollapsed ? 'collapsed' : ''} ${isHovered ? 'hover-expanded' : ''}`} 
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => setIsHovered(false)}
            style={{ position: 'relative', overflow: 'visible', zIndex: 50 }}
        >
            {/* Sidebar Brand Header (Matches Invoice Extractor) */}
            <div className="sidebar-header" style={{ justifyContent: !isExpanded ? 'center' : 'flex-start', padding: !isExpanded ? '10px 0' : '12px 14px', gap: '10px', borderBottom: '1px solid var(--border-glass)', minHeight: '52px', position: 'relative' }}>
                {/* Floating Arrow Collapse Button (Matches Invoice Extractor) */}
                <div 
                    onClick={(e) => {
                        e.stopPropagation();
                        onToggleCollapse();
                    }}
                    style={{
                        position: 'absolute',
                        top: '14px',
                        right: '-12px',
                        width: '24px',
                        height: '24px',
                        borderRadius: '50%',
                        background: '#ffffff',
                        border: '1px solid #e2e8f0',
                        color: '#475569',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        boxShadow: '0 4px 12px rgba(0, 0, 0, 0.15), 0 2px 4px rgba(0, 0, 0, 0.08)',
                        zIndex: 1000,
                        padding: 0,
                        transition: 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
                    }}
                    className="sidebar-collapse-btn"
                    title={isCollapsed ? "Stop shrink & keep open" : "Collapse sidebar"}
                    onMouseEnter={(e) => {
                        e.currentTarget.style.transform = 'scale(1.1)';
                        e.currentTarget.style.color = '#2563eb';
                        e.currentTarget.style.borderColor = '#cbd5e1';
                    }}
                    onMouseLeave={(e) => {
                        e.currentTarget.style.transform = 'scale(1)';
                        e.currentTarget.style.color = '#475569';
                        e.currentTarget.style.borderColor = '#e2e8f0';
                    }}
                >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ transition: 'transform 0.2s ease', transform: isCollapsed ? 'rotate(0deg)' : 'rotate(180deg)' }}>
                        <polyline points="9 18 15 12 9 6" />
                    </svg>
                </div>
                <div style={{ width: '30px', height: '30px', borderRadius: '8px', background: activeModule.headerBg, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 2px 6px rgba(37, 99, 235, 0.22)', flexShrink: 0 }}>
                    <i className={`fa-solid ${activeModule.headerIcon}`} style={{ fontSize: '13.5px', color: '#ffffff' }}></i>
                </div>
                {isExpanded && (
                    <div style={{ minWidth: 0, flex: 1 }}>
                        <h2 style={{ fontSize: '14px', fontWeight: 700, margin: 0, color: 'var(--text-primary)', letterSpacing: '-0.2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {activeModule.label}
                        </h2>
                        <span style={{ fontSize: '9.5px', fontWeight: 700, color: activeModule.headerBg, letterSpacing: '0.7px', textTransform: 'uppercase', display: 'block', marginTop: '1px' }}>
                            {activeModule.subtitle}
                        </span>
                    </div>
                )}
                {onClose && (
                    <button 
                        type="button" 
                        onClick={onClose} 
                        className="sidebar-mobile-close-btn"
                        aria-label="Close menu"
                        style={{
                            marginLeft: 'auto',
                            background: 'transparent',
                            border: 'none',
                            color: 'var(--text-muted, #64748b)',
                            fontSize: '18px',
                            cursor: 'pointer',
                            padding: '4px 8px',
                            display: 'none'
                        }}
                    >
                        <i className="fa-solid fa-xmark"></i>
                    </button>
                )}
            </div>

            {/* Nav Menu with Categorized Sections */}
            <nav className="sidebar-nav custom-scrollbar" style={{ overflowY: 'auto', flex: 1, padding: '6px 6px' }}>
                {navSections.map((sec, idx) => {
                    const visibleItems = sec.items.filter(filterItem);
                    if (visibleItems.length === 0) return null;

                    return (
                        <div key={sec.title} className="sidebar-section" style={{ marginBottom: '8px' }}>
                            {isExpanded ? (
                                <div className="sidebar-section-title" style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em', padding: '4px 8px 2px 8px', margin: idx === 0 ? '0' : '4px 0 2px 0' }}>
                                    {sec.title}
                                </div>
                            ) : (
                                idx > 0 && <div className="nav-separator" style={{ margin: '6px 8px', borderTop: '1px solid var(--border-glass)' }}></div>
                            )}

                            {visibleItems.map(item => {
                                const badgeCount = Number(badgeCounts[item.id] || 0);
                                const hasBadge = badgeCount > 0;
                                const badgeTheme = item.id === 'leaves-view'
                                    ? { bg: '#D97706', shadow: 'rgba(217, 119, 6, 0.28)' }
                                    : item.id === 'expenses-view'
                                    ? { bg: '#0284C7', shadow: 'rgba(2, 132, 199, 0.28)' }
                                    : { bg: '#DC2626', shadow: 'rgba(220, 38, 38, 0.28)' };

                                if (item.isExternal) {
                                    return (
                                        <Link 
                                            key={item.id} 
                                            to={item.path} 
                                            className={`nav-item ${item.isDesktopOnly ? 'desktop-only-inline' : ''}`} 
                                            onClick={() => onClose && onClose()}
                                            title={!isExpanded ? item.label : undefined}
                                        >
                                            <div className="nav-icon-box" style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                                                <i className={`fa-solid ${item.icon}`}></i>
                                                {!isExpanded && hasBadge && (
                                                    <span 
                                                        className="nav-badge-dot"
                                                        style={{
                                                            position: 'absolute',
                                                            top: '-5px',
                                                            right: '-7px',
                                                            background: badgeTheme.bg,
                                                            color: '#ffffff',
                                                            width: '14px',
                                                            height: '14px',
                                                            borderRadius: '50%',
                                                            display: 'inline-flex',
                                                            alignItems: 'center',
                                                            justifyContent: 'center',
                                                            fontSize: '9px',
                                                            fontWeight: 700,
                                                            boxShadow: `0 2px 5px ${badgeTheme.shadow}`
                                                        }}
                                                    >
                                                        {badgeCount > 9 ? '9+' : badgeCount}
                                                    </span>
                                                )}
                                            </div>
                                            {isExpanded && <span>{item.label}</span>}
                                            {isExpanded && hasBadge && (
                                                <span 
                                                    className="nav-badge-pill"
                                                    style={{
                                                        marginLeft: 'auto',
                                                        background: badgeTheme.bg,
                                                        color: '#ffffff',
                                                        fontSize: '11px',
                                                        fontWeight: 700,
                                                        width: '18px',
                                                        height: '18px',
                                                        borderRadius: '50%',
                                                        display: 'inline-flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'center',
                                                        boxShadow: `0 2px 5px ${badgeTheme.shadow}`,
                                                        flexShrink: 0
                                                    }}
                                                >
                                                    {badgeCount > 99 ? '99+' : badgeCount}
                                                </span>
                                            )}
                                        </Link>
                                    );
                                }

                                const targetViewId = item.targetView || item.id;
                                const isActive = currentView === targetViewId || item.id === effectiveActiveView || targetViewId === effectiveActiveView;
                                return (
                                    <a 
                                        key={item.id}
                                        href="#" 
                                        className={`nav-item ${isActive ? 'active' : ''} ${item.isDesktopOnly ? 'desktop-only-inline' : ''}`}
                                        onMouseEnter={() => prefetchViewChunk(targetViewId)}
                                        onClick={(e) => {
                                            e.preventDefault();
                                            onViewChange(targetViewId);
                                            if (onClose) onClose();
                                        }}
                                        title={!isExpanded ? item.label : undefined}
                                    >
                                        <div className="nav-icon-box" style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                                            <i className={`fa-solid ${item.icon}`}></i>
                                            {!isExpanded && hasBadge && (
                                                <span 
                                                    className="nav-badge-dot"
                                                    style={{
                                                        position: 'absolute',
                                                        top: '-5px',
                                                        right: '-7px',
                                                        background: badgeTheme.bg,
                                                        color: '#ffffff',
                                                        width: '14px',
                                                        height: '14px',
                                                        borderRadius: '50%',
                                                        display: 'inline-flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'center',
                                                        fontSize: '9px',
                                                        fontWeight: 700,
                                                        boxShadow: `0 2px 5px ${badgeTheme.shadow}`
                                                    }}
                                                >
                                                    {badgeCount > 9 ? '9+' : badgeCount}
                                                </span>
                                            )}
                                        </div>
                                        {isExpanded && <span>{item.label}</span>}
                                        {isExpanded && hasBadge && (
                                            <span 
                                                className="nav-badge-pill"
                                                style={{
                                                    marginLeft: 'auto',
                                                    background: badgeTheme.bg,
                                                    color: '#ffffff',
                                                    fontSize: '11px',
                                                    fontWeight: 700,
                                                    width: '18px',
                                                    height: '18px',
                                                    borderRadius: '50%',
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                    boxShadow: `0 2px 5px ${badgeTheme.shadow}`,
                                                    flexShrink: 0
                                                }}
                                            >
                                                {badgeCount > 99 ? '99+' : badgeCount}
                                            </span>
                                        )}
                                    </a>
                                );
                            })}
                        </div>
                    );
                })}
            </nav>

            {/* Compact Footer Profile Card (Matches Mobile Mockup) */}
            <div className="sidebar-footer" style={{ padding: '12px 14px', borderTop: '1px solid var(--border-glass)', background: 'var(--bg-glass)' }}>
                <div className="admin-profile" style={{ display: 'flex', alignItems: 'center', justifyContent: !isExpanded ? 'center' : 'space-between', gap: '10px', margin: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                        <div className="avatar" style={{ width: '34px', height: '34px', borderRadius: '50%', background: '#2563eb', color: '#ffffff', fontSize: '12.5px', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                            {adminUser?.name ? adminUser.name.substring(0, 3).toUpperCase() : 'AA1'}
                        </div>
                        {isExpanded && (
                            <div className="admin-info" style={{ minWidth: 0 }}>
                                <span id="admin-name" style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', display: 'block' }}>
                                    {adminUser?.name || 'AA1'}
                                </span>
                                <span style={{ fontSize: '10px', color: 'var(--text-muted, #64748b)', fontWeight: 600, display: 'block' }}>
                                    Admin
                                </span>
                            </div>
                        )}
                    </div>
                    {isExpanded && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                            {onToggleTheme && (
                                <button
                                    type="button"
                                    onClick={onToggleTheme}
                                    title={theme === 'light' ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
                                    aria-label={theme === 'light' ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
                                    style={{
                                        background: 'transparent',
                                        border: 'none',
                                        color: 'var(--text-muted, #64748b)',
                                        cursor: 'pointer',
                                        width: '30px',
                                        height: '30px',
                                        borderRadius: '8px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        transition: 'color 0.15s ease, background 0.15s ease'
                                    }}
                                    onMouseEnter={(e) => {
                                        e.currentTarget.style.color = 'var(--accent-primary, #2563EB)';
                                        e.currentTarget.style.background = 'var(--hover-bg, #F1F5F9)';
                                    }}
                                    onMouseLeave={(e) => {
                                        e.currentTarget.style.color = 'var(--text-muted, #64748b)';
                                        e.currentTarget.style.background = 'transparent';
                                    }}
                                >
                                    <i className={`fa-solid ${theme === 'light' ? 'fa-moon' : 'fa-sun'}`} style={{ fontSize: '15px' }}></i>
                                </button>
                            )}
                            <button 
                                type="button"
                                onClick={onLogout}
                                title="Sign out of HRMS"
                                aria-label="Sign out of HRMS"
                                style={{
                                    background: 'transparent',
                                    border: 'none',
                                    color: 'var(--text-muted, #64748b)',
                                    cursor: 'pointer',
                                    width: '30px',
                                    height: '30px',
                                    borderRadius: '8px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    transition: 'color 0.15s ease, background 0.15s ease'
                                }}
                                onMouseEnter={(e) => {
                                    e.currentTarget.style.color = '#DC2626';
                                    e.currentTarget.style.background = 'rgba(220, 38, 38, 0.08)';
                                }}
                                onMouseLeave={(e) => {
                                    e.currentTarget.style.color = 'var(--text-muted, #64748b)';
                                    e.currentTarget.style.background = 'transparent';
                                }}
                            >
                                <i className="fa-solid fa-arrow-right-from-bracket" style={{ fontSize: '15px' }}></i>
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </aside>
    );
}
