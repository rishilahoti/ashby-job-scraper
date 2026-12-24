import Link from "next/link";
import { dateRange, formatNumber, share, similarJobsHref, type JobDetail } from "@/lib/insights";
import { getHiringReport } from "@/lib/query";

export default async function JobInsights({ job }: { job: JobDetail }) {
  const group = job.departmentGroup === "Other" ? null : job.departmentGroup;
  const report = group ? await getHiringReport().catch(() => null) : null;
  const dept = report?.departments.find(d => d.name === group && d.recent >= 10);
  const pay = report?.salaries.find(s => s.department === group && s.currency === job.compensationCurrency);
  const years = job.minYears;
  return (
    <section className="mb-7 border-l-2 border-signal pl-4 text-sm text-ink-secondary space-y-2">
      <h2 className="text-base font-semibold text-ink">{dept ? "How this role compares" : "Explore this role"}</h2>
      {dept && report && (
        <p>
          We first saw {formatNumber(dept.recent)} still-open {group} listings during {dateRange(report.asOf, 0)}.
          {" "}{share(dept.remote, dept.recent)} were tagged remote.
          {dept.known >= 10 && ` Of the ${formatNumber(dept.known)} with an experience estimate, ${share(dept.early, dept.known)} were in the 0–2 year range.`}
        </p>
      )}
      {years !== null && (
        <p>Based on the title and description, we estimate <strong className="text-ink">{years === 0 ? "entry-level experience" : `a minimum of ${years} ${years === 1 ? "year" : "years"} of experience`}</strong> for this role. Check the employer’s requirements before applying.</p>
      )}
      {pay && report && job.annualMidpoint !== null && (
        <p>
          The midpoint of this role’s advertised annual pay is <strong className="text-ink">{pay.currency} {formatNumber(job.annualMidpoint)}</strong>.
          {" "}The median was {pay.currency} {formatNumber(pay.quartiles[1])} across {formatNumber(pay.samples)} {group} listings in the same currency ({dateRange(report.asOf, 0, 14)}). Locations and seniority vary.
        </p>
      )}
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-signal font-medium">
        <Link href={similarJobsHref(job)} prefetch={false} className="hover:underline">
          {group || job.matchedKeywords.length ? "Browse similar roles" : `More from ${job.company}`} →
        </Link>
        <Link href="/insights" className="hover:underline">Hiring insights &amp; methodology →</Link>
      </div>
    </section>
  );
}
