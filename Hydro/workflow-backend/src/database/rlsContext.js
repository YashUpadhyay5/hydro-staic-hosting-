import { sequelize } from '../config/database.js';

/**
 * Sets a transaction-local PostgreSQL runtime configuration variable (`is_local = true`)
 * so tenant/session context never leaks across pooled database connections.
 */
export async function setTransactionConfig(transaction, key, value) {
  await sequelize.query('SELECT set_config(:key, :value, true)', {
    replacements: { key, value: value == null ? '' : String(value) },
    transaction,
  });
}

export async function withTenantTransaction(organizationId, callback, options = {}) {
  if (!organizationId) {
    throw new Error('organizationId is required for tenant-scoped transaction');
  }

  return sequelize.transaction(options, async (transaction) => {
    await setTransactionConfig(transaction, 'app.current_organization_id', organizationId);
    return callback(transaction);
  });
}

export async function withAuthUserTransaction(userId, callback, options = {}) {
  if (!userId) {
    throw new Error('userId is required for auth user transaction');
  }

  return sequelize.transaction(options, async (transaction) => {
    await setTransactionConfig(transaction, 'app.current_user_id', userId);
    return callback(transaction);
  });
}

export async function withRefreshTokenTransaction(refreshTokenHash, callback, options = {}) {
  if (!refreshTokenHash) {
    throw new Error('refreshTokenHash is required for refresh transaction');
  }

  return sequelize.transaction(options, async (transaction) => {
    await setTransactionConfig(transaction, 'app.refresh_token_hash', refreshTokenHash);
    return callback(transaction);
  });
}

export async function withInvitationTokenTransaction(invitationTokenHash, callback, options = {}) {
  if (!invitationTokenHash) {
    throw new Error('invitationTokenHash is required for invitation transaction');
  }

  return sequelize.transaction(options, async (transaction) => {
    await setTransactionConfig(transaction, 'app.invitation_token_hash', invitationTokenHash);
    return callback(transaction);
  });
}
