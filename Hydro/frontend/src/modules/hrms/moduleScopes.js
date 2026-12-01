// Shared presentation metadata and route mapping for the three HRMS modules.
// All views remain interconnected inside HrmsModule while presenting focused sidebars.

export const HRMS_MODULES = [
    {
        id: 'core-hrms',
        label: 'Core HRMS',
        subtitle: 'WORKFORCE & PAYROLL',
        basePath: '/core-hrms',
        defaultView: 'dashboard-view',
        headerIcon: 'fa-users-gear',
        headerBg: '#2563eb',
        items: [
            { id: 'dashboard-view', label: 'Dashboard', icon: 'fa-chart-pie' },
            { id: 'employees-view', label: 'Employees', icon: 'fa-user-group' },
            { id: 'attendance-view', label: 'Attendance', icon: 'fa-clock-rotate-left' },
            { id: 'leaves-view', label: 'Leaves', icon: 'fa-calendar-days' },
            { id: 'documents-view', label: 'Documents', icon: 'fa-folder' },
            { id: 'payroll-view', label: 'Payroll', icon: 'fa-money-check-dollar' }
        ],
        extraViews: [
            'add-employee-view',
            'weekend-shifts-view',
            'leave-balances-view',
            'leave-balance-detail-view',
            'employee-tracking-view',
            'regularization-view'
        ]
    },
    {
        id: 'operations',
        label: 'Operations',
        subtitle: 'FIELD & EXPENSES',
        basePath: '/operations',
        defaultView: 'operations-dashboard-view',
        headerIcon: 'fa-location-dot',
        headerBg: '#0284c7',
        items: [
            { id: 'operations-dashboard-view', label: 'Dashboard', icon: 'fa-chart-pie' },
            { id: 'live-tracking-view', label: 'Live Tracking', icon: 'fa-location-dot' },
            { id: 'route-replay-view', label: 'Route Replay', icon: 'fa-route' },
            { id: 'geofence-view', label: 'Geofence', icon: 'fa-draw-polygon' },
            { id: 'site-info-view', label: 'Site Info', icon: 'fa-city' },
            { id: 'expenses-view', label: 'Expenses', icon: 'fa-file-invoice-dollar' }
        ],
        extraViews: []
    },
    {
        id: 'organization',
        label: 'Organization',
        subtitle: 'MEDIA & ALERTS',
        basePath: '/organization',
        defaultView: 'media-view',
        headerIcon: 'fa-building',
        headerBg: '#7c3aed',
        items: [
            { id: 'media-view', label: 'Photos & Media', icon: 'fa-images' },
            { id: 'notifications-view', label: 'Notification Center', icon: 'fa-bell' },
            { id: 'whatsapp-settings-view', label: 'WhatsApp Summary', icon: 'fa-comment-dots' },
            { id: 'settings-view', label: 'Settings', icon: 'fa-sliders', isDesktopOnly: true }
        ],
        extraViews: []
    }
];

const MODULE_BY_ID = Object.fromEntries(HRMS_MODULES.map(m => [m.id, m]));

const VIEW_TO_MODULE = Object.fromEntries(
    HRMS_MODULES.flatMap(m =>
        [...m.items.map(i => i.id), ...(m.extraViews || [])].map(viewId => [viewId, m.id])
    )
);

const EXACT_SUBPATH_TO_VIEW = {
    '': null,
    '/': null,
    '/dashboard': 'dashboard-view',
    '/employees/addemp': 'add-employee-view',
    '/employees': 'employees-view',
    '/attendance/weekend-shifts': 'weekend-shifts-view',
    '/attendance': 'attendance-view',
    '/attendence': 'attendance-view',
    '/leaves/balances/detail': 'leave-balance-detail-view',
    '/leaves/balances': 'leave-balances-view',
    '/leaves': 'leaves-view',
    '/expenses': 'expenses-view',
    '/payroll': 'payroll-view',
    '/live-tracking': 'live-tracking-view',
    '/route-replay': 'route-replay-view',
    '/geofence': 'geofence-view',
    '/documents': 'documents-view',
    '/media': 'media-view',
    '/employee-tracking': 'employee-tracking-view',
    '/notifications': 'notifications-view',
    '/whatsapp-settings': 'whatsapp-settings-view',
    '/whatsapp': 'whatsapp-settings-view',
    '/site-info': 'site-info-view',
    '/regularization': 'regularization-view',
    '/settings': 'settings-view'
};

const VIEW_TITLES = {
    'dashboard-view': 'Overview',
    'operations-dashboard-view': 'Operations Overview',
    'employees-view': 'Employees',
    'add-employee-view': 'Employees',
    'attendance-view': 'Overview',
    'weekend-shifts-view': 'Attendance Logs',
    'leaves-view': 'Leave Management',
    'leave-balances-view': 'Leave Management',
    'leave-balance-detail-view': 'Leave Management',
    'regularization-view': 'Regularization — Registered Attendance',
    'expenses-view': 'Expenses & Claims',
    'payroll-view': 'Payroll & Salary Management',
    'live-tracking-view': 'Live Employee Tracking',
    'route-replay-view': 'Historical Route Replay',
    'geofence-view': 'Office Geofence Configuration',
    'documents-view': 'Document Center',
    'media-view': 'Photos & Media',
    'employee-tracking-view': 'Employee Tracking Details',
    'notifications-view': 'Notification Center',
    'whatsapp-settings-view': 'WhatsApp Attendance Summary Notifications',
    'site-info-view': 'Site Info & GPS Geofence Analytics',
    'settings-view': 'System Settings & Legal Audit Log'
};

const VIEW_TO_SUBPATH = {
    'dashboard-view': '',
    'operations-dashboard-view': '',
    'add-employee-view': '/employees/addemp',
    'employees-view': '/employees',
    'weekend-shifts-view': '/attendance/weekend-shifts',
    'attendance-view': '/attendance',
    'leaves-view': '/leaves',
    'leave-balances-view': '/leaves/balances',
    'expenses-view': '/expenses',
    'payroll-view': '/payroll',
    'live-tracking-view': '/live-tracking',
    'route-replay-view': '/route-replay',
    'geofence-view': '/geofence',
    'documents-view': '/documents',
    'media-view': '/media',
    'notifications-view': '/notifications',
    'whatsapp-settings-view': '/whatsapp-settings',
    'site-info-view': '/site-info',
    'regularization-view': '/regularization',
    'settings-view': '/settings'
};

export function stripModulePrefix(pathname = '') {
    const clean = String(pathname || '').replace(/\/+$/, '') || '/';
    return clean.replace(/^\/(core-hrms|operations|organization|hrms)(?=\/|$)/, '') || '/';
}

export function getModuleScopeFromPath(pathname = '') {
    const clean = String(pathname || '');
    if (clean === '/operations' || clean.startsWith('/operations/')) return 'operations';
    if (clean === '/organization' || clean.startsWith('/organization/')) return 'organization';
    return 'core-hrms';
}

export function getModuleScopeForView(viewId, fallbackPath = '') {
    return VIEW_TO_MODULE[viewId] || getModuleScopeFromPath(fallbackPath);
}

export function getModuleConfig(moduleId) {
    return MODULE_BY_ID[moduleId] || MODULE_BY_ID['core-hrms'];
}

export function getInitialViewForPath(pathname = '/') {
    const clean = String(pathname || '');
    const sub = stripModulePrefix(clean);

    if (
        sub.includes('/attendance/tracking') ||
        sub.includes('/employees/tracking') ||
        sub === '/employee-tracking'
    ) {
        return 'employee-tracking-view';
    }

    const scope = getModuleScopeFromPath(clean);
    if (scope === 'operations' && sub === '/dashboard') {
        return 'operations-dashboard-view';
    }

    if (EXACT_SUBPATH_TO_VIEW[sub]) {
        return EXACT_SUBPATH_TO_VIEW[sub];
    }

    return getModuleConfig(scope).defaultView;
}

export function getPathForView(
    view,
    employeeId = null,
    employeeName = '',
    origin = null,
    date = null,
    trackingPathHint = '',
    savedOrigin = ''
) {
    if (view === 'leave-balance-detail-view') {
        return `/core-hrms/leaves/balances/detail?id=${encodeURIComponent(employeeId || '')}${date ? `&year=${encodeURIComponent(date)}` : ''}`;
    }

    if (view === 'employee-tracking-view') {
        const activeOrigin =
            origin ||
            savedOrigin ||
            (trackingPathHint.includes('/attendance') ? 'attendance-view' : 'employees-view');
        const nameQuery = employeeName ? `&name=${encodeURIComponent(employeeName)}` : '';
        const originQuery = `&origin=${activeOrigin}`;
        const dateQuery = date ? `&date=${encodeURIComponent(date)}` : '';
        const basePath = activeOrigin === 'attendance-view'
            ? '/core-hrms/attendance/tracking'
            : '/core-hrms/employees/tracking';
        return `${basePath}?id=${employeeId || ''}${nameQuery}${originQuery}${dateQuery}`;
    }

    const moduleConfig = getModuleConfig(getModuleScopeForView(view));
    const sub = VIEW_TO_SUBPATH[view];
    if (sub !== undefined) {
        return sub ? `${moduleConfig.basePath}${sub}` : moduleConfig.basePath;
    }
    return '/core-hrms';
}

export function getTitleForView(view) {
    return VIEW_TITLES[view] || 'Overview';
}

export function filterSidebarItemForRole(item, adminUser) {
    const userRole = String(adminUser?.role || 'ADMIN').toUpperCase();
    if (userRole === 'TRACKING_MANAGER' || userRole === 'FIELD_INVOICE_MANAGER') {
        return !['payroll-view', 'documents-view', 'settings-view'].includes(item.id);
    }
    return true;
}
