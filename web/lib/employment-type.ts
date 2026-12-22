import { type SqlParam, pushParam } from "./search-terms.ts";

// Every source spells job types its own way: "FullTime", "permanent, full-time", "CDI",
// 1,047 spellings in 2026-12. One can name several types ("Full-time or Part-time").
const PATTERNS = {
  FullTime: /full[ _/-]*((or[ _/-]*)?part[ _/-]*)?time/i,
  PartTime: /part[ _/-]*time/i,
  Contract: /contract|freelance|fixed[ _-]*term/i,
  Temporary: /temporary|seasonal/i,
  Intern: /intern(?!a)/i,
};
type EmploymentType = keyof typeof PATTERNS;

export function employmentTypes(text: string | null): EmploymentType[] {
  return (Object.keys(PATTERNS) as EmploymentType[]).filter((type) => PATTERNS[type].test(text ?? ""));
}

// The filter's options, each with how a title says it: most jobs (all of Workday's and
// Greenhouse's) state no type, but "Marketing Intern" or "Nurse (Part-Time)" do.
const TITLE_WORDS = {
  FullTime: null,
  PartTime: "part.?time",
  Contract: "[(\\[-] *contract(or)? *([])]|$)",
  Intern: "\\mintern(s|ships?)?\\M",
};
export type EmploymentFilter = keyof typeof TITLE_WORDS;
export const EMPLOYMENT_FILTERS = new Set<string>(Object.keys(TITLE_WORDS));

// `spellings`: every employment_type stored. Sorted into types here, not by a regex in
// SQL: over 850K jobs that took 8 s, a list of values 1.3 s.
export function employmentTypeSql(
  params: SqlParam[], type: EmploymentFilter, spellings: string[]
): { where: string; unknownLast?: string } {
  const means = (s: string) => employmentTypes(s).map((t) => (t === "Temporary" ? "Contract" : t));
  const stated = `employment_type = ANY(${pushParam(params, spellings.filter((s) => means(s).includes(type)))}::text[])`;
  const titleWords = TITLE_WORDS[type];
  if (titleWords) return { where: `(${stated} OR title ~* ${pushParam(params, titleWords)})` };

  // Full time is what a job that doesn't say usually is: kept, after the ones that do,
  // unless its title says something else.
  const otherTitles = [TITLE_WORDS.PartTime, TITLE_WORDS.Contract, TITLE_WORDS.Intern];
  const others = pushParam(params, spellings.filter((s) => means(s).length > 0 && !means(s).includes(type)));
  return {
    where: `(${stated} OR ((employment_type IS NULL OR employment_type <> ALL(${others}::text[]))
      ${otherTitles.map((words) => `AND title !~* ${pushParam(params, words)}`).join(" ")}))`,
    unknownLast: `(${stated}) IS NOT TRUE`,
  };
}
