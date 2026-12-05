import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { sequelize } from '../../config/database.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { sanitizeFilename } from '../../utils/fileSignature.js';
import { readLocalFile } from '../../utils/localStorage.js';

const HYDRO_CHAT_UPLOAD_DIR = path.resolve(
  env.HYDRO_CHAT_UPLOAD_DIR || 'D:/hydro-copy/Hydro/storage/chat'
);
const HYDRO_EXPRESS_URL = (env.HYDRO_EXPRESS_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');

let bridgeTablePromise = null;

async function ensureChannelBridgeTable() {
  if (!bridgeTablePromise) {
    bridgeTablePromise = sequelize
      .query(
        `CREATE TABLE IF NOT EXISTS workflow.hydro_mirrored_channel_messages (
           public_message_id UUID PRIMARY KEY,
           source_message_id UUID NOT NULL,
           channel_type VARCHAR(30) NOT NULL,
           recipient_hydro_id VARCHAR(120) NOT NULL,
           created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
         )`
      )
      .catch((err) => {
        bridgeTablePromise = null;
        logger.warn({ err }, 'Could not ensure hydro_mirrored_channel_messages bridge table');
      });
  }
  await bridgeTablePromise;
}

async function buildEmployeeMapping(organizationId, transaction) {
  const [wfEmps] = await sequelize.query(
    `SELECT e.id AS wf_id, e.employee_code, e.department_id, e.employment_status,
            LOWER(u.email) AS email, u.name
     FROM workflow.employees e
     JOIN workflow.users u ON u.id = e.user_id
     WHERE e.organization_id = :organizationId`,
    { replacements: { organizationId }, transaction }
  );

  const [hydroEmps] = await sequelize.query(
    `SELECT id AS hydro_id, emp_code, name, LOWER(email) AS email,
            LOWER(TRIM(COALESCE(department, ''))) AS department,
            UPPER(COALESCE(status, 'ACTIVE')) AS status
     FROM public.location_employees`,
    { transaction }
  );

  const hydroByEmail = new Map();
  const hydroByCode = new Map();
  const hydroById = new Map();

  for (const h of hydroEmps) {
    const hId = String(h.hydro_id);
    hydroById.set(hId, h);
    if (h.email) hydroByEmail.set(h.email.trim(), hId);
    if (h.emp_code) hydroByCode.set(String(h.emp_code).trim().toLowerCase(), hId);
    hydroByCode.set(hId.trim().toLowerCase(), hId);
  }

  const wfToHydro = new Map();
  const hydroToWf = new Map();

  for (const w of wfEmps) {
    const emailKey = w.email ? w.email.trim() : '';
    const codeKey = w.employee_code ? String(w.employee_code).trim().toLowerCase() : '';
    const hId =
      (emailKey && hydroByEmail.get(emailKey)) ||
      (codeKey && hydroByCode.get(codeKey)) ||
      null;
    if (hId) {
      wfToHydro.set(String(w.wf_id), hId);
      hydroToWf.set(hId, String(w.wf_id));
    }
  }

  return { wfToHydro, hydroToWf, wfEmps, hydroEmps, hydroById };
}

function classifyPublicFileType(mimeType, fileName) {
  const mime = String(mimeType || '').toLowerCase();
  const ext = path.extname(String(fileName || '')).toLowerCase();
  if (mime.startsWith('image/') || ['.jpg', '.jpeg', '.png', '.gif', '.webp'].includes(ext)) {
    return 'IMAGE';
  }
  if (ext === '.pdf' || mime === 'application/pdf') return 'PDF';
  if (['.xlsx', '.xls', '.csv'].includes(ext)) return 'EXCEL';
  if (['.doc', '.docx'].includes(ext)) return 'WORD';
  if (['.zip', '.rar', '.7z'].includes(ext)) return 'ZIP';
  return 'DOCUMENT';
}

async function stageAttachmentForHydroDevices(messageId, attachmentFields) {
  if (!attachmentFields?.attachment_key || env.STORAGE_DRIVER !== 'local') {
    return null;
  }

  try {
    const buffer = await readLocalFile(attachmentFields.attachment_key);
    await fs.mkdir(HYDRO_CHAT_UPLOAD_DIR, { recursive: true });
    const safeName = sanitizeFilename(attachmentFields.attachment_name || 'attachment');
    const diskFilename = `${messageId}-${safeName}`;
    await fs.writeFile(path.join(HYDRO_CHAT_UPLOAD_DIR, diskFilename), buffer);

    const fileType = classifyPublicFileType(attachmentFields.attachment_mime, safeName);
    const appBase = (env.APP_URL || 'https://hydromaterials.in').replace(/\/+$/, '');
    const fileUrl = `${appBase}/storage/chat/${encodeURIComponent(diskFilename)}`;

    return {
      fileName: safeName,
      fileUrl,
      fileType,
      fileSize: Number(attachmentFields.attachment_size || buffer.length || 0),
      mimeType: attachmentFields.attachment_mime || 'application/octet-stream',
    };
  } catch (err) {
    logger.warn({ err, messageId }, 'Non-fatal staging chat attachment for mobile devices failed');
    return null;
  }
}

async function ensureDirectChatInPublic(senderHydroId, recipientHydroId, previewText, now, transaction) {
  const [existing] = await sequelize.query(
    `SELECT c.id
     FROM public.chats c
     JOIN public.chat_members m1 ON m1.chat_id = c.id AND m1.employee_id = :senderHydroId
     JOIN public.chat_members m2 ON m2.chat_id = c.id AND m2.employee_id = :recipientHydroId
     WHERE UPPER(c.type) = 'DIRECT'
     LIMIT 1`,
    { replacements: { senderHydroId, recipientHydroId }, transaction }
  );

  let chatId = existing[0]?.id;
  if (!chatId) {
    chatId = crypto.randomUUID();
    await sequelize.query(
      `INSERT INTO public.chats (id, type, last_message_text, last_message_at, created_at, updated_at)
       VALUES (:chatId, 'DIRECT', :text, :now, :now, :now)`,
      { replacements: { chatId, text: previewText, now }, transaction }
    );
    await sequelize.query(
      `INSERT INTO public.chat_members (id, chat_id, employee_id, role, created_at, updated_at)
       VALUES (:m1, :chatId, :senderHydroId, 'MEMBER', :now, :now),
              (:m2, :chatId, :recipientHydroId, 'MEMBER', :now, :now)`,
      {
        replacements: {
          m1: crypto.randomUUID(),
          m2: crypto.randomUUID(),
          chatId,
          senderHydroId,
          recipientHydroId,
          now,
        },
        transaction,
      }
    );
  } else {
    await sequelize.query(
      `UPDATE public.chats
       SET last_message_text = :text, last_message_at = :now, updated_at = :now
       WHERE id = :chatId`,
      { replacements: { chatId, text: previewText, now }, transaction }
    );
  }

  return chatId;
}

export async function syncHydroAppDirectMessages({
  organizationId,
  currentEmployeeId,
  peerEmployeeId = null,
  transaction,
}) {
  try {
    await ensureChannelBridgeTable();
    const { wfToHydro, hydroToWf } = await buildEmployeeMapping(organizationId, transaction);
    const currentHydroId = wfToHydro.get(String(currentEmployeeId));
    if (!currentHydroId) return;

    const peerHydroId = peerEmployeeId ? wfToHydro.get(String(peerEmployeeId)) : null;
    if (peerEmployeeId && !peerHydroId) return;

    const [chatRows] = await sequelize.query(
      `SELECT DISTINCT cm1.chat_id, cm2.employee_id AS peer_hydro_id
       FROM public.chat_members cm1
       JOIN public.chats c ON c.id = cm1.chat_id AND UPPER(c.type) = 'DIRECT'
       JOIN public.chat_members cm2 ON cm2.chat_id = cm1.chat_id AND cm2.employee_id <> cm1.employee_id
       WHERE cm1.employee_id = :currentHydroId
         ${peerHydroId ? 'AND cm2.employee_id = :peerHydroId' : ''}`,
      {
        replacements: { currentHydroId, ...(peerHydroId ? { peerHydroId } : {}) },
        transaction,
      }
    );

    if (!chatRows.length) return;

    for (const chat of chatRows) {
      const targetWfId = hydroToWf.get(String(chat.peer_hydro_id));
      if (!targetWfId) continue;

      const [appMsgs] = await sequelize.query(
        `SELECT m.id, m.sender_id, m.content, m.created_at, m.updated_at
         FROM public.messages m
         WHERE m.chat_id = :chatId
           AND m.content IS NOT NULL
           AND LENGTH(TRIM(m.content)) > 0
           AND NOT EXISTS (
             SELECT 1
             FROM workflow.hydro_mirrored_channel_messages hm
             WHERE hm.public_message_id = m.id
           )
         ORDER BY m.created_at DESC
         LIMIT 100`,
        { replacements: { chatId: chat.chat_id }, transaction }
      );

      for (const m of appMsgs) {
        const senderIsCurrent = String(m.sender_id) === String(currentHydroId);
        const senderWfId = senderIsCurrent ? String(currentEmployeeId) : targetWfId;
        const recipientWfId = senderIsCurrent ? targetWfId : String(currentEmployeeId);

        await sequelize.query(
          `INSERT INTO workflow.org_messages (
             id, organization_id, channel_type, sender_employee_id, recipient_employee_id,
             body, created_at, updated_at
           ) VALUES (
             :id, :organizationId, 'direct', :senderWfId, :recipientWfId,
             :body, :createdAt, :updatedAt
           )
           ON CONFLICT (id) DO NOTHING`,
          {
            replacements: {
              id: m.id,
              organizationId,
              senderWfId,
              recipientWfId,
              body: m.content,
              createdAt: m.created_at,
              updatedAt: m.updated_at || m.created_at,
            },
            transaction,
          }
        );
      }
    }
  } catch (err) {
    logger.warn({ err }, 'Non-fatal Hydro app chat sync error');
  }
}

export async function deliverWorkflowMessageToEmployeeDevices({
  organizationId,
  channelType,
  messageId,
  senderEmployeeId,
  senderName = 'Team Member',
  recipientEmployeeId = null,
  departmentId = null,
  body = '',
  replyToMessageId = null,
  attachmentFields = null,
  createdAt = null,
}) {
  const trimmedBody = String(body || '').trim();
  if (!trimmedBody && !attachmentFields?.attachment_key) return;

  try {
    await ensureChannelBridgeTable();

    const stagedAttachment = await stageAttachmentForHydroDevices(messageId, attachmentFields);
    const now = createdAt ? new Date(createdAt) : new Date();
    const nowIso = now.toISOString();
    const publicMsgType = stagedAttachment
      ? stagedAttachment.fileType === 'IMAGE'
        ? 'IMAGE'
        : 'DOCUMENT'
      : 'TEXT';

    const dispatches = [];

    await sequelize.transaction(async (transaction) => {
      const { wfToHydro, wfEmps, hydroEmps, hydroById } = await buildEmployeeMapping(
        organizationId,
        transaction
      );

      let senderHydroId = wfToHydro.get(String(senderEmployeeId)) || null;
      if (!senderHydroId) {
        senderHydroId = hydroById.has('admin') ? 'admin' : 'admin';
      }

      const targetHydroIds = new Set();
      let channelLabel = null;

      if (channelType === 'direct' && recipientEmployeeId) {
        const directTarget = wfToHydro.get(String(recipientEmployeeId));
        if (directTarget && directTarget !== senderHydroId) {
          targetHydroIds.add(directTarget);
        }
      } else if (channelType === 'department' && departmentId) {
        const [deptRows] = await sequelize.query(
          `SELECT name FROM workflow.departments WHERE id = :departmentId LIMIT 1`,
          { replacements: { departmentId }, transaction }
        );
        channelLabel = deptRows[0]?.name || 'Department';
        const deptKey = channelLabel.trim().toLowerCase();

        for (const w of wfEmps) {
          if (
            w.department_id === departmentId &&
            String(w.wf_id) !== String(senderEmployeeId) &&
            String(w.employment_status || 'active').toLowerCase() === 'active'
          ) {
            const hId = wfToHydro.get(String(w.wf_id));
            if (hId && hId !== senderHydroId && hId !== 'admin') {
              targetHydroIds.add(hId);
            }
          }
        }

        for (const h of hydroEmps) {
          const hId = String(h.hydro_id);
          if (
            h.status !== 'PAST' &&
            h.department === deptKey &&
            hId !== senderHydroId &&
            hId !== 'admin'
          ) {
            targetHydroIds.add(hId);
          }
        }
      } else if (channelType === 'organization') {
        channelLabel = 'All Team';

        for (const w of wfEmps) {
          if (
            String(w.wf_id) !== String(senderEmployeeId) &&
            String(w.employment_status || 'active').toLowerCase() === 'active'
          ) {
            const hId = wfToHydro.get(String(w.wf_id));
            if (hId && hId !== senderHydroId && hId !== 'admin') {
              targetHydroIds.add(hId);
            }
          }
        }

        for (const h of hydroEmps) {
          const hId = String(h.hydro_id);
          if (h.status !== 'PAST' && hId !== senderHydroId && hId !== 'admin') {
            targetHydroIds.add(hId);
          }
        }
      }

      if (targetHydroIds.size === 0) return;

      const baseContent =
        trimmedBody || (stagedAttachment ? `[${stagedAttachment.fileName}]` : '');
      const storedContent = channelLabel
        ? `[${channelLabel}] ${baseContent}`.trim()
        : baseContent;
      const previewText =
        storedContent ||
        (stagedAttachment
          ? stagedAttachment.fileType === 'IMAGE'
            ? '📷 Photo'
            : `📄 ${stagedAttachment.fileName}`
          : '[TEXT]');
      const pushTitle = channelLabel ? `${senderName} (${channelLabel})` : senderName;

      for (const recipientHydroId of targetHydroIds) {
        const chatId = await ensureDirectChatInPublic(
          senderHydroId,
          recipientHydroId,
          previewText,
          now,
          transaction
        );

        const isDirect = channelType === 'direct';
        const publicMessageId = isDirect ? messageId : crypto.randomUUID();

        let resolvedParentId = null;
        if (isDirect && replyToMessageId) {
          const [parentRows] = await sequelize.query(
            `SELECT id FROM public.messages WHERE id = :replyToMessageId AND chat_id = :chatId LIMIT 1`,
            { replacements: { replyToMessageId, chatId }, transaction }
          );
          if (parentRows.length > 0) {
            resolvedParentId = replyToMessageId;
          }
        }

        await sequelize.query(
          `INSERT INTO public.messages (
             id, chat_id, sender_id, content, type, parent_message_id, status, created_at, updated_at
           ) VALUES (
             :msgId, :chatId, :senderHydroId, :content, :msgType, :parentId, 'SENT', :now, :now
           )
           ON CONFLICT (id) DO NOTHING`,
          {
            replacements: {
              msgId: publicMessageId,
              chatId,
              senderHydroId,
              content: storedContent,
              msgType: publicMsgType,
              parentId: resolvedParentId,
              now,
            },
            transaction,
          }
        );

        if (!isDirect) {
          await sequelize.query(
            `INSERT INTO workflow.hydro_mirrored_channel_messages (
               public_message_id, source_message_id, channel_type, recipient_hydro_id
             ) VALUES (:publicMessageId, :sourceMessageId, :channelType, :recipientHydroId)
             ON CONFLICT (public_message_id) DO NOTHING`,
            {
              replacements: {
                publicMessageId,
                sourceMessageId: messageId,
                channelType,
                recipientHydroId,
              },
              transaction,
            }
          );
        }

        const publicAttachments = [];
        if (stagedAttachment) {
          const attId = crypto.randomUUID();
          await sequelize.query(
            `INSERT INTO public.attachments (
               id, message_id, file_name, file_url, file_type, file_size, mime_type, created_at, updated_at
             ) VALUES (
               :id, :messageId, :fileName, :fileUrl, :fileType, :fileSize, :mimeType, :now, :now
             )`,
            {
              replacements: {
                id: attId,
                messageId: publicMessageId,
                fileName: stagedAttachment.fileName,
                fileUrl: stagedAttachment.fileUrl,
                fileType: stagedAttachment.fileType,
                fileSize: stagedAttachment.fileSize,
                mimeType: stagedAttachment.mimeType,
                now,
              },
              transaction,
            }
          );
          publicAttachments.push({
            id: attId,
            messageId: publicMessageId,
            fileName: stagedAttachment.fileName,
            fileUrl: stagedAttachment.fileUrl,
            fileType: stagedAttachment.fileType,
            fileSize: stagedAttachment.fileSize,
            mimeType: stagedAttachment.mimeType,
          });
        }

        dispatches.push({
          chatId,
          messageId: publicMessageId,
          senderId: senderHydroId,
          senderName,
          pushTitle,
          notifBody: trimmedBody || undefined,
          recipientId: recipientHydroId,
          content: storedContent,
          type: publicMsgType,
          parentMessageId: resolvedParentId,
          attachments: publicAttachments,
          createdAt: nowIso,
          channelType,
          channelName: channelLabel,
        });
      }
    });

    if (dispatches.length > 0) {
      const response = await fetch(`${HYDRO_EXPRESS_URL}/api/internal/chat-dispatch`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-internal-key': env.HYDRO_JWT_SECRET,
        },
        body: JSON.stringify({ dispatches }),
        signal: AbortSignal.timeout(8000),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        logger.warn(
          { status: response.status, body: text, count: dispatches.length },
          'Hydro Express internal chat dispatch returned non-OK status'
        );
      }
    }
  } catch (err) {
    logger.warn({ err, channelType, messageId }, 'Non-fatal Hydro device message delivery error');
  }
}

export async function mirrorDirectMessageToHydroApp(params) {
  return deliverWorkflowMessageToEmployeeDevices({
    ...params,
    channelType: 'direct',
  });
}
