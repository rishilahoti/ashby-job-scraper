import { Pool, type QueryResultRow } from "pg";

let pool: Pool | null = null;

// Exported so @auth/pg-adapter (web/auth.ts) can share this same pool instead
// of opening a second connection pool to the same Postgres instance.
export function getDbPool(): Pool {
  if (pool) return pool;
  const url = (process.env.DATABASE_URL || "").trim();
  pool = new Pool({
    connectionString: url,
    ssl: url.includes("sslmode=require") ? { rejectUnauthorized: false } : false,
    // One long-lived server shares this pool, so it can use more than a serverless instance did.
    max: Number(process.env.DB_POOL_MAX) || 3,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });
  pool.on("error", () => {});
  return pool;
}

export function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: (string | number | boolean | null | string[])[]
): Promise<{ rows: T[]; rowCount: number | null }> {
  return getDbPool().query<T>(text, params);
}
