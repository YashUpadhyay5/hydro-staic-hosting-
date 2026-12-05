import { describe, expect, it, vi } from 'vitest';
import { sequelize } from '../../src/config/database.js';
import { withTenantTransaction } from '../../src/database/rlsContext.js';
import { validate } from '../../src/middleware/validate.js';
import { z } from 'zod';

describe('RLS Tenant Context & Validation Middleware', () => {
  it('rejects missing organizationId before starting transaction', async () => {
    await expect(withTenantTransaction('', async () => {})).rejects.toThrow(
      'organizationId is required'
    );
  });

  it('sets transaction-local app.current_organization_id inside transaction', async () => {
    const fakeTx = { id: 'tx-1' };
    const txSpy = vi.spyOn(sequelize, 'transaction').mockImplementation(async (_opts, fn) => fn(fakeTx));
    const querySpy = vi.spyOn(sequelize, 'query').mockResolvedValue([[], 0]);

    const result = await withTenantTransaction('org-uuid-123', async (tx) => {
      expect(tx).toBe(fakeTx);
      return 'ok';
    });

    expect(result).toBe('ok');
    expect(querySpy).toHaveBeenCalledWith(
      'SELECT set_config(:key, :value, true)',
      {
        replacements: { key: 'app.current_organization_id', value: 'org-uuid-123' },
        transaction: fakeTx,
      }
    );

    txSpy.mockRestore();
    querySpy.mockRestore();
  });

  it('validates body and query without mutating Express 5 req.query directly', () => {
    const middleware = validate({
      body: z.object({ name: z.string().min(2) }),
      query: z.object({ page: z.coerce.number().int().positive() }),
    });

    const req = { body: { name: 'Acme', extra: 'strip-me' }, query: { page: '2' }, params: {} };
    const next = vi.fn();

    middleware(req, {}, next);

    expect(next).toHaveBeenCalledWith();
    expect(req.body).toEqual({ name: 'Acme' });
    expect(req.validated.query).toEqual({ page: 2 });
  });
});
