import type { MetadataRoute } from "next";
import { query, EMPTY_ON_DB_ERROR } from "@/lib/db";
import { MIN_DESCRIPTION_CHARS } from "@/lib/content";
import { languageLinks, pageUrl, TRANSLATIONS } from "@/lib/i18n";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://ashbyhq-scraper.vercel.app";

export const revalidate = 86400;

const pages: [path: string, changeFrequency: "hourly" | "daily" | "weekly" | "monthly" | "yearly", priority: number][] = [
  ["/home", "weekly", 1.0],
  ["/", "hourly", 0.9],
  ["/insights", "daily", 0.9],
  ["/open-source", "monthly", 0.5],
  ["/contact", "monthly", 0.5],
  ["/privacy", "yearly", 0.3],
];

// Each page in every language, English first, all listing the others.
const staticUrls: MetadataRoute.Sitemap = (["en", ...TRANSLATIONS] as const).flatMap((lang) =>
  pages.map(([path, changeFrequency, priority]) => ({
    url: pageUrl(siteUrl, lang, path),
    lastModified: new Date(),
    changeFrequency,
    priority: lang === "en" ? priority : priority * 0.6,
    alternates: { languages: languageLinks(siteUrl, path) },
  }))
);

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  try {
    // Only pages with a real description: Workday and SmartRecruiters list no
    // description at all, and AdSense rejected the site for empty pages.
    // created_at, not updated_at: the scraper bumps updated_at on every job
    // nightly (touchJob), so all 5000 entries claimed "modified today" every
    // day and invited crawlers to re-fetch (and re-render) them all.
    const { rows } = await query<{ job_id: string; created_at: string }>(
      `SELECT job_id, created_at
       FROM jobs
       WHERE is_active = TRUE AND length(btrim(description, E' \\t\\r\\n')) >= $1
       ORDER BY created_at DESC
       LIMIT 5000`,
      [MIN_DESCRIPTION_CHARS]
    );

    const jobUrls: MetadataRoute.Sitemap = rows
      .filter((row) => row.job_id && row.created_at)
      .map((row) => ({
        url: `${siteUrl}/jobs/${row.job_id}`,
        lastModified: new Date(row.created_at),
        changeFrequency: "weekly" as const,
        priority: 0.7,
      }));

    return [...staticUrls, ...jobUrls];
  } catch (err) {
    // Thrown, the last good sitemap stays up instead of one with no jobs for a day.
    if (EMPTY_ON_DB_ERROR) return staticUrls;
    throw err;
  }
}
