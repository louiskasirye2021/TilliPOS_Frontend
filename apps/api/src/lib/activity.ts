import { uuidv7 } from '@tilli/core';
import type { Tx } from '../db/pool.js';

export async function logActivity(tx: Tx, e: { businessId: string; action: string; userId?: string | null; branchId?: string | null; deviceId?: string | null; details?: Record<string, unknown> }) {
  await tx.query(
    'INSERT INTO activity_log (id, business_id, branch_id, user_id, device_id, action, details) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [uuidv7(), e.businessId, e.branchId ?? null, e.userId ?? null, e.deviceId ?? null, e.action, e.details ?? {}],
  );
}
