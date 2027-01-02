import type { EmploymentFilter } from "./employment-type";

export interface Job {
  id: number;
  jobId: string;
  company: string;
  source: string;
  title: string;
  location: string;
  team: string | null;
  department: string | null;
  employmentType: string | null;
  remote: boolean;
  description: string;
  applyUrl: string;
  jobUrl: string;
  publishedAt: string;
  scrapedAt: string;
  compensationSummary: string | null;
  compensationMin: number | null;
  compensationMax: number | null;
  compensationCurrency: string | null;
  compensationInterval: string | null;
  contentHash: string;
  isActive: boolean;
}

export interface JobWithScore extends Job {
  score: number;
  matchedKeywords: string[];
}

export interface JobFilters {
  search?: string;
  company?: string;
  source?: string[];
  remote?: boolean;
  minScore?: number;
  employmentType?: EmploymentFilter;
  departments?: string[];
  locations?: string[];
  tags?: string[];
  // Resume match: jobs with any of these tags, most shared tags first.
  match?: string[];
  // Jobs asking at most this many years of experience, or not saying.
  maxYears?: number;
  sort?: "score" | "newest" | "oldest";
  // The visitor's country (a place label): a search puts its jobs first.
  near?: string;
  page?: number;
  limit?: number;
}

export interface PaginatedResult<T> {
  data: T[];
  total: number;
  page: number;
  totalPages: number;
}
