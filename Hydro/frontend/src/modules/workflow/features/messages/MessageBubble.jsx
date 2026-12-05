import { Check, CheckCheck, Download, FileText, Languages, Reply, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { MessageDeletePanel } from '../../components/common/MessageDeletePanel.jsx';
import { MessageTranslatePanel } from '../../components/common/MessageTranslatePanel.jsx';
import { useMessageTranslation } from '../../hooks/useMessageTranslation.js';
import { formatBytes } from '../../utils/fileHelpers.js';
import { shouldHandleMessageBubbleClick } from '../../utils/translationLanguages.js';

function formatBubbleTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

export function MessageBubble({
  message,
  isMine,
  isGroup,
  showSenderHeader,
  onReply,
  onDelete,
  onDownloadAttachment,
}) {
  const senderName = message.sender?.name || 'Team Member';
  const translateState = useMessageTranslation(message.isDeleted ? '' : message.body);
  const [deleteMenuOpen, setDeleteMenuOpen] = useState(false);

  return (
    <div className={`group flex ${isMine ? 'justify-end' : 'justify-start'}`}>
      <div
        onClick={(e) => {
          if (translateState.canTranslate && shouldHandleMessageBubbleClick(e)) {
            setDeleteMenuOpen(false);
            translateState.togglePicker();
          }
        }}
        title={translateState.canTranslate ? 'Click message to translate' : undefined}
        className={`wf-chat-bubble relative max-w-[82%] rounded-2xl px-3.5 py-2 text-sm sm:max-w-[70%] ${
          translateState.canTranslate ? 'cursor-pointer' : ''
        } ${
          isMine ? 'wf-chat-bubble-own rounded-tr-sm text-white' : 'rounded-tl-sm'
        }`}
        style={
          isMine
            ? undefined
            : {
                background: 'var(--glass-bg-elevated, var(--glass-bg))',
                border: '1px solid var(--border-subtle)',
                color: 'var(--text-primary)',
                boxShadow: '0 2px 8px rgba(15, 23, 42, 0.04)',
              }
        }
      >
        {/* Sender Name inside group channels */}
        {isGroup && !isMine && showSenderHeader && (
          <div className="mb-0.5 flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: '#2563EB' }}>
            <span>{senderName}</span>
            {message.sender?.isManager && (
              <span
                className="rounded px-1 py-0.2 text-[9px] font-semibold"
                style={{ background: 'rgba(37, 99, 235, 0.12)', color: '#2563EB' }}
              >
                Manager
              </span>
            )}
          </div>
        )}

        {/* Quoted Reply Context */}
        {message.replyTo && !message.isDeleted && (
          <div
            className="mb-1.5 rounded-lg border-l-2 px-2.5 py-1 text-xs"
            style={
              isMine
                ? {
                    borderLeftColor: 'rgba(255, 255, 255, 0.75)',
                    background: 'rgba(255, 255, 255, 0.14)',
                    color: 'rgba(255, 255, 255, 0.92)',
                  }
                : {
                    borderLeftColor: '#2563EB',
                    background: 'var(--glass-btn-bg)',
                    color: 'var(--text-secondary)',
                  }
            }
          >
            <p className="font-semibold">{message.replyTo.senderName}</p>
            <p className="truncate opacity-90">
              {message.replyTo.body || message.replyTo.attachmentName || 'Attachment'}
            </p>
          </div>
        )}

        {/* File Attachment */}
        {message.attachment && !message.isDeleted && (
          <button
            type="button"
            onClick={() => onDownloadAttachment(message.id)}
            className={`mb-1.5 flex w-full items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left text-xs transition ${
              isMine ? 'hover:bg-white/20' : 'hover:bg-slate-500/10'
            }`}
            style={
              isMine
                ? {
                    borderColor: 'rgba(255, 255, 255, 0.25)',
                    background: 'rgba(255, 255, 255, 0.14)',
                    color: '#ffffff',
                  }
                : {
                    borderColor: 'var(--border-subtle)',
                    background: 'var(--glass-btn-bg)',
                    color: 'var(--text-primary)',
                  }
            }
          >
            <FileText className="h-4 w-4 shrink-0 text-indigo-400" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{message.attachment.name}</p>
              <p className={`text-[10px] ${isMine ? 'text-slate-300' : 'text-slate-500'}`}>
                {formatBytes(message.attachment.fileSize)}
              </p>
            </div>
            <Download className="h-3.5 w-3.5 shrink-0 opacity-80" />
          </button>
        )}

        {/* Body */}
        {message.body && (
          <p
            className={`whitespace-pre-wrap break-words text-[13.5px] leading-relaxed ${
              message.isDeleted ? 'italic opacity-70' : ''
            }`}
          >
            {message.body}
          </p>
        )}

        <MessageTranslatePanel state={translateState} isOwnBubble={isMine} />

        <MessageDeletePanel
          isOpen={deleteMenuOpen}
          isOwn={isMine}
          isDeleted={Boolean(message.isDeleted)}
          onCancel={() => setDeleteMenuOpen(false)}
          onSelectScope={(scope) => {
            setDeleteMenuOpen(false);
            onDelete(message.id, scope);
          }}
          isOwnBubble={isMine}
        />

        {/* Timestamp, Read Receipt, Hover Actions */}
        <div
          className={`mt-1 flex items-center justify-end gap-1.5 text-[10px] ${
            isMine ? 'text-slate-300' : 'text-slate-400'
          }`}
        >
          <div className="mr-1 flex items-center gap-1 opacity-75 transition sm:opacity-65 sm:group-hover:opacity-100">
            {!message.isDeleted && translateState.canTranslate && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setDeleteMenuOpen(false);
                  translateState.togglePicker();
                }}
                className={`rounded p-0.5 ${
                  isMine ? 'hover:bg-white/15 hover:text-white' : 'hover:bg-slate-500/10'
                }`}
                title="Translate message"
              >
                <Languages className="h-3 w-3" />
              </button>
            )}
            {!message.isDeleted && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onReply(message);
                }}
                className={`rounded p-0.5 ${
                  isMine ? 'hover:bg-white/15 hover:text-white' : 'hover:bg-slate-500/10'
                }`}
                title="Reply"
              >
                <Reply className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                translateState.setPickerOpen(false);
                setDeleteMenuOpen((prev) => !prev);
              }}
              className={`rounded p-0.5 ${
                isMine
                  ? 'hover:bg-white/15 hover:text-rose-200'
                  : 'hover:bg-slate-500/10 hover:text-rose-600'
              }`}
              title="Delete options"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>

          <span>{formatBubbleTime(message.createdAt)}</span>

          {isMine && !message.isDeleted && message.channelType === 'direct' && (
            message.isRead ? (
              <CheckCheck className="h-3.5 w-3.5 text-sky-400" title="Read" />
            ) : (
              <Check className="h-3.5 w-3.5 text-slate-400" title="Delivered" />
            )
          )}
        </div>
      </div>
    </div>
  );
}
