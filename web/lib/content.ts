import type { Job } from "./types";

// Indexing and sitemap eligibility only. Employer listings never load ads.
export const MIN_DESCRIPTION_CHARS = 500;

export const hasContent = (job: Pick<Job, "isActive" | "description">) =>
  job.isActive && (job.description?.trim().length ?? 0) >= MIN_DESCRIPTION_CHARS;
