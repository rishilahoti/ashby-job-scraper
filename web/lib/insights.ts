import type { JobWithScore } from "./types";

export type JobDetail = JobWithScore & {
  departmentGroup: string | null;
  minYears: number | null;
  annualMidpoint: number | null;
  locationRaw: string | null;
  places: string[] | null;
};

export type Trend = { name: string; recent: number; previous: number };

export type HiringReport = {
  asOf: string;
  departments: (Trend & { remote: number; known: number; early: number })[];
  employers: Trend[];
  skills: Trend[];
  salaries: { department: string; currency: string; samples: number; quartiles: number[] }[];
};

export function dateRange(asOf: string, offset: number, days = 7, locale = "en-US") {
  const day = (back: number) => new Date(Date.parse(asOf) - back * 86400000)
    .toLocaleDateString(locale, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  return `${day(offset + days)} – ${day(offset + 1)}`;
}

export const formatNumber = (value: number, locale = "en-US") => Math.round(value).toLocaleString(locale);
export const share = (part: number, total: number) => total ? `${(100 * part / total).toFixed(1)}%` : "—";

// Tags match plain words, so outside technical roles they mislead: "react
// calmly" tags a nurse with react.
export const TECH_GROUPS = ["Engineering", "Data & AI", "Security", "IT"];
// "Mentor junior engineers" tags a senior role with junior.
const LEVEL_TAGS = ["new grad", "entry level", "junior", "intern"];

export function similarJobsHref(job: Pick<JobDetail, "departmentGroup" | "matchedKeywords" | "remote" | "company">) {
  const params = new URLSearchParams();
  if (job.departmentGroup && job.departmentGroup !== "Other") params.set("department", job.departmentGroup);
  const tag = TECH_GROUPS.includes(job.departmentGroup ?? "") && job.matchedKeywords.find(t => !LEVEL_TAGS.includes(t));
  if (tag) params.set("tags", tag);
  if (!params.size) params.set("company", job.company);
  if (job.remote) params.set("remote", "true");
  params.set("sort", "newest");
  return `/?${params}`;
}

// Our own editorial floor for a meaningful comparison, independent of Google's review.
export function canShowReportAds(report: Pick<HiringReport, "departments" | "skills" | "employers">) {
  return report.departments.filter(d => d.name !== "Other" && d.recent >= 10 && d.previous >= 10).length >= 3
    && report.skills.length >= 3 && report.employers.length >= 3;
}

// Apply the same outlier and unit checks to the listing and the comparison set.
export const ANNUAL_MIDPOINT = `CASE WHEN compensation_interval = 'YEAR'
    AND compensation_max >= compensation_min AND (
      (compensation_currency IN ('USD','GBP','EUR','CAD') AND compensation_min >= 10000 AND compensation_max <= 1000000)
      OR (compensation_currency = 'INR' AND compensation_min >= 100000 AND compensation_max <= 30000000)
    ) THEN ((compensation_min + compensation_max) / 2)::float8 END`;

// Start with the active-created index, then use the job_id index to check
// older spellings (including closed copies) before assigning a week.
export const REPORT_SQL = `
  WITH candidates AS (
    SELECT DISTINCT ON (job_id) job_id, COALESCE(department_group, 'Other') AS dept,
      trim(company) AS company, remote, min_years, matched_keywords,
      compensation_currency AS currency, ${ANNUAL_MIDPOINT} AS midpoint
    FROM jobs
    WHERE is_active AND created_at >= $1::timestamptz - 14 * interval '24 hours'
    ORDER BY job_id, created_at, id
  ), recent AS (
    SELECT c.*, first_seen >= $1::timestamptz - 7 * interval '24 hours' AS latest
    FROM candidates c CROSS JOIN LATERAL (
      SELECT min(created_at) AS first_seen FROM jobs WHERE job_id = c.job_id
    ) history
    WHERE first_seen >= $1::timestamptz - 14 * interval '24 hours' AND first_seen < $1::timestamptz
  ), departments AS (
    SELECT dept AS name, count(*) FILTER (WHERE latest) AS recent, count(*) FILTER (WHERE NOT latest) AS previous,
      count(*) FILTER (WHERE latest AND remote) AS remote,
      count(min_years) FILTER (WHERE latest) AS known,
      count(*) FILTER (WHERE latest AND min_years <= 2) AS early
    FROM recent GROUP BY dept
  ), employers AS (
    SELECT min(company) AS name, count(*) FILTER (WHERE latest) AS recent, count(*) FILTER (WHERE NOT latest) AS previous
    FROM recent WHERE company <> '' GROUP BY lower(company)
    HAVING bool_or(latest) ORDER BY recent DESC, name LIMIT 8
  ), skills AS (
    SELECT tag AS name, count(*) FILTER (WHERE latest) AS recent, count(*) FILTER (WHERE NOT latest) AS previous
    FROM recent, unnest(matched_keywords) AS tag WHERE tag = ANY($2::text[]) AND dept = ANY($3::text[])
    GROUP BY tag HAVING bool_or(latest) ORDER BY recent DESC, name LIMIT 8
  ), salaries AS (
    SELECT dept AS department, currency, count(*) AS samples,
      percentile_cont(ARRAY[0.25,0.5,0.75]) WITHIN GROUP (ORDER BY midpoint) AS quartiles
    FROM recent WHERE midpoint IS NOT NULL AND dept <> 'Other'
    GROUP BY dept, currency HAVING count(*) >= 10
  )
  SELECT ARRAY(SELECT row_to_json(d) FROM departments d ORDER BY d.recent DESC, d.name) AS departments,
    ARRAY(SELECT row_to_json(e) FROM employers e ORDER BY e.recent DESC, e.name) AS employers,
    ARRAY(SELECT row_to_json(s) FROM skills s ORDER BY s.recent DESC, s.name) AS skills,
    ARRAY(SELECT row_to_json(p) FROM salaries p ORDER BY p.samples DESC, p.department, p.currency) AS salaries
`;
