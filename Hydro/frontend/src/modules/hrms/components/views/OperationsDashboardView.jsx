import LoadingSpinner from '../LoadingSpinner';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../services/api';

const getAuthoritativeISTDate = (d = new Date()) => {
    try {
        return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(d));
    } catch {
        return new Date().toISOString().split('T')[0];
    }
};

const formatCurrency = (amount) => {
    const value = Number(amount || 0);
    return new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        maximumFractionDigits: 0
    }).format(Number.isFinite(value) ? value : 0);
};

const formatTimeIST = (timestamp) => {
    if (!timestamp) return '—';
    const d = new Date(timestamp);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleTimeString('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
    });
};

const formatDateShort = (dateStr) => {
    if (!dateStr) return '—';
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return String(dateStr);
    return d.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
    });
};

const formatRelativeTime = (ts) => {
    if (!ts) return '—';
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '—';
    const diffMins = Math.floor((Date.now() - d.getTime()) / 60000);
    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    const diffHrs = Math.floor(diffMins / 60);
    if (diffHrs < 24) return `${diffHrs}h ago`;
    return formatDateShort(ts);
};

const getAlertStyle = (cat) => {
    if (cat.startsWith('OUTSIDE_GEOFENCE') || cat.startsWith('GEOFENCE_')) {
        return { color: '#D97706', bg: 'rgba(217, 119, 6, 0.08)', border: 'rgba(217, 119, 6, 0.24)', pillBg: 'rgba(217, 119, 6, 0.14)', icon: 'fa-triangle-exclamation' };
    }
    if (cat === 'CHAT' || cat === 'CHAT_MESSAGE') {
        return { color: '#2563EB', bg: 'rgba(37, 99, 235, 0.06)', border: 'rgba(37, 99, 235, 0.22)', pillBg: 'rgba(37, 99, 235, 0.12)', icon: 'fa-comments' };
    }
    if (cat.startsWith('ACTIVITY_') || cat === 'DAY_ACTIVITY') {
        return { color: '#0284C7', bg: 'rgba(2, 132, 199, 0.06)', border: 'rgba(2, 132, 199, 0.22)', pillBg: 'rgba(2, 132, 199, 0.12)', icon: 'fa-route' };
    }
    return { color: '#7C3AED', bg: 'rgba(124, 58, 237, 0.06)', border: 'rgba(124, 58, 237, 0.22)', pillBg: 'rgba(124, 58, 237, 0.12)', icon: 'fa-bell' };
};

const isAttendanceActive = (att) => {
    if (!att || !att.checkIn || att.checkIn === 'null' || att.checkIn === 'undefined') return false;
    const out = att.checkOut;
    return !out || out === 'null' || out === 'undefined' || String(out).trim() === '' || String(out).trim() === '-';
};

const buildEmployeeLookup = (employees = []) => {
    const byKey = new Map();
    employees.forEach((emp) => {
        const keys = [emp?.id, emp?.empCode, emp?.emp_code, emp?.employeeId, emp?.empId, emp?.name];
        keys.forEach((k) => {
            if (k !== undefined && k !== null && String(k).trim() !== '') {
                byKey.set(String(k).trim().toLowerCase(), emp);
            }
        });
    });
    return byKey;
};

const resolveEmployee = (record, lookup) => {
    if (!record) return null;
    if (record.employee) return record.employee;
    const candidates = [record.userId, record.empCode, record.employeeId, record.userName];
    for (const candidate of candidates) {
        if (candidate !== undefined && candidate !== null && String(candidate).trim() !== '') {
            const match = lookup.get(String(candidate).trim().toLowerCase());
            if (match) return match;
        }
    }
    return null;
};

export function OperationsDashboardView({ employees = [], onViewChange }) {
    const todayDate = useMemo(() => getAuthoritativeISTDate(), []);

    const cachedFootprints = api.getCached('/footprints/latest-all');
    const cachedGeofences = api.getCached('/geofence');
    const cachedExpenses = api.getCached('/expenses');
    const cachedSites = api.getCached('/sites');

    const [footprints, setFootprints] = useState(() =>
        Array.isArray(cachedFootprints) ? cachedFootprints : (cachedFootprints?.data || [])
    );
    const [attendance, setAttendance] = useState([]);
    const [geofences, setGeofences] = useState(() =>
        Array.isArray(cachedGeofences) ? cachedGeofences : (cachedGeofences ? [cachedGeofences] : [])
    );
    const [sites, setSites] = useState(() =>
        Array.isArray(cachedSites) ? cachedSites : (cachedSites?.sites || cachedSites?.data || [])
    );
    const [expenses, setExpenses] = useState(() =>
        Array.isArray(cachedExpenses) ? cachedExpenses : (cachedExpenses?.data || [])
    );
    const [fcmAlerts, setFcmAlerts] = useState([]);
    const [alertFilter, setAlertFilter] = useState('ALL');
    const [alertDateMode, setAlertDateMode] = useState('TODAY');
    const [visibleAlertCount, setVisibleAlertCount] = useState(50);
    const [loadingAlerts, setLoadingAlerts] = useState(false);
    const [loading, setLoading] = useState(() => !(cachedFootprints || cachedGeofences || cachedExpenses));

    const resolvedAlertDate = useMemo(() => {
        if (alertDateMode === 'ALL') return '';
        if (alertDateMode === 'YESTERDAY') {
            const d = new Date();
            d.setDate(d.getDate() - 1);
            return getAuthoritativeISTDate(d);
        }
        return todayDate;
    }, [alertDateMode, todayDate]);

    const loadFcmAlerts = useCallback(async (dateOverride) => {
        setLoadingAlerts(true);
        try {
            const targetDate = dateOverride !== undefined ? dateOverride : resolvedAlertDate;
            const params = { scope: 'operations', limit: 200 };
            if (targetDate) params.date = targetDate;
            const res = await api.getNotificationHistory(params);
            const list = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
            setFcmAlerts(list);
        } catch (err) {
            console.error('Failed to load operations FCM alerts:', err);
        } finally {
            setLoadingAlerts(false);
        }
    }, [resolvedAlertDate]);

    const loadOperationsOverview = useCallback(async () => {
        try {
            const [fpRes, attRes, gfRes, sitesRes, expRes] = await Promise.allSettled([
                api.getLatestAllFootprints(),
                api.getAttendance({ date: todayDate, limit: 500 }),
                api.getGeofences(),
                api.getSites(),
                api.getExpenses()
            ]);

            if (fpRes.status === 'fulfilled' && fpRes.value) {
                const list = Array.isArray(fpRes.value) ? fpRes.value : (fpRes.value.data || []);
                setFootprints(list);
            }
            if (attRes.status === 'fulfilled' && attRes.value) {
                const list = Array.isArray(attRes.value) ? attRes.value : (attRes.value.data || []);
                setAttendance(list);
            }
            if (gfRes.status === 'fulfilled' && gfRes.value) {
                const list = Array.isArray(gfRes.value) ? gfRes.value : [gfRes.value];
                setGeofences(list.filter(Boolean));
            }
            if (sitesRes.status === 'fulfilled' && sitesRes.value) {
                const val = sitesRes.value;
                const list = Array.isArray(val) ? val : (val.sites || val.data || []);
                setSites(list);
            }
            if (expRes.status === 'fulfilled' && expRes.value) {
                const val = expRes.value;
                const list = Array.isArray(val) ? val : (val.data || []);
                setExpenses(list);
            }
        } catch (err) {
            console.error('Failed to load operations overview:', err);
        } finally {
            setLoading(false);
        }
    }, [todayDate]);

    useEffect(() => {
        loadOperationsOverview();
    }, [loadOperationsOverview]);

    useEffect(() => {
        setVisibleAlertCount(50);
        loadFcmAlerts(resolvedAlertDate);
    }, [loadFcmAlerts, resolvedAlertDate]);

    useEffect(() => {
        setVisibleAlertCount(50);
    }, [alertFilter]);

    const formattedAlerts = useMemo(() => {
        return (fcmAlerts || []).map((item) => {
            let payloadObj = {};
            if (item.payload) {
                if (typeof item.payload === 'string') {
                    try { payloadObj = JSON.parse(item.payload); } catch {}
                } else if (typeof item.payload === 'object') {
                    payloadObj = item.payload;
                }
            }
            const cat = String(payloadObj.type || item.type || 'FCM').toUpperCase();
            let recipientLabel = item.recipientName || '';
            if (!recipientLabel && payloadObj.employeeName) {
                recipientLabel = `${payloadObj.employeeName}${payloadObj.empCode ? ` (${payloadObj.empCode})` : ''}`;
            } else if (!recipientLabel && payloadObj.senderName) {
                recipientLabel = `${payloadObj.senderName}${payloadObj.senderId ? ` (${payloadObj.senderId})` : ''}`;
            }
            const nearestGf = item.breachDetails?.nearestGeofence || payloadObj.nearestGeofence;
            const distM = item.breachDetails?.distanceMeters || payloadObj.distanceMeters;
            const breach = nearestGf
                ? `${nearestGf}${distM ? ` (~${(distM / 1000).toFixed(1)} km outside)` : ''}`
                : '';

            return {
                id: item.id,
                category: cat,
                title: item.title || 'Operations Notification',
                body: item.body || item.message || '',
                recipient: recipientLabel,
                breach,
                createdAt: item.createdAt,
                timeLabel: `${formatRelativeTime(item.createdAt)} (${formatTimeIST(item.createdAt)})`,
                style: getAlertStyle(cat)
            };
        });
    }, [fcmAlerts]);

    const filteredAlerts = useMemo(() => {
        if (alertFilter === 'ALL') return formattedAlerts;
        if (alertFilter === 'GEOFENCE') {
            return formattedAlerts.filter((a) => a.category.startsWith('OUTSIDE_GEOFENCE') || a.category.startsWith('GEOFENCE_'));
        }
        if (alertFilter === 'CHAT') {
            return formattedAlerts.filter((a) => a.category === 'CHAT' || a.category === 'CHAT_MESSAGE');
        }
        if (alertFilter === 'ACTIVITY') {
            return formattedAlerts.filter((a) => a.category.startsWith('ACTIVITY_') || a.category === 'DAY_ACTIVITY' || a.category.startsWith('CLOCK_'));
        }
        return formattedAlerts;
    }, [alertFilter, formattedAlerts]);

    const employeeLookup = useMemo(() => buildEmployeeLookup(employees), [employees]);

    const metrics = useMemo(() => {
        const activeAttendanceList = (attendance || []).filter(isAttendanceActive);
        const activeIdSet = new Set();

        activeAttendanceList.forEach((att) => {
            const emp = resolveEmployee(att, employeeLookup);
            const canonical = emp?.id || emp?.empCode || att.userId || att.empCode || att.userName;
            if (canonical) activeIdSet.add(String(canonical).trim().toLowerCase());
        });

        const uniqueFootprints = [];
        const seenFpKeys = new Set();

        (footprints || [])
            .slice()
            .sort((a, b) => new Date(b.timestamp || b.updatedAt || 0) - new Date(a.timestamp || a.updatedAt || 0))
            .forEach((fp) => {
                const emp = resolveEmployee(fp, employeeLookup);
                const canonical = String(emp?.id || emp?.empCode || fp.userId || fp.empCode || fp.userName || '')
                    .trim()
                    .toLowerCase();
                if (!canonical || seenFpKeys.has(canonical)) return;
                seenFpKeys.add(canonical);
                activeIdSet.add(canonical);
                uniqueFootprints.push({
                    ...fp,
                    resolvedName: emp?.name || fp.userName || fp.empCode || 'Field Employee',
                    resolvedCode: emp?.empCode || fp.empCode || fp.userId || '—',
                    resolvedDept: emp?.department || 'Field Operations'
                });
            });

        const workGeofences = (geofences || []).filter(
            (g) => String(g?.category || 'SITE').toUpperCase() === 'SITE'
        );
        const houseGeofences = (geofences || []).filter(
            (g) => String(g?.category || 'SITE').toUpperCase() === 'HOUSE'
        );

        const pendingExpenses = (expenses || []).filter(
            (e) => String(e?.status || '').toUpperCase() === 'PENDING'
        );
        const pendingExpenseTotal = pendingExpenses.reduce(
            (sum, e) => sum + (Number(e?.amount) || 0),
            0
        );
        const approvedExpensesCount = (expenses || []).filter(
            (e) => String(e?.status || '').toUpperCase() === 'APPROVED'
        ).length;

        return {
            activeTrackedCount: activeIdSet.size,
            livePingCount: uniqueFootprints.length,
            clockedInCount: activeAttendanceList.length,
            workGeofenceCount: workGeofences.length,
            houseGeofenceCount: houseGeofences.length,
            sitesCount: sites.length > 0 ? sites.length : workGeofences.length,
            pendingExpenses,
            pendingExpenseCount: pendingExpenses.length,
            pendingExpenseTotal,
            approvedExpensesCount,
            recentFootprints: uniqueFootprints.slice(0, 6),
            recentPendingExpenses: pendingExpenses
                .slice()
                .sort((a, b) => new Date(b.createdAt || b.billDate || 0) - new Date(a.createdAt || a.billDate || 0))
                .slice(0, 6)
        };
    }, [attendance, employeeLookup, expenses, footprints, geofences, sites]);

    const go = (viewId) => {
        if (onViewChange) onViewChange(viewId);
    };

    const statCards = [
        {
            key: 'live-staff',
            label: 'Active Field Staff',
            value: metrics.activeTrackedCount,
            subtext: `${metrics.livePingCount} live GPS ${metrics.livePingCount === 1 ? 'ping' : 'pings'}`,
            icon: 'fa-location-dot',
            accent: '#2563EB',
            iconBg: 'rgba(37, 99, 235, 0.12)',
            iconBorder: 'rgba(37, 99, 235, 0.24)',
            onClick: () => go('live-tracking-view'),
            title: 'Open Live Tracking Map'
        },
        {
            key: 'work-geofences',
            label: 'Work Geofences',
            value: metrics.workGeofenceCount,
            subtext: `${metrics.houseGeofenceCount} employee ${metrics.houseGeofenceCount === 1 ? 'residence' : 'residences'}`,
            icon: 'fa-draw-polygon',
            accent: '#0284C7',
            iconBg: 'rgba(2, 132, 199, 0.12)',
            iconBorder: 'rgba(2, 132, 199, 0.24)',
            onClick: () => go('geofence-view'),
            title: 'Manage Geofences'
        },
        {
            key: 'sites-active',
            label: 'Operational Sites',
            value: metrics.sitesCount,
            subtext: 'GPS analytics & attendance logs',
            icon: 'fa-city',
            accent: '#16A34A',
            iconBg: 'rgba(22, 163, 74, 0.12)',
            iconBorder: 'rgba(22, 163, 74, 0.24)',
            onClick: () => go('site-info-view'),
            title: 'View Site Information'
        },
        {
            key: 'pending-expenses',
            label: 'Pending Expenses',
            value: metrics.pendingExpenseCount,
            subtext: `${metrics.approvedExpensesCount} approved claims`,
            icon: 'fa-file-invoice-dollar',
            accent: '#D97706',
            iconBg: 'rgba(217, 119, 6, 0.12)',
            iconBorder: 'rgba(217, 119, 6, 0.24)',
            onClick: () => go('expenses-view'),
            title: 'Review Expense Claims'
        },
        {
            key: 'pending-value',
            label: 'Pending Claims Value',
            value: formatCurrency(metrics.pendingExpenseTotal),
            subtext: 'Awaiting finance verification',
            icon: 'fa-indian-rupee-sign',
            accent: '#7C3AED',
            iconBg: 'rgba(124, 58, 237, 0.12)',
            iconBorder: 'rgba(124, 58, 237, 0.24)',
            onClick: () => go('expenses-view'),
            title: 'Inspect Pending Claim Amounts'
        }
    ];

    if (loading) {
        return <LoadingSpinner size={36} message="Loading operations overview..." minHeight="320px" />;
    }

    return (
        <div
            id="operations-dashboard-view"
            className="view active"
            style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
        >
            {/* Header Bar */}
            <div
                style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '12px'
                }}
            >
                <div>
                    <h2 style={{ margin: 0, fontSize: '20px', fontWeight: '700', color: 'var(--text-primary)', letterSpacing: '-0.2px' }}>
                        Operations Overview
                    </h2>
                    <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: 'var(--text-muted)' }}>
                        Field workforce visibility, site geofences, and expense verification summary
                    </p>
                </div>
            </div>

            {/* KPI Cards Grid */}
            <div
                className="stats-grid operations-kpi-sticky"
                style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
                    gap: '12px'
                }}
            >
                {statCards.map((card) => (
                    <div
                        key={card.key}
                        className="stat-card glass"
                        onClick={card.onClick}
                        title={card.title}
                        style={{
                            cursor: 'pointer',
                            padding: '14px 16px',
                            minHeight: '80px',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '12px',
                            borderRadius: '12px',
                            border: '1px solid var(--border-glass)',
                            background: 'var(--bg-glass)',
                            boxShadow: 'var(--shadow-sm)',
                            transition: 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)'
                        }}
                    >
                        <div
                            className="stat-icon"
                            style={{
                                background: card.iconBg,
                                border: `1px solid ${card.iconBorder}`,
                                color: card.accent,
                                width: '40px',
                                height: '40px',
                                borderRadius: '8px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontSize: '15px',
                                flexShrink: 0
                            }}
                        >
                            <i className={`fa-solid ${card.icon}`}></i>
                        </div>
                        <div className="stat-details" style={{ minWidth: 0 }}>
                            <p style={{ color: 'var(--text-muted)', fontSize: '10.5px', fontWeight: '700', textTransform: 'uppercase', letterSpacing: '0.5px', margin: '0 0 3px', lineHeight: 1.2 }}>
                                {card.label}
                            </p>
                            <h3 style={{ fontSize: '21px', fontWeight: '700', color: 'var(--text-primary)', margin: 0, letterSpacing: '-0.3px', lineHeight: 1.15 }}>
                                {card.value}
                            </h3>
                            <span style={{ fontSize: '11.5px', color: 'var(--text-secondary)', display: 'block', marginTop: '3px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {card.subtext}
                            </span>
                        </div>
                    </div>
                ))}
            </div>

            {/* Operations FCM Alerts & Messages Feed */}
            <div
                style={{
                    background: 'var(--bg-card)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: '12px',
                    padding: '18px 20px',
                    boxShadow: 'var(--shadow-sm)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '14px',
                    maxHeight: 'calc(100vh - 185px)',
                    backdropFilter: 'none',
                    WebkitBackdropFilter: 'none',
                    contain: 'layout style'
                }}
            >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                    <h3 style={{ margin: 0, fontSize: '15.5px', fontWeight: '700', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <i className="fa-solid fa-bell" style={{ color: 'var(--primary-color)' }}></i>
                        Operations FCM Alerts & Messages
                        <span
                            style={{
                                fontSize: '11.5px',
                                fontWeight: '700',
                                padding: '2px 8px',
                                borderRadius: '9999px',
                                background: 'rgba(37, 99, 235, 0.12)',
                                color: 'var(--primary-color)'
                            }}
                        >
                            {filteredAlerts.length}
                        </span>
                    </h3>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <div
                            style={{
                                display: 'flex',
                                gap: '4px',
                                padding: '3px',
                                borderRadius: '8px',
                                background: 'var(--glass-btn-bg)',
                                border: '1px solid var(--border-subtle)',
                                boxShadow: 'var(--glass-highlight)'
                            }}
                        >
                            {[
                                { key: 'ALL', label: 'All' },
                                { key: 'GEOFENCE', label: 'Geofence' },
                                { key: 'ACTIVITY', label: 'Field & Push' },
                                { key: 'CHAT', label: 'Chat' }
                            ].map((tab) => {
                                const active = alertFilter === tab.key;
                                return (
                                    <button
                                        key={tab.key}
                                        type="button"
                                        className={active ? 'glass-btn-primary' : ''}
                                        onClick={() => setAlertFilter(tab.key)}
                                        style={{
                                            padding: '5px 11px',
                                            borderRadius: '6px',
                                            fontSize: '12px',
                                            fontWeight: '600',
                                            cursor: 'pointer',
                                            border: active ? undefined : '1px solid transparent',
                                            background: active ? undefined : 'transparent',
                                            color: active ? '#ffffff' : 'var(--text-secondary)'
                                        }}
                                    >
                                        {tab.label}
                                    </button>
                                );
                            })}
                        </div>
                        <div
                            style={{
                                display: 'flex',
                                gap: '4px',
                                padding: '3px',
                                borderRadius: '8px',
                                background: 'var(--glass-btn-bg)',
                                border: '1px solid var(--border-subtle)',
                                boxShadow: 'var(--glass-highlight)'
                            }}
                        >
                            {[
                                { key: 'TODAY', label: 'Today' },
                                { key: 'YESTERDAY', label: 'Yesterday' },
                                { key: 'ALL', label: 'All Dates' }
                            ].map((dTab) => {
                                const active = alertDateMode === dTab.key;
                                return (
                                    <button
                                        key={dTab.key}
                                        type="button"
                                        className={active ? 'glass-btn-primary' : ''}
                                        onClick={() => setAlertDateMode(dTab.key)}
                                        style={{
                                            padding: '5px 11px',
                                            borderRadius: '6px',
                                            fontSize: '12px',
                                            fontWeight: '600',
                                            cursor: 'pointer',
                                            border: active ? undefined : '1px solid transparent',
                                            background: active ? undefined : 'transparent',
                                            color: active ? '#ffffff' : 'var(--text-secondary)'
                                        }}
                                    >
                                        {dTab.label}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </div>

                {loadingAlerts ? (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <LoadingSpinner size={28} message="Loading operations FCM feed..." minHeight="100px" />
                    </div>
                ) : filteredAlerts.length === 0 ? (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px 12px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '13px', borderRadius: '8px', background: 'var(--input-bg)', border: '1px dashed var(--border-glass)' }}>
                        No operations FCM alerts or chat notifications found for this filter.
                    </div>
                ) : (
                    <div
                        className="custom-scrollbar"
                        style={{
                            flex: '0 1 auto',
                            minHeight: 0,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '8px',
                            overflowY: 'auto',
                            paddingRight: '4px',
                            WebkitOverflowScrolling: 'touch',
                            willChange: 'scroll-position'
                        }}
                    >
                        {filteredAlerts.slice(0, visibleAlertCount).map((alert) => (
                            <div
                                key={alert.id}
                                style={{
                                    padding: '12px 14px',
                                    borderRadius: '8px',
                                    background: alert.style.bg,
                                    border: `1px solid ${alert.style.border}`,
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    alignItems: 'flex-start',
                                    gap: '12px',
                                    contain: 'content'
                                }}
                            >
                                <div style={{ minWidth: 0, flex: 1 }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '4px' }}>
                                        <span
                                            style={{
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: '5px',
                                                fontSize: '11px',
                                                fontWeight: '700',
                                                color: alert.style.color
                                            }}
                                        >
                                            <i className={`fa-solid ${alert.style.icon}`}></i>
                                            {alert.category}
                                        </span>
                                        {alert.recipient && (
                                            <span
                                                style={{
                                                    fontSize: '11px',
                                                    fontWeight: '600',
                                                    padding: '2px 8px',
                                                    borderRadius: '9999px',
                                                    background: alert.style.pillBg,
                                                    color: alert.style.color
                                                }}
                                            >
                                                <i className="fa-solid fa-user" style={{ marginRight: '4px', fontSize: '10px' }}></i>
                                                {alert.recipient}
                                            </span>
                                        )}
                                    </div>
                                    {alert.breach && (
                                        <div style={{ fontSize: '12px', fontWeight: '600', color: alert.style.color, marginBottom: '3px' }}>
                                            <i className="fa-solid fa-location-dot" style={{ marginRight: '5px' }}></i>
                                            Breached Boundary: {alert.breach}
                                        </div>
                                    )}
                                    <div style={{ fontSize: '13.5px', fontWeight: '700', color: 'var(--text-primary)', marginBottom: '2px' }}>
                                        {alert.title}
                                    </div>
                                    {alert.body && (
                                        <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                                            {alert.body}
                                        </div>
                                    )}
                                </div>
                                <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', whiteSpace: 'nowrap', flexShrink: 0 }}>
                                    {alert.timeLabel}
                                </div>
                            </div>
                        ))}
                        {filteredAlerts.length > visibleAlertCount && (
                            <button
                                type="button"
                                className="glass-btn"
                                onClick={() => setVisibleAlertCount((prev) => prev + 50)}
                                style={{
                                    alignSelf: 'center',
                                    marginTop: '4px',
                                    padding: '7px 16px',
                                    borderRadius: '8px',
                                    color: 'var(--primary-color)',
                                    fontSize: '12.5px',
                                    fontWeight: '600',
                                    cursor: 'pointer'
                                }}
                            >
                                Load more ({filteredAlerts.length - visibleAlertCount} remaining)
                            </button>
                        )}
                    </div>
                )}
            </div>

            {/* Operational Feeds: Live Field Pings + Pending Expenses */}
            <div
                style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
                    gap: '16px'
                }}
            >
                {/* Live Field Staff Card */}
                <div
                    className="glass"
                    style={{
                        background: 'var(--bg-glass)',
                        border: '1px solid var(--border-glass)',
                        borderRadius: '12px',
                        padding: '18px 20px',
                        boxShadow: 'var(--shadow-sm)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '14px'
                    }}
                >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                        <h3 style={{ margin: 0, fontSize: '15.5px', fontWeight: '700', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <i className="fa-solid fa-satellite-dish" style={{ color: 'var(--primary-color)' }}></i>
                            Recent Field Signals
                        </h3>
                        <button
                            type="button"
                            className="glass-btn"
                            onClick={() => go('live-tracking-view')}
                            style={{
                                color: 'var(--primary-color)',
                                borderRadius: '6px',
                                padding: '5px 10px',
                                fontSize: '12px',
                                fontWeight: '600',
                                cursor: 'pointer'
                            }}
                        >
                            Open Map
                        </button>
                    </div>

                    {metrics.recentFootprints.length === 0 ? (
                        <div style={{ padding: '28px 12px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '13px', borderRadius: '8px', background: 'var(--input-bg)', border: '1px dashed var(--border-glass)' }}>
                            No live GPS pings recorded yet today.
                        </div>
                    ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                            {metrics.recentFootprints.map((fp, idx) => {
                                const battery = Number(fp.battery ?? fp.batteryLevel);
                                const hasBattery = Number.isFinite(battery) && battery >= 0;
                                const lowBattery = hasBattery && battery <= 25;
                                return (
                                    <div
                                        key={fp.id || `${fp.resolvedCode}-${idx}`}
                                        style={{
                                            display: 'flex',
                                            justifyContent: 'space-between',
                                            alignItems: 'center',
                                            gap: '10px',
                                            padding: '10px 12px',
                                            borderRadius: '8px',
                                            background: 'var(--input-bg)',
                                            border: '1px solid var(--border-glass)'
                                        }}
                                    >
                                        <div style={{ minWidth: 0 }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                                <span style={{ fontSize: '13.5px', fontWeight: '600', color: 'var(--text-primary)' }}>
                                                    {fp.resolvedName}
                                                </span>
                                                <span
                                                    style={{
                                                        fontSize: '11px',
                                                        fontWeight: '600',
                                                        padding: '2px 7px',
                                                        borderRadius: '9999px',
                                                        background: 'rgba(37, 99, 235, 0.12)',
                                                        color: 'var(--primary-color)'
                                                    }}
                                                >
                                                    {fp.resolvedCode}
                                                </span>
                                            </div>
                                            <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                {fp.address || fp.locationName || fp.resolvedDept}
                                            </div>
                                        </div>
                                        <div style={{ textAlign: 'right', flexShrink: 0 }}>
                                            <div style={{ fontSize: '12px', fontWeight: '600', color: 'var(--text-secondary)' }}>
                                                {formatTimeIST(fp.timestamp || fp.updatedAt)}
                                            </div>
                                            {hasBattery && (
                                                <span
                                                    style={{
                                                        display: 'inline-block',
                                                        marginTop: '2px',
                                                        fontSize: '11px',
                                                        fontWeight: '600',
                                                        color: lowBattery ? 'var(--warning)' : 'var(--success)'
                                                    }}
                                                >
                                                    <i className={`fa-solid ${lowBattery ? 'fa-battery-quarter' : 'fa-battery-three-quarters'}`} style={{ marginRight: '4px' }}></i>
                                                    {battery}%
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* Pending Expense Claims Card */}
                <div
                    className="glass"
                    style={{
                        background: 'var(--bg-glass)',
                        border: '1px solid var(--border-glass)',
                        borderRadius: '12px',
                        padding: '18px 20px',
                        boxShadow: 'var(--shadow-sm)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '14px'
                    }}
                >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                        <h3 style={{ margin: 0, fontSize: '15.5px', fontWeight: '700', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <i className="fa-solid fa-receipt" style={{ color: 'var(--warning)' }}></i>
                            Pending Expense Queue
                        </h3>
                        <button
                            type="button"
                            className="glass-btn"
                            onClick={() => go('expenses-view')}
                            style={{
                                color: 'var(--primary-color)',
                                borderRadius: '6px',
                                padding: '5px 10px',
                                fontSize: '12px',
                                fontWeight: '600',
                                cursor: 'pointer'
                            }}
                        >
                            Review All
                        </button>
                    </div>

                    {metrics.recentPendingExpenses.length === 0 ? (
                        <div style={{ padding: '28px 12px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '13px', borderRadius: '8px', background: 'var(--input-bg)', border: '1px dashed var(--border-glass)' }}>
                            All expense claims are verified. No pending items.
                        </div>
                    ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                            {metrics.recentPendingExpenses.map((exp, idx) => {
                                const emp = resolveEmployee(exp, employeeLookup);
                                const empName = emp?.name || exp.userName || exp.empCode || 'Employee';
                                return (
                                    <div
                                        key={exp.id || idx}
                                        onClick={() => go('expenses-view')}
                                        style={{
                                            display: 'flex',
                                            justifyContent: 'space-between',
                                            alignItems: 'center',
                                            gap: '10px',
                                            padding: '10px 12px',
                                            borderRadius: '8px',
                                            background: 'var(--input-bg)',
                                            border: '1px solid var(--border-glass)',
                                            cursor: 'pointer'
                                        }}
                                    >
                                        <div style={{ minWidth: 0 }}>
                                            <div style={{ fontSize: '13.5px', fontWeight: '600', color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                {empName}
                                            </div>
                                            <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
                                                {exp.category || 'Expense'}{exp.siteName ? ` · ${exp.siteName}` : ''} · {formatDateShort(exp.billDate || exp.createdAt)}
                                            </div>
                                        </div>
                                        <div style={{ textAlign: 'right', flexShrink: 0 }}>
                                            <div style={{ fontSize: '13.5px', fontWeight: '700', color: 'var(--text-primary)' }}>
                                                {formatCurrency(exp.amount)}
                                            </div>
                                            <span
                                                style={{
                                                    display: 'inline-block',
                                                    marginTop: '2px',
                                                    fontSize: '10.5px',
                                                    fontWeight: '700',
                                                    padding: '2px 7px',
                                                    borderRadius: '9999px',
                                                    background: 'rgba(217, 119, 6, 0.14)',
                                                    color: 'var(--warning)'
                                                }}
                                            >
                                                Pending
                                            </span>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

export default OperationsDashboardView;
