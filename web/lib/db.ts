import { Pool, type PoolConfig, type QueryResultRow } from "pg";
import { SEARCH_SETTINGS } from "./search-terms";

let pool: Pool | null = null;
let feedPool: Pool | null = null;
let searchPool: Pool | null = null;

// CI and local builds have no database, so they prerender empty pages. The deploy
// build sets REQUIRE_DB: failing it beats shipping an empty site. At runtime a
// failed query is always an error, never an empty result.
export const EMPTY_ON_DB_ERROR = process.env.NEXT_PHASE === "phase-production-build" && !process.env.REQUIRE_DB;

// Exported so @auth/pg-adapter (web/auth.ts) can share this same pool instead
// of opening a second connection pool to the same Postgres instance.
export function getDbPool(): Pool {
  // One long-lived server shares this pool, so it can use more than a serverless instance did.
  return (pool ??= createPool({ max: Number(process.env.DB_POOL_MAX) || 3 }));
}

function createPool(options: PoolConfig): Pool {
  const url = (process.env.DATABASE_URL || "").trim();
  const created = new Pool({
    connectionString: url,
    ssl: url.includes("sslmode=require") ? { rejectUnauthorized: false } : false,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
    ...options,
  });
  created.on("error", () => {});
  return created;
}

type Params = (string | number | boolean | null | string[])[];

export function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: Params
): Promise<{ rows: T[]; rowCount: number | null }> {
  return getDbPool().query<T>(text, params);
}

// Feed queries only. Their own few connections, so slow ones can't take those that
// sign-in, saved jobs and job pages need, and a time limit, because a query keeps
// running after its visitor has left (178 s seen on 2026-12-22). The deploy build has
// no limit: it reads a cold database once.
export function feedQuery<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: Params
): Promise<{ rows: T[]; rowCount: number | null }> {
  feedPool ??= createPool({ max: 5, statement_timeout: process.env.REQUIRE_DB ? undefined : 15000 });
  return feedPool.query<T>(text, params);
}

// Searches: the same, with planner settings that would slow the feed's own queries.
export function searchQuery<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: Params
): Promise<{ rows: T[]; rowCount: number | null }> {
  searchPool ??= createPool({ max: 4, statement_timeout: 15000, options: SEARCH_SETTINGS });
  return searchPool.query<T>(text, params);
}
