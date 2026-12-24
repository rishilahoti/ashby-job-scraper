import type { MetadataRoute } from "next";
import { query, EMPTY_ON_DB_ERROR } from "@/lib/db";
import { MIN_DESCRIPTION_CHARS } from "@/lib/content";

export const revalidate = 86400;

// /old/sitemap.xml, for Search Console only. The site moved here from this
// address on 2026-10-15, but Google stopped visiting the old job pages (12.9K
// still indexed on 2026-12-24), so it never sees their redirects. Listing them
// asks it to look again. Served here because the old host has no database.
// Temporary: a sitemap also hints "this is the main address", so delete this
// file once the old property has few indexed pages. /home is left out for that.
const MOVED = "2026-10-15";

export default async function oldSitemap(): Promise<MetadataRoute.Sitemap> {
  try {
    const { rows } = await query<{ job_id: string }>(
      `SELECT DISTINCT job_id
       FROM jobs
       WHERE is_active = TRUE AND created_at < $1 AND length(btrim(description, E' \\t\\r\\n')) >= $2
       LIMIT 50000`,
      [MOVED, MIN_DESCRIPTION_CHARS]
    );
    return rows.map((row) => ({
      url: `https://ashbyhq-scraper.vercel.app/jobs/${row.job_id}`,
      lastModified: MOVED,
    }));
  } catch (err) {
    if (EMPTY_ON_DB_ERROR) return [];
    throw err;
  }
}
