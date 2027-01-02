import type { MetadataRoute } from "next";
import { query, EMPTY_ON_DB_ERROR } from "@/lib/db";
import { MIN_DESCRIPTION_CHARS } from "@/lib/content";
import { languageLinks, pageUrl, TRANSLATIONS } from "@/lib/i18n";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://ashbyhq-scraper.vercel.app";

export const revalidate = 86400;

// The pages every language has an indexed version of, each listing the others.
const translations: MetadataRoute.Sitemap = ["/home", "/"].flatMap((path) =>
  TRANSLATIONS.map((lang) => ({
    url: pageUrl(siteUrl, lang, path),
    lastModified: new Date(),
    changeFrequency: "weekly" as const,
    priority: 0.6,
    alternates: { languages: languageLinks(siteUrl, path) },
  }))
);

const staticUrls: MetadataRoute.Sitemap = [
  { url: `${siteUrl}/home`, lastModified: new Date(), changeFrequency: "weekly", priority: 1.0, alternates: { languages: languageLinks(siteUrl, "/home") } },
  { url: `${siteUrl}/insights`, lastModified: new Date(), changeFrequency: "daily", priority: 0.9 },
  { url: `${siteUrl}/open-source`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.5 },
  { url: `${siteUrl}/contact`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.5 },
  { url: `${siteUrl}/privacy`, lastModified: new Date(), changeFrequency: "yearly", priority: 0.3 },
  { url: siteUrl, lastModified: new Date(), changeFrequency: "hourly", priority: 0.9, alternates: { languages: languageLinks(siteUrl, "/") } },
  ...translations,
];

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
