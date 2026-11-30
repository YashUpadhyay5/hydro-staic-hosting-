import React, { useCallback, useEffect, useMemo, useState } from 'react';
import LoadingSpinner from '../LoadingSpinner';
import { api } from '../../services/api';

const thisMonth = () =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' })
        .format(new Date())
        .slice(0, 7);

const formatDisplayDate = (iso) => {
    if (!iso) return '-';
    const d = new Date(`${iso}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) return iso;
    return new Intl.DateTimeFormat('en-IN', {
        timeZone: 'UTC',
        weekday: 'short',
        day: '2-digit',
        month: 'short',
        year: 'numeric'
    }).format(d);
};

const monthLabel = (m) => {
    if (!m) return '';
    const d = new Date(`${m}-01T00:00:00Z`);
    return Number.isNaN(d.getTime())
        ? m
        : new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(d);
};

const creditBadgeStyle = (val) => {
    const num = Number(val);
    if (num > 1) return { bg: 'rgba(139, 92, 246, 0.14)', color: '#8b5cf6', border: 'rgba(139, 92, 246, 0.3)' };
    if (num >= 0.75) return { bg: 'rgba(14, 165, 233, 0.14)', color: '#0284c7', border: 'rgba(14, 165, 233, 0.3)' };
    if (num >= 0.5) return { bg: 'rgba(245, 158, 11, 0.15)', color: '#d97706', border: 'rgba(245, 158, 11, 0.3)' };
    return { bg: 'rgba(239, 68, 68, 0.14)', color: '#ef4444', border: 'rgba(239, 68, 68, 0.3)' };
};

export default function RegularizationCreditsModal({ isOpen, onClose, onSaved }) {
    const [month, setMonth] = useState(thisMonth);
    const [search, setSearch] = useState('');
    const [bandFilter, setBandFilter] = useState('ALL'); // 'ALL' | 'SHORT' | 'OVERTIME'
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [drafts, setDrafts] = useState({}); // rowKey -> string value
    const [savingKey, setSavingKey] = useState(null);
    const [feedback, setFeedback] = useState(null); // { kind: 'ok' | 'error', text }

    const loadData = useCallback(async () => {
        if (!isOpen) return;
        setLoading(true);
        setError(null);
        try {
            const res = await api.getAttendanceCreditExceptions({ month });
            setData(res);
            const nextDrafts = {};
            for (const item of res?.items || []) {
                nextDrafts[item.id] = String(item.registeredAttendance);
            }
            setDrafts(nextDrafts);
        } catch (err) {
            setError(err.message || 'Could not load regularization records.');
        } finally {
            setLoading(false);
        }
    }, [isOpen, month]);

    useEffect(() => {
        if (isOpen) {
            setFeedback(null);
            loadData();
        }
    }, [isOpen, loadData]);

    const rows = useMemo(() => {
        const q = search.trim().toLowerCase();
        return (data?.items || []).filter((item) => {
            if (bandFilter === 'SHORT' && Number(item.registeredAttendance) >= 1) return false;
            if (bandFilter === 'OVERTIME' && Number(item.registeredAttendance) <= 1) return false;
            if (!q) return true;
            const hay = `${item.employeeName || ''} ${item.empCode || ''} ${item.department || ''} ${item.date || ''}`.toLowerCase();
            return hay.includes(q);
        });
    }, [data, search, bandFilter]);

    const shortCount = useMemo(
        () => (data?.items || []).filter((i) => Number(i.registeredAttendance) < 1).length,
        [data]
    );
    const otCount = useMemo(
        () => (data?.items || []).filter((i) => Number(i.registeredAttendance) > 1).length,
        [data]
    );

    const handleSaveRow = async (item, overrideValue = null) => {
        const raw = overrideValue !== null ? overrideValue : drafts[item.id];
        const parsed = Number(raw);
        if (raw === '' || raw === null || raw === undefined || Number.isNaN(parsed) || parsed < 0 || parsed > 5) {
            setFeedback({ kind: 'error', text: `Enter a valid registered attendance value between 0 and 5 for ${item.employeeName}.` });
            return;
        }
        setSavingKey(item.id);
        setFeedback(null);
        try {
            const res = await api.saveAttendanceCredit({
                employeeId: item.employeeId,
                date: item.date,
                registeredAttendance: parsed
            });
            const savedVal = res?.item?.registeredAttendance ?? parsed;
            setFeedback({
                kind: 'ok',
                text: savedVal === 1
                    ? `${item.employeeName} (${formatDisplayDate(item.date)}) updated to 1 — moved out of Regularization exceptions and synced to Register & Payroll.`
                    : `${item.employeeName} (${formatDisplayDate(item.date)}) registered attendance updated to ${savedVal} and synced to Register & Payroll.`
            });
            await loadData();
            if (onSaved) onSaved(res);
        } catch (err) {
            setFeedback({ kind: 'error', text: err.message || 'Failed to update registered attendance.' });
        } finally {
            setSavingKey(null);
        }
    };

    if (!isOpen) return null;

    const locked = data?.locked;

    return (
        <div
            style={{
                position: 'fixed',
                inset: 0,
                background: 'rgba(15, 23, 42, 0.72)',
                backdropFilter: 'blur(6px)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                zIndex: 10000,
                padding: '20px',
                animation: 'fadeIn 0.2s ease-out'
            }}
            onClick={onClose}
        >
            <div
                style={{
                    background: 'var(--bg-glass, #0f172a)',
                    borderRadius: '22px',
                    maxWidth: '980px',
                    width: '100%',
                    maxHeight: '88vh',
                    display: 'flex',
                    flexDirection: 'column',
                    boxShadow: '0 24px 60px rgba(0, 0, 0, 0.45)',
                    border: '1px solid var(--border-glass, rgba(255,255,255,0.12))',
                    overflow: 'hidden'
                }}
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div style={{
                    padding: '20px 24px',
                    borderBottom: '1px solid var(--border-glass)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '12px',
                    background: 'var(--table-header)'
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                        <div style={{
                            width: '44px',
                            height: '44px',
                            borderRadius: '12px',
                            background: 'rgba(14, 165, 233, 0.14)',
                            border: '1px solid rgba(14, 165, 233, 0.3)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: '#0ea5e9',
                            fontSize: '19px'
                        }}>
                            <i className="fa-solid fa-sliders"></i>
                        </div>
                        <div>
                            <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: 'var(--text-primary)' }}>
                                Regularization — Registered Attendance
                            </h3>
                            <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600, marginTop: '2px' }}>
                                {monthLabel(month)} &bull; <b style={{ color: '#0ea5e9' }}>{data?.count ?? 0} Records</b>
                            </div>
                        </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <input
                            type="month"
                            value={month}
                            max={thisMonth()}
                            onChange={(e) => e.target.value && setMonth(e.target.value)}
                            style={{
                                height: '34px',
                                padding: '0 10px',
                                borderRadius: '8px',
                                border: '1px solid var(--border-glass)',
                                background: 'var(--bg-dark, var(--panel-bg))',
                                color: 'var(--text-primary)',
                                fontSize: '13px',
                                fontWeight: 600
                            }}
                        />
                        <button
                            type="button"
                            onClick={loadData}
                            style={{
                                height: '34px',
                                padding: '0 12px',
                                borderRadius: '8px',
                                background: 'rgba(37, 99, 235, 0.12)',
                                border: '1px solid rgba(37, 99, 235, 0.3)',
                                color: '#3b82f6',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px',
                                cursor: 'pointer',
                                fontSize: '12.5px',
                                fontWeight: 700
                            }}
                        >
                            <i className="fa-solid fa-arrows-rotate"></i> Refresh
                        </button>
                        <button
                            type="button"
                            onClick={onClose}
                            style={{
                                width: '34px',
                                height: '34px',
                                borderRadius: '50%',
                                background: 'var(--bg-glass)',
                                border: '1px solid var(--border-glass)',
                                color: 'var(--text-muted)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer',
                                fontSize: '14px'
                            }}
                        >
                            ✕
                        </button>
                    </div>
                </div>

                {/* Search & Filter Bar */}
                <div style={{
                    padding: '12px 24px',
                    borderBottom: '1px solid var(--border-glass)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                    background: 'var(--bg-glass)'
                }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                        <div style={{ position: 'relative', flex: '1 1 260px' }}>
                            <i className="fa-solid fa-magnifying-glass" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#9ca3af', fontSize: '13px' }}></i>
                            <input
                                type="text"
                                placeholder="Search by employee name, code, department, or date..."
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                style={{
                                    width: '100%',
                                    boxSizing: 'border-box',
                                    padding: '8px 12px 8px 34px',
                                    borderRadius: '10px',
                                    border: '1px solid var(--border-glass)',
                                    background: 'var(--bg-dark, var(--panel-bg))',
                                    fontSize: '13px',
                                    color: 'var(--text-primary)',
                                    outline: 'none'
                                }}
                            />
                        </div>

                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                            {[
                                { key: 'ALL', label: `All (${data?.count ?? 0})` },
                                { key: 'SHORT', label: `Short (< 1) (${shortCount})` },
                                { key: 'OVERTIME', label: `Overtime (1+) (${otCount})` }
                            ].map((tab) => (
                                <button
                                    key={tab.key}
                                    type="button"
                                    onClick={() => setBandFilter(tab.key)}
                                    style={{
                                        border: '1px solid ' + (bandFilter === tab.key ? '#0ea5e9' : 'var(--border-glass)'),
                                        background: bandFilter === tab.key ? 'rgba(14, 165, 233, 0.16)' : 'transparent',
                                        color: bandFilter === tab.key ? '#0ea5e9' : 'var(--text-muted)',
                                        padding: '6px 12px',
                                        borderRadius: '10px',
                                        fontSize: '12px',
                                        fontWeight: 700,
                                        cursor: 'pointer'
                                    }}
                                >
                                    {tab.label}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>

                {/* Notices */}
                {locked && (
                    <div style={{ margin: '12px 24px 0', padding: '10px 14px', borderRadius: '10px', background: 'rgba(234, 179, 8, 0.15)', color: '#d97706', fontSize: '12.5px', fontWeight: 600 }}>
                        <i className="fa-solid fa-lock" style={{ marginRight: '6px' }}></i>
                        Payroll for {monthLabel(month)} is already {String(locked.status).toLowerCase()}. Registered attendance edits are locked for this month.
                    </div>
                )}
                {feedback && (
                    <div style={{
                        margin: '12px 24px 0',
                        padding: '10px 14px',
                        borderRadius: '10px',
                        background: feedback.kind === 'ok' ? 'rgba(16, 185, 129, 0.14)' : 'rgba(239, 68, 68, 0.14)',
                        color: feedback.kind === 'ok' ? '#10b981' : '#ef4444',
                        fontSize: '12.5px',
                        fontWeight: 600,
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center'
                    }}>
                        <span>{feedback.text}</span>
                        <button type="button" onClick={() => setFeedback(null)} style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', fontWeight: 700 }}>✕</button>
                    </div>
                )}

                {/* Table Body */}
                <div className="custom-scrollbar" style={{ padding: '16px 24px 20px', overflowY: 'auto', flex: 1 }}>
                    {loading && !data ? (
                        <LoadingSpinner size={32} message="Calculating registered attendance exceptions..." minHeight="140px" />
                    ) : error ? (
                        <div style={{ padding: '32px', textAlign: 'center', color: '#ef4444', fontWeight: 600 }}>{error}</div>
                    ) : rows.length === 0 ? (
                        <div style={{ padding: '42px 20px', textAlign: 'center', color: 'var(--text-muted)' }}>
                            <div style={{ fontSize: '30px', marginBottom: '8px' }}>✅</div>
                            <div style={{ fontSize: '15px', fontWeight: 700, color: 'var(--text-primary)' }}>
                                No Non-1.0 Attendance Exceptions Found
                            </div>
                            <div style={{ fontSize: '12.5px', marginTop: '4px' }}>
                                All matching records for {monthLabel(month)} have registered attendance equal to 1.
                            </div>
                        </div>
                    ) : (
                        <div style={{ overflowX: 'auto', borderRadius: '12px', border: '1px solid var(--border-glass)' }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
                                <thead>
                                    <tr style={{ background: 'var(--table-header)', borderBottom: '1px solid var(--border-glass)' }}>
                                        <th style={{ padding: '11px 14px', fontWeight: 700, color: 'var(--text-muted)', fontSize: '11.5px', textTransform: 'uppercase' }}>Employee Name</th>
                                        <th style={{ padding: '11px 14px', fontWeight: 700, color: 'var(--text-muted)', fontSize: '11.5px', textTransform: 'uppercase' }}>Date</th>
                                        <th style={{ padding: '11px 14px', fontWeight: 700, color: 'var(--text-muted)', fontSize: '11.5px', textTransform: 'uppercase' }}>Working Hours</th>
                                        <th style={{ padding: '11px 14px', fontWeight: 700, color: 'var(--text-muted)', fontSize: '11.5px', textTransform: 'uppercase' }}>Registered Attendance (Editable)</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {rows.map((item, idx) => {
                                        const draftVal = drafts[item.id] ?? String(item.registeredAttendance);
                                        const isDirty = Number(draftVal) !== Number(item.registeredAttendance);
                                        const isBusy = savingKey === item.id;
                                        const badge = creditBadgeStyle(item.registeredAttendance);

                                        return (
                                            <tr
                                                key={item.id}
                                                style={{
                                                    borderBottom: '1px solid var(--border-glass)',
                                                    background: idx % 2 === 0 ? 'transparent' : 'rgba(255,255,255,0.02)'
                                                }}
                                            >
                                                <td style={{ padding: '11px 14px' }}>
                                                    <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{item.employeeName}</div>
                                                    <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                                                        {[item.empCode, item.department, item.designation].filter(Boolean).join(' • ')}
                                                    </div>
                                                </td>

                                                <td style={{ padding: '11px 14px', whiteSpace: 'nowrap', color: 'var(--text-primary)', fontWeight: 600 }}>
                                                    {formatDisplayDate(item.date)}
                                                </td>

                                                <td style={{ padding: '11px 14px', whiteSpace: 'nowrap' }}>
                                                    <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{item.workingHours || '00:00:00'}</div>
                                                    {item.overtimeStatus === 'APPROVED' && item.overtimeMinutes > 0 && (
                                                        <div style={{ fontSize: '11px', color: '#8b5cf6', fontWeight: 700, marginTop: '2px' }}>
                                                            OT Approved (+{Math.floor(item.overtimeMinutes / 60)}h {item.overtimeMinutes % 60}m)
                                                        </div>
                                                    )}
                                                </td>

                                                <td style={{ padding: '11px 14px' }}>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                                        <input
                                                            type="number"
                                                            step="0.05"
                                                            min="0"
                                                            max="5"
                                                            disabled={Boolean(locked) || isBusy}
                                                            value={draftVal}
                                                            onChange={(e) => setDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))}
                                                            onKeyDown={(e) => {
                                                                if (e.key === 'Enter' && !locked && !isBusy && isDirty) {
                                                                    handleSaveRow(item);
                                                                }
                                                            }}
                                                            style={{
                                                                width: '86px',
                                                                padding: '6px 10px',
                                                                borderRadius: '8px',
                                                                border: `1px solid ${isDirty ? '#0ea5e9' : badge.border}`,
                                                                background: badge.bg,
                                                                color: badge.color,
                                                                fontWeight: 800,
                                                                fontSize: '13px',
                                                                outline: 'none'
                                                            }}
                                                        />

                                                        <button
                                                            type="button"
                                                            disabled={Boolean(locked) || isBusy || !isDirty}
                                                            onClick={() => handleSaveRow(item)}
                                                            style={{
                                                                border: 'none',
                                                                borderRadius: '8px',
                                                                padding: '6px 12px',
                                                                fontSize: '12px',
                                                                fontWeight: 700,
                                                                cursor: (locked || isBusy || !isDirty) ? 'not-allowed' : 'pointer',
                                                                background: isDirty ? '#10b981' : 'rgba(148, 163, 184, 0.2)',
                                                                color: isDirty ? '#ffffff' : 'var(--text-muted)',
                                                                opacity: isBusy ? 0.6 : 1
                                                            }}
                                                        >
                                                            {isBusy ? 'Saving...' : 'Save'}
                                                        </button>

                                                        {Number(item.registeredAttendance) < 1 && !locked && (
                                                            <button
                                                                type="button"
                                                                disabled={isBusy}
                                                                onClick={() => handleSaveRow(item, 1)}
                                                                title="Regularize to 1 full attendance"
                                                                style={{
                                                                    border: '1px solid rgba(16, 185, 129, 0.35)',
                                                                    borderRadius: '8px',
                                                                    padding: '5px 10px',
                                                                    fontSize: '11.5px',
                                                                    fontWeight: 700,
                                                                    cursor: isBusy ? 'wait' : 'pointer',
                                                                    background: 'rgba(16, 185, 129, 0.1)',
                                                                    color: '#10b981'
                                                                }}
                                                            >
                                                                Mark 1
                                                            </button>
                                                        )}

                                                        {item.isEdited && (
                                                            <span style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600 }} title={item.editedBy ? `Edited by ${item.editedBy}` : 'Edited by admin'}>
                                                                (Auto: {item.autoAttendance})
                                                            </span>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
