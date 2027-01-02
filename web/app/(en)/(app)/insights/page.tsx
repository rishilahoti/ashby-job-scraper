import type { Metadata } from "next";
import Link from "@/components/LocalLink";
import AdsenseScript from "@/components/AdsenseScript";
import { canShowReportAds, dateRange, formatNumber, share, TECH_GROUPS, type Trend } from "@/lib/insights";
import { alternatesOf, localeOf, localHref, msg, type T } from "@/lib/i18n";
import { rich } from "@/lib/i18n/rich";
import { getLang, getT } from "@/lib/i18n/server";
import { getHiringReport } from "@/lib/query";

export const revalidate = 3600;

const title = msg("Hiring insights");
const description = msg("Compare recent job openings by department, remote availability, experience, employer, skill and annual pay using Ashby Jobs data.");
export async function generateMetadata(): Promise<Metadata> {
  const [lang, t] = [await getLang(), await getT()];
  const text = { title: t(title), description: t(description) };
  return {
    ...text,
    alternates: alternatesOf(lang, "/insights"),
    openGraph: { ...text, url: localHref(lang, "/insights"), type: "website" },
  };
}

const heading = "text-xl font-semibold tracking-tight";
const note = "text-sm text-ink-secondary leading-relaxed";
const table = "w-full text-end text-sm tabular-nums [&_th]:font-medium [&_th]:text-ink-secondary [&_th]:py-2 [&_td]:py-2 [&_tr]:border-b [&_tr]:border-edge [&_tr>:first-child]:text-start [&_tr>:not(:first-child)]:ps-2";

function Rankings({ label, filter, rows, t, format }: { label: string; filter: "tags" | "company"; rows: Trend[]; t: T; format: (n: number) => string }) {
  if (!rows.length) return null;
  const scope = filter === "tags" ? `&department=${encodeURIComponent(TECH_GROUPS.join(","))}` : "";
  return (
    <section>
      <h2 className={heading}>{label}</h2>
      <table className={table} aria-label={label}>
        <thead><tr><th>{filter === "tags" ? t("Tag") : t("Company")}</th><th>{t("Latest")}</th><th>{t("Prior")}</th></tr></thead>
        <tbody>
          {rows.map(({ name, recent, previous }) => (
            <tr key={name}>
              <td className="wrap-anywhere">
                <Link href={`/?${filter}=${encodeURIComponent(name)}${scope}&sort=newest`} prefetch={false} className="text-signal hover:underline"><bdi>{name}</bdi></Link>
              </td>
              <td>{format(recent)}</td><td className="text-ink-secondary">{format(previous)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export default async function InsightsPage() {
  const [lang, t] = [await getLang(), await getT()];
  const format = (n: number) => formatNumber(n, localeOf(lang));
  const report = await getHiringReport();
  if (!report?.departments.some(d => d.recent)) {
    return <p>{t("There are no recent openings to compare.")} <Link className="text-signal underline" href="/">{t("Browse all jobs")}</Link></p>;
  }
  const { asOf, departments, skills, employers, salaries } = report;
  const recent = departments.reduce((sum, d) => sum + d.recent, 0);
  const previous = departments.reduce((sum, d) => sum + d.previous, 0);
  const remote = departments.reduce((sum, d) => sum + d.remote, 0);
  const named = departments.filter(d => d.name !== "Other" && d.recent);
  const highest = named.filter(d => d.recent >= 100).sort((a, b) => b.remote / b.recent - a.remote / a.recent)[0];
  return (
    <article className="mx-auto max-w-4xl space-y-9 pb-6">
      {/* English only: Google is reviewing the site on that page. */}
      {lang === "en" && canShowReportAds(report) && <AdsenseScript />}
      <header className="space-y-3">
        <p className="font-mono text-xs text-signal">{dateRange(asOf, 0, 7, localeOf(lang))} · UTC</p>
        <h1 className="text-3xl sm:text-4xl font-bold">{t(title)}</h1>
        <p className="max-w-2xl text-ink-secondary">
          {t("Compare openings Ashby Jobs first saw this week with those from the prior week ({dates}). We count listings still open at the time of the report. New sources and older jobs closing can shift the totals.", { dates: dateRange(asOf, 7, 7, localeOf(lang)) })}
        </p>
        <dl className="grid grid-cols-3 gap-2 border-y border-edge py-4 text-xs sm:text-sm text-ink-secondary">
          <div><dt>{t("Latest week")}</dt><dd className="mt-1 text-lg sm:text-3xl text-ink font-display font-semibold">{format(recent)}</dd></div>
          <div><dt>{t("Prior week")}</dt><dd className="mt-1 text-lg sm:text-3xl text-ink font-display font-semibold">{format(previous)}</dd></div>
          <div>
            <dt>{t("Remote")} · {share(remote, recent)}</dt>
            <dd className="mt-1 text-lg sm:text-3xl font-display font-semibold"><Link href="/?remote=true&sort=newest" prefetch={false} className="text-signal hover:underline" aria-label={t("Browse remote jobs, {count} in the latest week", { count: format(remote) })}>{format(remote)} <span className="inline-block rtl:-scale-x-100">→</span></Link></dd>
          </div>
        </dl>
      </header>

      {named.length > 0 && (
        <section>
          <h2 className={heading}>{t("Where to look by department")}</h2>
          {highest && (
            <p className={`${note} my-2`}>
              {t("{department} led with {count} classified listings.", { department: t(named[0].name), count: format(named[0].recent) })}{" "}
              {rich(t("Among departments with at least 100 listings, {department} had the highest remote share at {share} ({count} roles).", { share: share(highest.remote, highest.recent), count: format(highest.remote) }), {
                department: <Link className="text-signal hover:underline" prefetch={false} href={`/?remote=true&department=${encodeURIComponent(highest.name)}`}>{t(highest.name)}</Link>,
              })}
            </p>
          )}
          <table className={table} aria-label={t("Open listings by department")}>
            <thead><tr><th>{t("Department")}</th><th>{t("Latest")}</th><th>{t("Prior")}</th><th>{t("Remote")}</th><th>{t("0–2 yrs")}</th></tr></thead>
            <tbody>
              {named.map(d => (
                <tr key={d.name}>
                  <td className="wrap-anywhere">
                    <Link href={`/?department=${encodeURIComponent(d.name)}&sort=newest`} prefetch={false} className="text-signal hover:underline">{t(d.name)}</Link>
                    <div aria-hidden className="mt-1 h-1 rounded bg-signal/50" style={{width: share(d.recent, named[0].recent)}} />
                  </td>
                  <td>{format(d.recent)}</td><td className="text-ink-secondary">{format(d.previous)}</td>
                  <td>{share(d.remote, d.recent)}</td><td>{d.known >= 10 ? share(d.early, d.known) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className={`${note} mt-2`}>{t("Both percentages use the latest week. The 0–2 years column includes only roles with an estimated minimum. We hide it below ten estimates.")}</p>
        </section>
      )}

      <div className="grid gap-8 md:grid-cols-2">
        <Rankings t={t} format={format} label={t("Companies with the most openings")} filter="company" rows={employers} />
        <Rankings t={t} format={format} label={t("Most mentioned skills in technical roles")} filter="tags" rows={skills} />
      </div>

      {salaries.length > 0 && (
        <section>
          <h2 className={heading}>{t("Annual pay by department")}</h2>
          <p className={`${note} my-2`}>{t("We take the midpoint of each advertised pay range, then show the median and middle 50% of those midpoints for both weeks combined. Locations and seniority levels vary.")}</p>
          {[...new Set(salaries.map(s => s.currency))].map((currency, index) => (
            <details key={currency} open={index === 0} className="border-t border-edge py-3">
              <summary className="cursor-pointer text-sm text-signal font-semibold">{t("{currency} per year", { currency })}</summary>
              <table className={table} aria-label={t("Annual pay in {currency}", { currency })}>
                <thead><tr><th>{t("Department")}</th><th>{t("Listings")}</th><th>{t("Median")}</th><th>{t("Middle 50%")}</th></tr></thead>
                <tbody>
                  {salaries.filter(s => s.currency === currency).map(({ department, samples, quartiles }) => (
                    <tr key={department}>
                      <td className="wrap-anywhere">{t(department)}</td><td>{format(samples)}</td>
                      <td className="font-semibold">{format(quartiles[1])}</td>
                      <td>{format(quartiles[0])} – {format(quartiles[2])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          ))}
        </section>
      )}
      <section id="method" className={`border-t border-edge pt-6 space-y-3 ${note}`}>
        <h2 className={`${heading} text-ink`}>{t("How we count")}</h2>
        <p>{t("We compare two complete seven-day periods in UTC, refreshed daily from public career pages. Each open job ID counts once, using the earliest record we have for it. This measures our coverage of open listings. A listing can predate our discovery, appear under another ID or represent multiple positions.")}</p>
        <p>{t("Overall counts include unclassified jobs, which we omit from the department tables. Employers can include recruitment agencies. Skill counts cover Engineering, Data & AI, Security and IT. The tags come from titles and descriptions, so a mention may be optional. Remote roles may have location restrictions.")}</p>
        <p>{t("We estimate experience from the title and years mentioned in the description. Senior and lead titles imply at least five years in our model, and staff or principal titles imply eight. Check the original listing for the actual requirements.")}</p>
        <p>{t("We require at least ten valid annual ranges per department and currency. We exclude missing or reversed bounds and keep ranges within 10,000–1,000,000 for USD, CAD, GBP and EUR, or 100,000–30,000,000 for INR. We never convert hourly pay or exchange currencies.")}</p>
        <Link className="inline-block text-signal hover:underline" href="/feedback">{t("Report a data issue")} <span className="inline-block rtl:-scale-x-100">→</span></Link>
      </section>
    </article>
  );
}
