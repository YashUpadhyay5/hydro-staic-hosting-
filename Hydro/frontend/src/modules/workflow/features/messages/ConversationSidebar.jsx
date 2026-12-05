import { Building2, Paperclip, Search, Users } from 'lucide-react';

function formatListTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';

  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (sameDay) {
    return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function getPreviewLine(item, currentEmployeeId) {
  const last = item.lastMessage;
  if (!last) {
    if (item.channelType === 'direct') {
      const dept = item.person?.department?.name;
      return item.person?.isManager
        ? `Manager${dept ? ` · ${dept}` : ''}`
        : dept || 'Team Member';
    }
    return item.subtitle || '';
  }

  const isMine = last.senderEmployeeId === currentEmployeeId;
  const prefix = isMine
    ? 'You: '
    : item.channelType !== 'direct'
      ? `${last.senderName}: `
      : '';
  const text = last.body || (last.attachmentName ? `Attachment: ${last.attachmentName}` : '');
  return `${prefix}${text}`;
}

export function ConversationSidebar({
  conversationsData,
  selectedKey,
  onSelectConversation,
  searchTerm,
  onSearchChange,
  filterTab,
  onFilterTabChange,
}) {
  const currentEmployeeId = conversationsData?.currentEmployeeId;
  const orgChannel = conversationsData?.organizationChannel;
  const deptChannels = conversationsData?.departmentChannels || [];
  const directChats = conversationsData?.directChats || [];

  const allGroups = [...(orgChannel ? [orgChannel] : []), ...deptChannels];
  const q = searchTerm.trim().toLowerCase();

  const matchesFilter = (item) => {
    if (filterTab === 'unread' && !(item.unreadCount > 0)) return false;
    if (filterTab === 'groups' && item.channelType === 'direct') return false;
    if (filterTab === 'people' && item.channelType !== 'direct') return false;
    if (!q) return true;
    const hay = `${item.title} ${item.person?.department?.name || ''} ${item.person?.designation || ''}`.toLowerCase();
    return hay.includes(q);
  };

  const visibleGroups = allGroups.filter(matchesFilter);
  const visiblePeople = directChats.filter(matchesFilter);
  const onlineCount = directChats.filter((d) => d.isOnline).length;

  const renderRow = (item) => {
    const isActive = item.key === selectedKey;
    const isOrg = item.channelType === 'organization';
    const isDept = item.channelType === 'department';
    const last = item.lastMessage;

    return (
      <button
        key={item.key}
        type="button"
        onClick={() => onSelectConversation(item)}
        className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors ${
          isActive ? '' : 'hover:bg-slate-500/5'
        }`}
        style={{
          borderBottom: '1px solid var(--border-subtle)',
          background: isActive ? 'rgba(37, 99, 235, 0.10)' : undefined,
          boxShadow: isActive ? 'inset 3px 0 0 #2563EB' : 'none',
        }}
      >
        {/* Avatar / Channel Icon */}
        <div className="relative shrink-0">
          {isOrg ? (
            <div
              className="flex h-10 w-10 items-center justify-center rounded-full text-white"
              style={{
                background: 'linear-gradient(135deg, #2563EB, #1D4ED8)',
                boxShadow: '0 2px 8px rgba(37, 99, 235, 0.25)',
              }}
            >
              <Users className="h-4 w-4" />
            </div>
          ) : isDept ? (
            <div
              className="flex h-10 w-10 items-center justify-center rounded-full"
              style={{
                background: 'rgba(37, 99, 235, 0.12)',
                color: '#2563EB',
                border: '1px solid rgba(37, 99, 235, 0.25)',
              }}
            >
              <Building2 className="h-4 w-4" />
            </div>
          ) : (
            <div
              className="flex h-10 w-10 items-center justify-center rounded-full text-sm font-semibold"
              style={
                item.person?.isManager
                  ? {
                      background: 'linear-gradient(135deg, #2563EB, #1D4ED8)',
                      color: '#ffffff',
                      boxShadow: '0 2px 6px rgba(37, 99, 235, 0.22)',
                    }
                  : {
                      background: 'var(--glass-btn-bg)',
                      color: 'var(--text-primary)',
                      border: '1px solid var(--border-subtle)',
                    }
              }
            >
              {item.title.charAt(0).toUpperCase()}
            </div>
          )}

          {item.channelType === 'direct' && item.isOnline && (
            <span
              className="absolute right-0 bottom-0 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-white"
              title="Online"
            />
          )}
        </div>

        {/* Name, role badge, last message */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                {item.title}
              </span>
              {item.person?.isManager && (
                <span
                  className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold"
                  style={{
                    background: 'rgba(37, 99, 235, 0.12)',
                    color: '#2563EB',
                    border: '1px solid rgba(37, 99, 235, 0.2)',
                  }}
                >
                  Mgr
                </span>
              )}
            </div>
            <span
              className={`shrink-0 text-[11px] ${
                item.unreadCount > 0 ? 'font-semibold text-slate-900' : 'text-slate-400'
              }`}
            >
              {formatListTime(last?.createdAt)}
            </span>
          </div>

          <div className="mt-0.5 flex items-center justify-between gap-2">
            <p className="flex min-w-0 items-center gap-1 truncate text-xs text-slate-500">
              {last?.attachmentName && !last?.body && (
                <Paperclip className="h-3 w-3 shrink-0 text-slate-400" />
              )}
              <span className="truncate">{getPreviewLine(item, currentEmployeeId)}</span>
            </p>

            {item.unreadCount > 0 && (
              <span
                className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-[10px] font-bold text-white"
                style={{
                  background: 'linear-gradient(135deg, #2563EB, #1D4ED8)',
                  boxShadow: '0 2px 6px rgba(37, 99, 235, 0.28)',
                }}
              >
                {item.unreadCount > 99 ? '99+' : item.unreadCount}
              </span>
            )}
          </div>
        </div>
      </button>
    );
  };

  return (
    <aside
      className="flex h-full w-full flex-col md:w-80 lg:w-96"
      style={{
        background: 'var(--glass-bg)',
        borderRight: '1px solid var(--border-subtle)',
      }}
    >
      <div
        className="space-y-3 px-4 py-3.5"
        style={{
          background: 'var(--glass-btn-bg)',
          borderBottom: '1px solid var(--border-subtle)',
        }}
      >
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-base font-semibold text-slate-900">Messages</h1>
            <p className="text-xs text-slate-500">
              {directChats.length + 1} members{onlineCount > 0 ? ` · ${onlineCount} online` : ''}
            </p>
          </div>
        </div>

        <div className="relative">
          <Search
            className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5"
            style={{ color: 'var(--text-muted)' }}
          />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search people or channels..."
            className="w-full rounded-lg py-1.5 pr-3 pl-8 text-xs focus:outline-none"
            style={{
              border: '1px solid var(--border-subtle)',
              background: 'var(--input-bg)',
              color: 'var(--text-primary)',
            }}
          />
        </div>

        <div
          className="inline-flex w-full items-center gap-1 rounded-full p-0.75"
          style={{
            background: 'var(--glass-btn-bg)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          {[
            { id: 'all', label: 'All' },
            { id: 'unread', label: 'Unread' },
            { id: 'people', label: 'People' },
            { id: 'groups', label: 'Groups' },
          ].map((tab) => {
            const isTabActive = filterTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onFilterTabChange(tab.id)}
                className={`flex-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                  isTabActive ? 'glass-btn-primary text-white' : 'hover:bg-slate-500/10'
                }`}
                style={
                  isTabActive
                    ? { borderRadius: '9999px' }
                    : { background: 'transparent', color: 'var(--text-secondary)', border: 'none' }
                }
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        {visibleGroups.length > 0 && (
          <div>
            <p
              className="px-4 py-1.5 text-[10px] font-semibold uppercase tracking-wider"
              style={{
                background: 'var(--glass-btn-bg)',
                color: 'var(--text-muted)',
                borderBottom: '1px solid var(--border-subtle)',
              }}
            >
              Organization Channels
            </p>
            {visibleGroups.map(renderRow)}
          </div>
        )}

        {visiblePeople.length > 0 && (
          <div>
            <p
              className="px-4 py-1.5 text-[10px] font-semibold uppercase tracking-wider"
              style={{
                background: 'var(--glass-btn-bg)',
                color: 'var(--text-muted)',
                borderBottom: '1px solid var(--border-subtle)',
              }}
            >
              Direct Messages
            </p>
            {visiblePeople.map(renderRow)}
          </div>
        )}

        {visibleGroups.length === 0 && visiblePeople.length === 0 && (
          <p className="px-4 py-8 text-center text-xs text-slate-500">
            No matching conversations found.
          </p>
        )}
      </div>
    </aside>
  );
}
