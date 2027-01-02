import Link from "@/components/LocalLink";
import { Fragment } from "react";
import type { Metadata } from "next";
import Image from "next/image";
import { GeistSans } from "geist/font/sans";
import {
  ArchiveIcon, ArrowRightIcon, ArrowTopRightIcon, GlobeIcon, MagnifyingGlassIcon,
  PaperPlaneIcon, PersonIcon, PlusIcon, StackIcon, UpdateIcon,
} from "@radix-ui/react-icons";
import { getStats, getCompanies, getUserCount, getAshbyCompanies } from "@/lib/query";
import { HomeActions, CompanyStrip, GuideMotion } from "./interactions";
import mobileFlight from "./flight-mobile.webp";
import flight from "./flight.webp";
import observatory from "./observatory.webp";
import plane from "./plane.webp";
import boat from "./boat.webp";
import { PROVIDER_NAMES } from "@/lib/providers";
import { languageLinks, localeOf, localHref, pageUrl, type Lang, type T } from "@/lib/i18n";
import { getLang, getT } from "@/lib/i18n/server";
import styles from "./home.module.css";

const listOf = (lang: Lang, names: readonly string[]) => new Intl.ListFormat(localeOf(lang), { type: "conjunction" }).format(names);

// Same as the feed page: hourly, and CACHE_REVALIDATE must not be lower.
export const revalidate = 3600;

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://ashbyhq-scraper.vercel.app";

const container = "mx-auto max-w-7xl px-5 sm:px-9 lg:px-14";
const heading = "text-[clamp(2rem,3.5vw,3.5rem)] leading-[1.1] tracking-[-0.055em] font-semibold";
const logoCompanies = [
  "OpenAI", "Figma", "Linear", "Vercel", "Notion", "Perplexity",
  "Reddit", "Shopify", "Airtable", "Supabase", "Replit", "Docker",
];

const guide = (t: T) => [
  {
    title: t("Search across job boards"),
    text: t("We check company career pages daily, add new openings and remove closed roles. Search titles, skills and descriptions in one feed."),
    image: observatory,
    href: "/",
  },
  {
    title: t("Find remote work"),
    text: t("Filter by department, location and company, or jump straight to remote roles."),
    image: plane,
    href: "/?remote=true",
  },
  {
    title: t("Track applications"),
    text: t("Mark roles as applied or ignored. See where you’ve already applied."),
    image: boat,
    href: "/applied",
  },
];

const wordmark = (
  <span dir="ltr" className="inline-flex items-center text-[21px] font-bold tracking-[-0.055em]">
    <PaperPlaneIcon className="me-2 size-6 -rotate-12" aria-hidden />
    Ashby<span className={styles.accent}>Tracker</span>
  </span>
);

const browse = (t: T) => (
  <Link href="/" prefetch={false} className={styles.button}>
    {t("Browse Jobs")} <ArrowRightIcon className="size-[18px] rtl:-scale-x-100" aria-hidden />
  </Link>
);

export async function generateMetadata(): Promise<Metadata> {
  const [stats, companies, lang, t] = await Promise.all([getStats(), getCompanies(), getLang(), getT()]);
  const url = pageUrl(siteUrl, lang, "/home");
  const examples = activeFeaturedCompanies(companies).slice(0, 6).join(", ");
  const title = t("Ashby Jobs | Every Job from Ashby, Greenhouse, Lever & More");
  const description = [
    t("Find {total} active jobs from {companies}+ tech startups across {providers}.", {
      total: stats.total.toLocaleString(localeOf(lang)), companies: stats.companies, providers: listOf(lang, PROVIDER_NAMES),
    }),
    examples && t("Including {examples}.", { examples }),
    t("Updated daily."),
  ].filter(Boolean).join(" ");
  return {
    title: { absolute: title },
    description,
    openGraph: {
      title,
      description,
      url,
      images: [{ url: `${siteUrl}/og.png`, width: 1200, height: 630, alt: "Ashby Jobs | every tech job from Ashby, Greenhouse, Lever & more in one search" }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [`${siteUrl}/og.png`],
    },
    alternates: { canonical: url, languages: languageLinks(siteUrl, "/home") },
  };
}

// Recognizable-brand shortlist for marketing copy, filtered against real
// active companies below so we never name-drop one with zero live postings.
const FEATURED_COMPANIES = [
  "OpenAI", "Figma", "Anthropic", "Linear", "Cursor", "Vercel",
  "Perplexity", "Notion", "Ramp", "Brex", "Scale AI", "Reddit",
  "Shopify", "Plaid", "Airtable", "Retool", "Supabase", "PostHog",
  "Replit", "Mercury", "Cohere", "Zapier", "Harvey", "Render",
  "Docker", "Benchling", "WorkOS", "Confluent", "Airwallex", "Crusoe",
];

function activeFeaturedCompanies(activeCompanies: string[]): string[] {
  const activeSet = new Set(activeCompanies.map((c) => c.toLowerCase()));
  return FEATURED_COMPANIES.filter((c) => activeSet.has(c.toLowerCase()));
}

function faqs(lang: Lang, t: T, count: number, examples: string[]) {
  return [
    {
      q: t("How often is the job data updated?"),
      a: t("We check company job boards daily. We add new listings, update descriptions and remove closed roles from the feed."),
    },
    {
      q: t("Which job boards does AshbyTracker cover?"),
      a: t("We collect public job listings from {providers}. You can filter the feed by any of these sources.", { providers: listOf(lang, PROVIDER_NAMES) }),
    },
    {
      q: t("How do I find jobs across multiple boards?"),
      a: t("Search by job title, skill or company. Use the source, department, location and remote filters together to narrow your results. You can browse without an account."),
    },
    {
      q: t("What is AshbyHQ?"),
      a: t("AshbyHQ, also called Ashby, is an applicant tracking system. Companies use it to publish open roles and manage applications."),
    },
    {
      q: t("Which companies use Ashby for hiring?"),
      a: count && examples.length
        ? t("We track {count} companies with open roles on Ashby, including {examples}.", { count: count.toLocaleString(localeOf(lang)), examples: listOf(lang, examples.slice(0, 8)) })
        : t("Select Ashby in the source filter to see companies with open roles on Ashby."),
    },
    {
      q: t("What is Greenhouse?"),
      a: t("Greenhouse is a hiring platform companies use to publish job openings and review applications. Choose Greenhouse in the source filter to see its listings."),
    },
    {
      q: t("What is Lever (lever.co)?"),
      a: t("Lever is a recruiting platform that hosts public job boards on lever.co. You can search its listings alongside jobs from Ashby, Greenhouse and other sources."),
    },
    {
      q: t("Is AshbyTracker affiliated with any of these platforms?"),
      a: t("No. AshbyTracker is an independent open-source project. The job boards we index do not sponsor or endorse it."),
    },
  ];
}

export default async function HomePage() {
  const [stats, companies, userCount, ashbyCompanies, lang, t] = await Promise.all([
    getStats(), getCompanies(), getUserCount(), getAshbyCompanies(), getLang(), getT(),
  ]);
  const providerList = listOf(lang, PROVIDER_NAMES);

  const activeFeatured = activeFeaturedCompanies(companies);
  const logos = logoCompanies.filter((name) => activeFeatured.includes(name));
  const metrics = [
    { Icon: ArchiveIcon, value: stats.total, label: t("Active jobs") },
    { Icon: StackIcon, value: stats.companies, label: t("Companies") },
    { Icon: GlobeIcon, value: PROVIDER_NAMES.length, label: t("Job boards") },
    { Icon: PersonIcon, value: userCount, label: t("Job seekers") },
  ].filter(({ value }) => value > 0);
  // The FAQ's count and examples are all Ashby claims ("... use Ashby").
  const faqList = faqs(lang, t, ashbyCompanies.length, activeFeaturedCompanies(ashbyCompanies));

  const websiteSchema = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "Ashby Jobs",
    url: siteUrl,
    description: `${stats.total.toLocaleString()} jobs from ${stats.companies}+ tech startups across ${providerList}.`,
    potentialAction: {
      "@type": "SearchAction",
      target: { "@type": "EntryPoint", urlTemplate: `${siteUrl}/?search={search_term_string}` },
      "query-input": "required name=search_term_string",
    },
  };

  const faqSchema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqList.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }}
      />

      <div className={`${GeistSans.className} ${styles.home}`}>
        <div className={styles.sky}>
          <picture>
            <source media="(max-width: 767px)" srcSet={mobileFlight.src} />
            <Image src={flight} alt="" loading="eager" fetchPriority="high" unoptimized className={styles.flight} />
          </picture>
          <header className={`${container} relative flex h-18 items-center justify-between gap-4`}>
            <Link href="/home" aria-label="AshbyTracker" className="flex">{wordmark}</Link>
            <nav aria-label="Main" className="hidden gap-8 text-sm font-medium lg:flex">
              <a href="#how-it-works">{t("How it works")}</a>
              <Link href="/insights">{t("Hiring insights")}</Link>
              <a href="#faq">{t("FAQ")}</a>
            </nav>
            <div className="flex items-center gap-3 sm:gap-5">
              <HomeActions />
              {browse(t)}
            </div>
          </header>

          <section className={`${container} ${styles.hero} relative`} aria-labelledby="headline">
            <p className="flex items-center gap-2 text-sm font-medium text-[#ffddba]">
              <UpdateIcon aria-hidden /> {t("Updated daily")}
            </p>
            <h1 id="headline" className="mt-5 w-full max-w-5xl font-semibold leading-[1.03] tracking-[-0.062em]">
              {t("Tech jobs, straight")} <span className="block text-[#ffddba]">{t("from the source.")}</span>
            </h1>
            <p className="mt-5 max-w-[29rem] text-base leading-relaxed text-[#ecedfa] lg:text-lg">
              {t("Search roles from Ashby, Greenhouse, Lever and more. Apply on the company’s own site.")}
            </p>
            <form action={localHref(lang, "/")} role="search" className={styles.search}>
              <label htmlFor="job-search" className="sr-only">{t("Job title, skill or company")}</label>
              <MagnifyingGlassIcon aria-hidden className="size-6 shrink-0 text-[#555e79]" />
              <input id="job-search" type="search" name="search" placeholder={t("Title or company")}
                className="min-w-0 flex-1 outline-none placeholder:text-[#555e79]" />
              <button type="submit" className={styles.button}>
                {t("Search jobs")} <ArrowRightIcon aria-hidden className="hidden size-[18px] lg:block rtl:-scale-x-100" />
              </button>
            </form>
          </section>
        </div>

        <main className="w-full max-w-full overflow-x-hidden">
          {stats.total > 0 && (
            <dl className={`${container} ${styles.metrics} grid grid-cols-2 gap-y-7 py-9 md:grid-cols-4 md:py-11`}>
              {metrics.map(({ Icon, label, value }) => (
                <div key={label} className="grid grid-cols-[auto_auto] items-center justify-center gap-x-3 lg:gap-x-4">
                  <dt className="contents">
                    <Icon aria-hidden className="row-span-2 hidden size-6 sm:block lg:size-7" />
                    <span className="col-start-2 row-start-2 text-sm text-[var(--muted)]">{label}</span>
                  </dt>
                  <dd className="col-start-2 row-start-1 text-2xl font-semibold tracking-[-0.05em] lg:text-[2rem] lg:leading-10">
                    {value.toLocaleString(localeOf(lang))}
                  </dd>
                </div>
              ))}
            </dl>
          )}

          {logos.length > 0 && <CompanyStrip logos={logos} />}

          <section id="how-it-works" className={`${container} py-20 md:py-32`}>
            <GuideMotion>
              <h2 className={heading}>{t("How it works").split(" ").map((word) => <Fragment key={word}><span>{word}</span> </Fragment>)}</h2>
              <div className="mt-9 grid grid-flow-dense grid-cols-1 gap-5 md:grid-cols-3">
                {guide(t).map(({ title, text, image, href }) => (
                  <Link key={title} href={href} prefetch={false}
                    className={`${styles.panel} md:first:col-span-2 md:first:row-span-2`}>
                    <div className="overflow-hidden rounded-2xl">
                      <Image alt="" src={image} unoptimized className="size-full object-cover" />
                    </div>
                    <h3 className="mt-5 flex items-center justify-between gap-3 text-xl font-semibold tracking-[-0.035em]">
                      {title} <ArrowTopRightIcon aria-hidden className="size-5 shrink-0 rtl:-scale-x-100" />
                    </h3>
                    <p className="mt-2 max-w-[58ch] text-[15px] leading-relaxed text-[var(--muted)]">{text}</p>
                  </Link>
                ))}
              </div>
            </GuideMotion>
          </section>

          <section id="faq" className={`${container} grid gap-8 border-t border-[var(--line)] py-16 md:grid-cols-[2fr_3fr] md:py-24`}>
            <h2 className={`${heading} max-w-sm`}>{t("Frequently asked questions")}</h2>
            <div>
              {faqList.map(({ q, a }) => (
                <details key={q} className="group border-b border-[var(--line)]">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-5 py-5 font-medium tracking-tight md:text-lg [&::-webkit-details-marker]:hidden">
                    {q} <PlusIcon className="size-5 shrink-0 group-open:rotate-45" aria-hidden />
                  </summary>
                  <p className="max-w-[65ch] pb-6 leading-relaxed text-[var(--muted)]">{a}</p>
                </details>
              ))}
            </div>
          </section>

          <section className={`${container} flex flex-wrap items-center justify-between gap-6 border-t border-[var(--line)] py-16 md:py-24`}>
            <div>
              <h2 className={heading}>{t("Find your next role")}</h2>
              <p className="mt-3 text-[var(--muted)]">{t("Browse the full feed without signing up.")}</p>
            </div>
            {browse(t)}
          </section>
        </main>

        <footer className="border-t border-[var(--line)]">
          <div className={`${container} py-10`}>
            <div className="flex flex-wrap items-center justify-between gap-6">
              {wordmark}
              <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-3 text-sm font-medium">
                <Link href="/insights">{t("Hiring insights")}</Link>
                <Link href="/contact">{t("Contact")}</Link>
                <Link href="/contact#sponsor">{t("Advertise")}</Link>
                <Link href="/privacy">{t("Privacy policy")}</Link>
              </nav>
            </div>
            <p className="mt-6 max-w-3xl text-xs leading-relaxed text-[var(--muted)]">
              {t("Not affiliated with any of the job boards it reads · Job data from the public job boards of {providers}", { providers: providerList })}
            </p>
          </div>
        </footer>
      </div>
    </>
  );
}
