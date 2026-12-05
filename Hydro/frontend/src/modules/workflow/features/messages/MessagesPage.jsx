import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Building2,
  MessageSquare,
  Paperclip,
  Search,
  Send,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { io as createSocketClient } from 'socket.io-client';
import { Alert } from '../../components/common/Alert.jsx';
import { Button } from '../../components/common/Button.jsx';
import { LoadingSpinner } from '../../components/common/LoadingSpinner.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { useOrganization } from '../../hooks/useOrganization.js';
import { extractApiError, getAuthToken } from '../../services/apiClient.js';
import { messageApi } from '../../services/messageApi.js';
import { formatBytes } from '../../utils/fileHelpers.js';
import { ConversationSidebar } from './ConversationSidebar.jsx';
import { MessageBubble } from './MessageBubble.jsx';

function formatDateDivider(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';

  const now = new Date();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);

  const keyOf = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  if (keyOf(date) === keyOf(now)) return 'Today';
  if (keyOf(date) === keyOf(yesterday)) return 'Yesterday';
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function buildConversationList(data) {
  if (!data) return [];
  return [
    ...(data.organizationChannel ? [data.organizationChannel] : []),
    ...(data.departmentChannels || []),
    ...(data.directChats || []),
  ];
}

function isMessageInConversation(msg, conv) {
  if (!msg || !conv) return false;
  if (conv.channelType === 'organization') {
    return msg.channelType === 'organization';
  }
  if (conv.channelType === 'department') {
    return msg.channelType === 'department' && msg.departmentId === conv.departmentId;
  }
  if (conv.channelType === 'direct') {
    return (
      msg.channelType === 'direct' &&
      (msg.senderEmployeeId === conv.recipientEmployeeId ||
        msg.recipientEmployeeId === conv.recipientEmployeeId)
    );
  }
  return false;
}

export function MessagesPage() {
  const { user } = useAuth();
  const { activeOrganization, currentEmployeeId } = useOrganization();
  const orgId = activeOrganization?.organizationId;
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const dmParam = searchParams.get('dm');
  const [selectedKey, setSelectedKey] = useState('org');
  const [mobileShowThread, setMobileShowThread] = useState(false);
  const activeKey = dmParam ? `dm:${dmParam}` : selectedKey;
  const showThreadPane = Boolean(dmParam) || mobileShowThread;
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [filterTab, setFilterTab] = useState('all');

  const [inChatSearchOpen, setInChatSearchOpen] = useState(false);
  const [inChatSearch, setInChatSearch] = useState('');
  const [draftText, setDraftText] = useState('');
  const [pendingFile, setPendingFile] = useState(null);
  const [replyTarget, setReplyTarget] = useState(null);
  const [errorText, setErrorText] = useState('');
  const [typingInfo, setTypingInfo] = useState(null);

  const socketRef = useRef(null);
  const typingTimerRef = useRef(null);
  const lastTypingEmitRef = useRef(0);
  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);
  const activeConvRef = useRef(null);
  const currentEmpRef = useRef(currentEmployeeId);

  useEffect(() => {
    currentEmpRef.current = currentEmployeeId;
  }, [currentEmployeeId]);

  const conversationsQuery = useQuery({
    queryKey: ['messages', orgId, 'conversations'],
    queryFn: () => messageApi.listConversations(),
    enabled: Boolean(orgId),
  });

  const allConversations = useMemo(
    () => buildConversationList(conversationsQuery.data),
    [conversationsQuery.data]
  );

  const selectedConversation = useMemo(
    () => allConversations.find((c) => c.key === activeKey) || allConversations[0] || null,
    [allConversations, activeKey]
  );

  useEffect(() => {
    activeConvRef.current = selectedConversation;
  }, [selectedConversation]);

  const threadParams = useMemo(() => {
    if (!selectedConversation) return null;
    return {
      channelType: selectedConversation.channelType,
      recipientEmployeeId: selectedConversation.recipientEmployeeId || undefined,
      departmentId: selectedConversation.departmentId || undefined,
      search: inChatSearch.trim() || undefined,
      limit: 100,
    };
  }, [selectedConversation, inChatSearch]);

  const messagesQuery = useQuery({
    queryKey: [
      'messages',
      orgId,
      'thread',
      selectedConversation?.key || 'none',
      inChatSearch.trim(),
    ],
    queryFn: () => messageApi.listMessages(threadParams),
    enabled: Boolean(orgId && threadParams),
  });

  const messages = useMemo(() => messagesQuery.data?.data || [], [messagesQuery.data]);

  // Mark active conversation read when loaded or unread count changes
  useEffect(() => {
    if (!orgId || !selectedConversation || !messagesQuery.isSuccess) return;
    const hasUnreadDirect =
      selectedConversation.channelType === 'direct' &&
      messages.some((m) => !m.isRead && m.senderEmployeeId !== currentEmployeeId);

    if (selectedConversation.unreadCount > 0 || hasUnreadDirect) {
      messageApi
        .markRead({
          channelType: selectedConversation.channelType,
          recipientEmployeeId: selectedConversation.recipientEmployeeId || null,
          departmentId: selectedConversation.departmentId || null,
        })
        .then(() => {
          queryClient.invalidateQueries({ queryKey: ['messages', orgId, 'conversations'] });
        })
        .catch(() => {});
    }
  }, [orgId, selectedConversation, messagesQuery.isSuccess, messages, currentEmployeeId, queryClient]);

  // Real-time Socket.IO subscription
  useEffect(() => {
    const token = getAuthToken();
    if (!user?.id || !orgId || !token) return undefined;

    const socketUrl = import.meta.env.VITE_SOCKET_URL || undefined;
    const socket = createSocketClient(socketUrl, {
      path: '/workflow-socket.io',
      auth: { token, organizationId: orgId },
      transports: ['websocket', 'polling'],
    });
    socketRef.current = socket;

    socket.on('chat:message', (incoming) => {
      queryClient.invalidateQueries({ queryKey: ['messages', orgId, 'conversations'] });
      const conv = activeConvRef.current;
      if (conv && isMessageInConversation(incoming, conv)) {
        queryClient.invalidateQueries({
          queryKey: ['messages', orgId, 'thread', conv.key],
        });
        if (incoming.senderEmployeeId !== currentEmpRef.current) {
          messageApi
            .markRead({
              channelType: conv.channelType,
              recipientEmployeeId: conv.recipientEmployeeId || null,
              departmentId: conv.departmentId || null,
            })
            .catch(() => {});
        }
      }
      setTypingInfo(null);
    });

    socket.on('chat:read', () => {
      const conv = activeConvRef.current;
      if (conv) {
        queryClient.invalidateQueries({ queryKey: ['messages', orgId, 'thread', conv.key] });
      }
      queryClient.invalidateQueries({ queryKey: ['messages', orgId, 'conversations'] });
    });

    socket.on('chat:deleted', () => {
      const conv = activeConvRef.current;
      if (conv) {
        queryClient.invalidateQueries({ queryKey: ['messages', orgId, 'thread', conv.key] });
      }
      queryClient.invalidateQueries({ queryKey: ['messages', orgId, 'conversations'] });
    });

    socket.on('chat:presence', () => {
      queryClient.invalidateQueries({ queryKey: ['messages', orgId, 'conversations'] });
    });

    socket.on('chat:typing', (payload) => {
      const conv = activeConvRef.current;
      if (!conv || payload.senderEmployeeId === currentEmpRef.current) return;
      const matchesOpen =
        (conv.channelType === 'direct' &&
          payload.channelType === 'direct' &&
          payload.senderEmployeeId === conv.recipientEmployeeId) ||
        (conv.channelType === 'organization' && payload.channelType === 'organization') ||
        (conv.channelType === 'department' &&
          payload.channelType === 'department' &&
          payload.departmentId === conv.departmentId);

      if (!matchesOpen) return;

      if (!payload.isTyping) {
        setTypingInfo(null);
        return;
      }

      setTypingInfo({ senderEmployeeId: payload.senderEmployeeId });
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      typingTimerRef.current = setTimeout(() => setTypingInfo(null), 2800);
    });

    return () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [user?.id, orgId, queryClient]);

  // Smooth auto-scroll on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, selectedConversation?.key]);

  const sendMutation = useMutation({
    mutationFn: async () => {
      if (!selectedConversation) return null;
      let attachmentFields = {};
      if (pendingFile) {
        attachmentFields = await messageApi.uploadAttachment(pendingFile);
      }

      return messageApi.sendMessage({
        channelType: selectedConversation.channelType,
        recipientEmployeeId: selectedConversation.recipientEmployeeId || null,
        departmentId: selectedConversation.departmentId || null,
        replyToMessageId: replyTarget?.id || null,
        body: draftText.trim(),
        ...attachmentFields,
      });
    },
    onSuccess: async () => {
      setDraftText('');
      setPendingFile(null);
      setReplyTarget(null);
      setErrorText('');
      if (fileInputRef.current) fileInputRef.current.value = '';

      if (selectedConversation) {
        await Promise.all([
          queryClient.invalidateQueries({
            queryKey: ['messages', orgId, 'thread', selectedConversation.key],
          }),
          queryClient.invalidateQueries({ queryKey: ['messages', orgId, 'conversations'] }),
          queryClient.invalidateQueries({ queryKey: ['org-files', orgId] }),
        ]);
      }
    },
    onError: (err) => setErrorText(extractApiError(err, 'Failed to send message')),
  });

  const deleteMutation = useMutation({
    mutationFn: ({ messageId, scope }) => messageApi.deleteMessage(messageId, scope),
    onSuccess: async () => {
      setErrorText('');
      if (selectedConversation) {
        await queryClient.invalidateQueries({
          queryKey: ['messages', orgId, 'thread', selectedConversation.key],
        });
      }
      await queryClient.invalidateQueries({ queryKey: ['messages', orgId, 'conversations'] });
    },
    onError: (err) => setErrorText(extractApiError(err)),
  });

  const handleDownloadAttachment = async (messageId) => {
    try {
      const data = await messageApi.getAttachmentDownloadUrl(messageId);
      if (data?.downloadUrl) {
        window.open(data.downloadUrl, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      setErrorText(extractApiError(err));
    }
  };

  const handleDraftChange = (value) => {
    setDraftText(value);
    const now = Date.now();
    if (
      socketRef.current &&
      selectedConversation &&
      value.trim().length > 0 &&
      now - lastTypingEmitRef.current > 1200
    ) {
      lastTypingEmitRef.current = now;
      socketRef.current.emit('chat:typing', {
        channelType: selectedConversation.channelType,
        recipientEmployeeId: selectedConversation.recipientEmployeeId || null,
        recipientUserId: selectedConversation.person?.userId || null,
        departmentId: selectedConversation.departmentId || null,
        isTyping: true,
      });
    }
  };

  const handleSelectConversation = (conv) => {
    setSelectedKey(conv.key);
    setMobileShowThread(true);
    setReplyTarget(null);
    setInChatSearch('');
    setInChatSearchOpen(false);
    setTypingInfo(null);
    setErrorText('');
    if (dmParam) {
      setSearchParams({}, { replace: true });
    }
  };

  const renderHeaderSubtitle = () => {
    if (!selectedConversation) return '';
    if (typingInfo) return 'Typing...';
    if (selectedConversation.channelType === 'direct') {
      const p = selectedConversation.person;
      const statusText = selectedConversation.isOnline ? 'Online' : 'Offline';
      const roleText = p?.isManager ? 'Manager' : 'Employee';
      const deptText = p?.department?.name ? ` · ${p.department.name}` : '';
      return `${statusText} · ${roleText}${deptText}`;
    }
    return selectedConversation.subtitle || 'Organization channel';
  };

  if (conversationsQuery.isLoading) {
    return <LoadingSpinner label="Loading team conversations..." />;
  }

  if (conversationsQuery.isError) {
    return <Alert variant="error">{extractApiError(conversationsQuery.error)}</Alert>;
  }

  const effectiveEmpId = conversationsQuery.data?.currentEmployeeId || currentEmployeeId;
  const isGroup = selectedConversation && selectedConversation.channelType !== 'direct';

  return (
    <div
      className="glass flex h-[calc(100vh-5.5rem)] md:h-[calc(100vh-1.75rem)] min-h-[540px] overflow-hidden"
      style={{
        background: 'var(--bg-glass)',
        border: '1px solid var(--border-glass)',
        borderRadius: '12px',
        boxShadow: 'var(--glass-highlight), var(--shadow-md)',
      }}
    >
      {/* Left Pane: Contacts & Channels */}
      <div className={`${showThreadPane ? 'hidden md:flex' : 'flex w-full md:w-auto'} h-full`}>
        <ConversationSidebar
          conversationsData={conversationsQuery.data}
          selectedKey={selectedConversation?.key}
          onSelectConversation={handleSelectConversation}
          searchTerm={sidebarSearch}
          onSearchChange={setSidebarSearch}
          filterTab={filterTab}
          onFilterTabChange={setFilterTab}
        />
      </div>

      {/* Right Pane: Active WhatsApp-style Thread */}
      <section
        className={`${
          showThreadPane ? 'flex' : 'hidden md:flex'
        } min-w-0 flex-1 flex-col bg-transparent`}
      >
        {selectedConversation ? (
          <>
            {/* Thread Header */}
            <header
              className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5"
              style={{
                background: 'var(--glass-bg)',
                borderBottom: '1px solid var(--border-subtle)',
              }}
            >
              <div className="flex min-w-0 items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setMobileShowThread(false);
                    if (dmParam) setSearchParams({}, { replace: true });
                  }}
                  className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 md:hidden"
                  aria-label="Back to chats"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>

                <div className="relative shrink-0">
                  {selectedConversation.channelType === 'organization' ? (
                    <div
                      className="flex h-10 w-10 items-center justify-center rounded-full text-white"
                      style={{
                        background: 'linear-gradient(135deg, #2563EB, #1D4ED8)',
                        boxShadow: '0 2px 8px rgba(37, 99, 235, 0.25)',
                      }}
                    >
                      <Users className="h-4 w-4" />
                    </div>
                  ) : selectedConversation.channelType === 'department' ? (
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
                        selectedConversation.person?.isManager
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
                      {selectedConversation.title.charAt(0).toUpperCase()}
                    </div>
                  )}

                  {selectedConversation.channelType === 'direct' && selectedConversation.isOnline && (
                    <span className="absolute right-0 bottom-0 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-white" />
                  )}
                </div>

                <div className="min-w-0">
                  <h2 className="truncate text-sm font-semibold text-slate-900">
                    {selectedConversation.title}
                  </h2>
                  <p
                    className={`truncate text-xs ${
                      typingInfo
                        ? 'font-medium text-emerald-600'
                        : selectedConversation.isOnline
                          ? 'text-emerald-700'
                          : 'text-slate-500'
                    }`}
                  >
                    {renderHeaderSubtitle()}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setInChatSearchOpen((prev) => !prev);
                  if (inChatSearchOpen) setInChatSearch('');
                }}
                className="rounded-lg p-2 transition"
                style={
                  inChatSearchOpen
                    ? {
                        background: 'rgba(37, 99, 235, 0.14)',
                        color: '#2563EB',
                        border: '1px solid rgba(37, 99, 235, 0.25)',
                      }
                    : { color: 'var(--text-secondary)' }
                }
                title="Search in conversation"
              >
                <Search className="h-4 w-4" />
              </button>
            </header>

            {inChatSearchOpen && (
              <div
                className="flex items-center gap-2 px-4 py-2"
                style={{
                  background: 'var(--glass-btn-bg)',
                  borderBottom: '1px solid var(--border-subtle)',
                }}
              >
                <Search className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
                <input
                  type="text"
                  autoFocus
                  value={inChatSearch}
                  onChange={(e) => setInChatSearch(e.target.value)}
                  placeholder="Search messages in this chat..."
                  className="flex-1 bg-transparent text-xs focus:outline-none"
                  style={{ color: 'var(--text-primary)' }}
                />
                {inChatSearch && (
                  <button
                    type="button"
                    onClick={() => setInChatSearch('')}
                    className="text-xs font-medium"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Clear
                  </button>
                )}
              </div>
            )}

            {/* Chat Wallpaper + Messages Feed */}
            <div
              className="flex-1 space-y-2 overflow-y-auto px-4 py-4 sm:px-6"
              style={{
                backgroundColor: 'transparent',
                backgroundImage: 'radial-gradient(var(--border-subtle) 1px, transparent 1px)',
                backgroundSize: '20px 20px',
              }}
            >
              {messagesQuery.isLoading ? (
                <LoadingSpinner label="Loading messages..." />
              ) : messages.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center text-center">
                  <div
                    className="rounded-full p-4"
                    style={{
                      background: 'var(--glass-btn-bg)',
                      border: '1px solid var(--border-subtle)',
                      boxShadow: 'var(--glass-highlight)',
                    }}
                  >
                    <MessageSquare className="h-6 w-6" style={{ color: '#2563EB' }} />
                  </div>
                  <p className="mt-3 text-sm font-semibold text-slate-800">
                    Start a conversation in {selectedConversation.title}
                  </p>
                  <p className="mt-1 max-w-sm text-xs text-slate-500">
                    Messages and shared files stay within your organization workspace.
                  </p>
                </div>
              ) : (
                messages.map((msg, idx) => {
                  const prev = idx > 0 ? messages[idx - 1] : null;
                  const currentDay = formatDateDivider(msg.createdAt);
                  const prevDay = prev ? formatDateDivider(prev.createdAt) : null;
                  const showDay = currentDay && currentDay !== prevDay;
                  const showSenderHeader =
                    !prev || showDay || prev.senderEmployeeId !== msg.senderEmployeeId;

                  return (
                    <div key={msg.id} className="space-y-2">
                      {showDay && (
                        <div className="flex justify-center py-1">
                          <span
                            className="rounded-full px-3 py-0.5 text-[11px] font-medium"
                            style={{
                              background: 'var(--glass-btn-bg)',
                              border: '1px solid var(--border-subtle)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            {currentDay}
                          </span>
                        </div>
                      )}
                      <MessageBubble
                        message={msg}
                        isMine={msg.senderEmployeeId === effectiveEmpId}
                        isGroup={Boolean(isGroup)}
                        showSenderHeader={showSenderHeader}
                        onReply={setReplyTarget}
                        onDelete={(id, scope) => deleteMutation.mutate({ messageId: id, scope })}
                        onDownloadAttachment={handleDownloadAttachment}
                      />
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {errorText && (
              <div className="border-t border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800">
                {errorText}
              </div>
            )}

            {/* Composer */}
            <div
              className="px-4 py-3"
              style={{
                background: 'var(--glass-bg)',
                borderTop: '1px solid var(--border-subtle)',
              }}
            >
              {replyTarget && (
                <div
                  className="mb-2 flex items-center justify-between gap-2 rounded-lg border-l-4 px-3 py-1.5 text-xs"
                  style={{
                    border: '1px solid var(--border-subtle)',
                    borderLeft: '4px solid #2563EB',
                    background: 'var(--glass-btn-bg)',
                  }}
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800">
                      Replying to {replyTarget.sender?.name || 'Team Member'}
                    </p>
                    <p className="truncate text-slate-500">
                      {replyTarget.body || replyTarget.attachment?.name || 'Attachment'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyTarget(null)}
                    className="rounded p-1 text-slate-400 hover:text-slate-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {pendingFile && (
                <div
                  className="mb-2 flex items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-xs"
                  style={{
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--glass-btn-bg)',
                  }}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <Paperclip className="h-3.5 w-3.5 shrink-0" style={{ color: '#2563EB' }} />
                    <span className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>
                      {pendingFile.name}
                    </span>
                    <span style={{ color: 'var(--text-muted)' }}>({formatBytes(pendingFile.size)})</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPendingFile(null);
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                    className="rounded p-1 hover:bg-slate-500/10"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!draftText.trim() && !pendingFile) return;
                  sendMutation.mutate();
                }}
                className="flex items-center gap-2"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  className="sr-only"
                  onChange={(e) => setPendingFile(e.target.files?.[0] || null)}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="glass-btn inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg p-0"
                  title="Attach file"
                >
                  <Paperclip className="h-4 w-4" />
                </button>

                <input
                  type="text"
                  value={draftText}
                  onChange={(e) => handleDraftChange(e.target.value)}
                  placeholder={`Message ${selectedConversation.title}...`}
                  className="h-10 flex-1 rounded-lg px-3.5 text-sm focus:outline-none"
                  style={{
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--input-bg)',
                    color: 'var(--text-primary)',
                  }}
                />

                <Button
                  type="submit"
                  size="sm"
                  loading={sendMutation.isPending}
                  disabled={!draftText.trim() && !pendingFile}
                  className="glass-btn-primary h-10 px-4"
                >
                  <Send className="h-4 w-4" />
                  Send
                </Button>
              </form>
            </div>
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center p-6 text-sm text-slate-500">
            Select a conversation to start chatting.
          </div>
        )}
      </section>
    </div>
  );
}
