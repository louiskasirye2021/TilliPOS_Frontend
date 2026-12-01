import pg from 'pg';

// bigint columns (money) come back as JS numbers; amounts stay far below 2^53.
pg.types.setTypeParser(20, (v) => Number(v));
// date columns (business days) stay as 'YYYY-MM-DD' strings, never shifted by time zones.
pg.types.setTypeParser(1082, (v) => v);

export type Db = pg.Pool;
export type Tx = pg.PoolClient;

export function createPool(connectionString: string): Db {
  return new pg.Pool({ connectionString, max: 10 });
}

/** Run fn in a transaction with no business context (platform tables only). */
export async function withTx<T>(db: Db, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const tx = await db.connect();
  try {
    await tx.query('BEGIN');
    const out = await fn(tx);
    await tx.query('COMMIT');
    return out;
  } catch (e) {
    await tx.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    tx.release();
  }
}

/**
 * Run fn in a transaction scoped to one business. Row-level security then
 * shows and accepts only that business's rows. Every business route goes
 * through here.
 */
export async function withBusiness<T>(db: Db, businessId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withTx(db, async (tx) => {
    await tx.query("SELECT set_config('app.business_id', $1, true)", [businessId]);
    return fn(tx);
  });
}
