import pg from 'pg';

export type QueryFn = (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;

let pool: pg.Pool | undefined;

/** One small pool per instance, against the Neon branch in DATABASE_URL. */
export const query: QueryFn = async (sql, params) => {
  if (!pool) {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not configured');
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
  }
  const result = await pool.query(sql, params);
  return { rows: result.rows };
};
