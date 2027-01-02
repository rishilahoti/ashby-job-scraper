import Link from "@/components/LocalLink";
import { dateRange, formatNumber, share, similarJobsHref, type JobDetail } from "@/lib/insights";
import { localeOf } from "@/lib/i18n";
import { rich } from "@/lib/i18n/rich";
import { getLang, getT } from "@/lib/i18n/server";
import { getHiringReport } from "@/lib/query";

export default async function JobInsights({ job }: { job: JobDetail }) {
  const [lang, t] = await Promise.all([getLang(), getT()]);
  const locale = localeOf(lang);
  const number = (value: number) => formatNumber(value, locale);
  const group = job.departmentGroup === "Other" ? null : job.departmentGroup;
  const groupName = t(group ?? "");
  const report = group ? await getHiringReport().catch(() => null) : null;
  const dept = report?.departments.find(d => d.name === group && d.recent >= 10);
  const pay = report?.salaries.find(s => s.department === group && s.currency === job.compensationCurrency);
  const years = job.minYears;
  return (
    <section className="mb-7 border-s-2 border-signal ps-4 text-sm text-ink-secondary space-y-2">
      <h2 className="text-base font-semibold text-ink">{dept ? t("How this role compares") : t("Explore this role")}</h2>
      {dept && report && (
        <p>
          {t("We first saw {count} still-open {department} listings during {dates}. {remote} were tagged remote.", {
            count: number(dept.recent), department: groupName, dates: dateRange(report.asOf, 0, 7, locale), remote: share(dept.remote, dept.recent),
          })}
          {dept.known >= 10 && " " + t("Of the {count} with an experience estimate, {share} were in the 0–2 year range.", {
            count: number(dept.known), share: share(dept.early, dept.known),
          })}
        </p>
      )}
      {years !== null && (
        <p>{rich(t("Based on the title and description, we estimate {experience} for this role. Check the employer’s requirements before applying."), {
          experience: <strong className="text-ink">{years === 0 ? t("entry-level experience") : years === 1 ? t("a minimum of 1 year of experience") : t("a minimum of {years} years of experience", { years })}</strong>,
        })}</p>
      )}
      {pay && report && job.annualMidpoint !== null && (
        <p>{rich(t("The midpoint of this role’s advertised annual pay is {amount}. The median was {median} across {count} {department} listings in the same currency ({dates}). Locations and seniority vary.", {
          median: `${pay.currency} ${number(pay.quartiles[1])}`, count: number(pay.samples), department: groupName, dates: dateRange(report.asOf, 0, 14, locale),
        }), { amount: <strong className="text-ink">{pay.currency} {number(job.annualMidpoint)}</strong> })}</p>
      )}
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-signal font-medium">
        <Link href={similarJobsHref(job)} prefetch={false} className="hover:underline">
          {group ? t("Browse similar roles") : t("More from {company}", { company: job.company })} <span className="inline-block rtl:-scale-x-100">→</span>
        </Link>
        <Link href="/insights" className="hover:underline">{t("Hiring insights & methodology")} <span className="inline-block rtl:-scale-x-100">→</span></Link>
      </div>
    </section>
  );
}
