import crypto from 'node:crypto';
import pg from 'pg';
import { Op } from 'sequelize';
import { env } from '../../config/env.js';
import { Employee, User } from '../../database/models/index.js';

let hydroPool = null;
function getHydroPool() {
  if (!hydroPool) {
    hydroPool = new pg.Pool({
      connectionString: env.HYDRO_DATABASE_URL,
      max: 5,
    });
  }
  return hydroPool;
}

function resolveHydroEmployeeId(wfEmp, hydroEmployees) {
  if (!wfEmp) return null;
  const code = String(wfEmp.employee_code || '').trim().toLowerCase();
  const email = String(wfEmp.user?.email || '').trim().toLowerCase();

  const match = hydroEmployees.find(
    (h) =>
      (code && (String(h.emp_code || '').trim().toLowerCase() === code || String(h.id || '').trim().toLowerCase() === code)) ||
      (email && h.email && String(h.email).trim().toLowerCase() === email)
  );
  return match ? String(match.id) : null;
}

async function findOrCreateDirectChat(client, senderId, recipientId, previewText, now) {
  const existing = await client.query(
    `SELECT c.id
     FROM public.chats c
     JOIN public.chat_members m1 ON m1.chat_id = c.id AND m1.employee_id = $1
     JOIN public.chat_members m2 ON m2.chat_id = c.id AND m2.employee_id = $2
     WHERE c.type = 'DIRECT'
     LIMIT 1`,
    [senderId, recipientId]
  );

  if (existing.rows.length > 0) {
    return existing.rows[0].id;
  }

  const chatId = crypto.randomUUID();
  await client.query(
    `INSERT INTO public.chats (id, type, last_message_text, last_message_at, created_at, updated_at)
     VALUES ($1, 'DIRECT', $2, $3, $3, $3)`,
    [chatId, previewText, now]
  );

  await client.query(
    `INSERT INTO public.chat_members (id, chat_id, employee_id, role, created_at, updated_at)
     VALUES ($1, $2, $3, 'MEMBER', $5, $5), ($4, $2, $6, 'MEMBER', $5, $5)`,
    [crypto.randomUUID(), chatId, senderId, crypto.randomUUID(), now, recipientId]
  );

  return chatId;
}

async function dispatchToHydroMobile(dispatches) {
  if (!dispatches.length) return;
  const dispatchUrl = process.env.HYDRO_INTERNAL_DISPATCH_URL || 'http://127.0.0.1:8000/api/internal/chat-dispatch';
  const internalKey = process.env.INTERNAL_API_SECRET || env.HYDRO_JWT_SECRET || 'super_secret_hrms_token_key_2026';

  const resp = await fetch(dispatchUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-internal-key': internalKey,
    },
    body: JSON.stringify({ dispatches }),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    console.warn('[GroupMobileFanout] Hydro internal chat-dispatch failed:', resp.status, errText);
  }
}

/**
 * Deliver a direct chat message into a specific employee's 1-on-1 Hydro mobile chat
 * and send real-time socket + FCM push notification to their mobile device.
 */
export async function deliverDirectChatToMobile({
  organizationId,
  messageId: providedMessageId = null,
  senderEmployeeId,
  senderName = 'Team Member',
  recipientEmployeeId,
  content,
  pushTitle = null,
  notifBody = null,
  createdAt = new Date(),
}) {
  if (!senderEmployeeId || !recipientEmployeeId || !content) return;
  try {
    const [senderEmp, recipientEmp] = await Promise.all([
      Employee.findOne({
        where: { id: senderEmployeeId, organization_id: organizationId },
        include: [{ model: User, as: 'user', attributes: ['id', 'name', 'email'] }],
      }),
      Employee.findOne({
        where: { id: recipientEmployeeId, organization_id: organizationId },
        include: [{ model: User, as: 'user', attributes: ['id', 'name', 'email'] }],
      }),
    ]);

    if (!recipientEmp) return;

    const pool = getHydroPool();
    const { rows: hydroEmployees } = await pool.query(
      `SELECT id, emp_code, email, name
       FROM public.location_employees
       WHERE status IS NULL OR UPPER(status) <> 'PAST'`
    );

    const hydroSenderId = resolveHydroEmployeeId(senderEmp, hydroEmployees) || 'admin';
    const hydroRecipientId = resolveHydroEmployeeId(recipientEmp, hydroEmployees);
    if (!hydroRecipientId || hydroRecipientId === hydroSenderId) return;

    const now = createdAt ? new Date(createdAt) : new Date();
    const createdIso = now.toISOString();
    const messageId = providedMessageId || crypto.randomUUID();
    let chatId;

    const client = await pool.connect();
    try {
      chatId = await findOrCreateDirectChat(client, hydroSenderId, hydroRecipientId, content, now);
      await client.query(
        `INSERT INTO public.messages (id, chat_id, sender_id, content, type, status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, 'TEXT', 'SENT', $5, $5)`,
        [messageId, chatId, hydroSenderId, content, now]
      );
      await client.query(
        `UPDATE public.chats
         SET last_message_text = $1, last_message_at = $2, updated_at = $2
         WHERE id = $3`,
        [content, now, chatId]
      );
    } finally {
      client.release();
    }

    await dispatchToHydroMobile([
      {
        chatId,
        messageId,
        senderId: hydroSenderId,
        senderName,
        pushTitle: pushTitle || senderName,
        recipientId: hydroRecipientId,
        content,
        notifBody: notifBody || content,
        type: 'TEXT',
        channelType: 'direct',
        attachments: [],
        createdAt: createdIso,
      },
    ]);
  } catch (err) {
    console.warn('[DirectMobileDeliver] Failed:', err?.message);
  }
}

/**
 * Fan out a workflow group message (department or organization) into each
 * respective member's 1-on-1 Hydro mobile chat, labeled with the group name,
 * and dispatch real-time socket + push notifications to their mobile devices.
 */
export async function fanoutGroupMessageToMobile({
  organizationId,
  channelType,
  departmentId = null,
  departmentName = null,
  senderEmployeeId,
  senderName = 'Team Member',
  body = '',
  attachment = null,
  createdAt = new Date(),
}) {
  if (channelType !== 'department' && channelType !== 'organization') {
    return;
  }

  const groupLabel = channelType === 'organization' ? 'All Team' : (departmentName || 'Group');
  const trimmedBody = String(body || '').trim();
  const attachmentSuffix = attachment?.name ? `📎 ${attachment.name}` : '';
  const bodyWithAttachment = [trimmedBody, attachmentSuffix].filter(Boolean).join('\n');
  const labeledContent = bodyWithAttachment
    ? `[${groupLabel}] ${bodyWithAttachment}`
    : `[${groupLabel}]`;

  try {
    const [senderEmp, targetEmployees] = await Promise.all([
      Employee.findOne({
        where: { id: senderEmployeeId, organization_id: organizationId },
        include: [{ model: User, as: 'user', attributes: ['id', 'name', 'email'] }],
      }),
      Employee.findAll({
        where: {
          organization_id: organizationId,
          employment_status: 'active',
          id: { [Op.ne]: senderEmployeeId },
          ...(channelType === 'department' && departmentId ? { department_id: departmentId } : {}),
        },
        include: [{ model: User, as: 'user', attributes: ['id', 'name', 'email'] }],
      }),
    ]);

    if (!targetEmployees.length) {
      return;
    }

    const pool = getHydroPool();
    const { rows: hydroEmployees } = await pool.query(
      `SELECT id, emp_code, email, name
       FROM public.location_employees
       WHERE status IS NULL OR UPPER(status) <> 'PAST'`
    );

    const hydroSenderId = resolveHydroEmployeeId(senderEmp, hydroEmployees) || 'admin';
    const now = createdAt ? new Date(createdAt) : new Date();
    const createdIso = now.toISOString();
    const dispatches = [];

    const client = await pool.connect();
    try {
      for (const recipientEmp of targetEmployees) {
        const hydroRecipientId = resolveHydroEmployeeId(recipientEmp, hydroEmployees);
        if (!hydroRecipientId || hydroRecipientId === hydroSenderId) {
          continue;
        }

        const chatId = await findOrCreateDirectChat(
          client,
          hydroSenderId,
          hydroRecipientId,
          labeledContent,
          now
        );

        const messageId = crypto.randomUUID();
        await client.query(
          `INSERT INTO public.messages (id, chat_id, sender_id, content, type, status, created_at, updated_at)
           VALUES ($1, $2, $3, $4, 'TEXT', 'SENT', $5, $5)`,
          [messageId, chatId, hydroSenderId, labeledContent, now]
        );

        await client.query(
          `UPDATE public.chats
           SET last_message_text = $1, last_message_at = $2, updated_at = $2
           WHERE id = $3`,
          [labeledContent, now, chatId]
        );

        dispatches.push({
          chatId,
          messageId,
          senderId: hydroSenderId,
          senderName,
          pushTitle: `${senderName} (${groupLabel})`,
          recipientId: hydroRecipientId,
          content: labeledContent,
          notifBody: labeledContent,
          type: 'TEXT',
          channelType: 'direct',
          channelName: groupLabel,
          attachments: [],
          createdAt: createdIso,
        });
      }
    } finally {
      client.release();
    }

    await dispatchToHydroMobile(dispatches);
  } catch (err) {
    console.warn('[GroupMobileFanout] Failed:', err?.message, { channelType, departmentId });
  }
}
