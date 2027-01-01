import type { Metadata } from "next";
import Link from "next/link";
import { GitHubIcon } from "@/components/GitHubBadge";
import { SPONSOR_URL } from "@/lib/changelog";
import { COFFEE_URL, CONTACT_EMAIL, X_HANDLE, contactMail } from "@/lib/contact";

const title = "Contact and sponsorships";
const description = "Reach Rishi Lahoti about Ashby Jobs, report a listing, suggest a company or advertise beside the job feed.";

export const metadata: Metadata = {
  title, description,
  alternates: { canonical: "/contact" },
  openGraph: { title, description, url: "/contact" },
  twitter: { title, description },
};

const topics = [
  {
    title: "Report a listing or a bug",
    detail: "Send the page link and tell me what went wrong.",
    href: contactMail("Issue report", "Page URL: \r\nWhat happened: \r\nWhat I expected: "),
    icon: "M12 9v4m0 4h.01M10.3 4a2 2 0 0 1 3.4 0l8 14a2 2 0 0 1-1.7 3H4a2 2 0 0 1-1.7-3z",
  },
  {
    title: "Add a company",
    detail: "Submit its careers page to include open roles in the feed.",
    href: "/add",
    icon: "M3 21h18M5 21V3h10v18m0-12h4v12M9 7h2M9 11h2M9 15h2",
  },
  {
    title: "Suggest a feature",
    detail: "Tell me what would make your job search easier.",
    href: "/feedback",
    icon: "M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 4V6a2 2 0 0 1 2-2zm3 5h8m-8 4h5",
  },
];

const button = "inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors";
const outline = button + " border border-edge-strong hover:bg-surface";
const pitch = contactMail("Sponsorship inquiry", "Hi Rishi,\r\n\r\nI'd like to advertise on Ashby Jobs.\r\n\r\nCompany and website: \r\nWhat we're promoting: \r\nPreferred dates: \r\nBudget (optional): ");

export default function ContactPage() {
  return (
    <div className="mx-auto max-w-4xl py-3 sm:py-9">
      <div className="grid gap-9 md:grid-cols-[1fr_18rem] lg:grid-cols-[1fr_20rem] lg:gap-16">
        <section aria-labelledby="contact-title">
          <h1 id="contact-title" className="text-3xl font-bold sm:text-4xl">Contact</h1>
          <p className="mt-3 text-ink-secondary leading-relaxed">
            I’m Rishi Lahoti. I build and maintain Ashby Jobs. Reach me by email or on X.
          </p>
          <div className="mt-5 flex flex-wrap gap-2.5">
            <a className={outline} href={contactMail("Hello")}>
              <Icon d="M2 5h20v14H2z M2 6l10 7 10-7" />
              {CONTACT_EMAIL}
            </a>
            <a className={outline} href={`https://x.com/${X_HANDLE}`} target="_blank" rel="noopener noreferrer">
              <Icon d="M3 3h5l13 18h-5z M3 21l7.6-8.4M13.4 9.4 20 3" />
              @{X_HANDLE}
            </a>
          </div>
          <div className="mt-8 divide-y divide-edge border-y border-edge">
            {topics.map(({title, detail, href, icon}) => (
              <Link key={href} href={href} prefetch={false} className="group flex items-center gap-4 py-4 hover:text-signal">
                <span className="text-signal"><Icon d={icon} /></span>
                <span className="flex-1">
                  <span className="block font-semibold">{title}</span>
                  <span className="block text-sm text-ink-secondary">{detail}</span>
                </span>
                <span className="text-ink-secondary group-hover:text-signal" aria-hidden>{href.startsWith("mailto:") ? "↗" : "→"}</span>
              </Link>
            ))}
          </div>
        </section>

        <aside id="sponsor" className="scroll-mt-20 self-start overflow-hidden rounded-2xl border border-edge bg-surface">
          <PlacementPreview />
          <div className="p-6">
            <h2 className="text-xl font-bold">Sponsor Ashby Jobs</h2>
            <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
              Reach people looking for their next role. Your logo, message and link appear in a labeled card beside the job feed on wide screens.
            </p>
            <p className="mt-3 text-sm leading-relaxed text-ink-secondary">
              Send your website and preferred dates for rates and availability.
            </p>
            <a className={button + " mt-5 w-full bg-signal text-paper hover:bg-signal/90"} href={pitch} data-umami-event="Sponsor inquiry">
              Ask about advertising <span aria-hidden>↗</span>
            </a>
          </div>
        </aside>
      </div>

      <section className="mt-10">
        <h2 className="text-xl font-bold">Keep the job board free</h2>
        <p className="mt-2 text-ink-secondary">Found a job here? A coffee helps cover the cost of checking company career pages every day.</p>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <a className={button + " bg-[#ffdd00] text-black hover:bg-[#ffcf00]"} href={COFFEE_URL} data-umami-event="Buy a coffee">
            <Icon d="M4 8h13v7a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6zm13 1h2a3 3 0 0 1 0 6h-2M7 2v2m4-2v2m4-2v2" />
            Buy me a coffee
          </a>
          <a className={outline} href={`${COFFEE_URL}/membership`} data-umami-event="View memberships">View memberships <span aria-hidden>↗</span></a>
          <a className={button + " text-ink-secondary hover:text-ink"} href={SPONSOR_URL}>
            <GitHubIcon className="size-4" /> GitHub Sponsors
          </a>
        </div>
      </section>
    </div>
  );
}

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" className="size-5 shrink-0" aria-hidden>
      <path d={d} />
    </svg>
  );
}

// Miniature of the actual desktop layout, with the two placements highlighted.
function PlacementPreview() {
  return (
    <svg viewBox="0 0 320 136" aria-hidden className="w-full bg-signal-soft text-signal border-b border-edge">
      <rect x="18" y="19" width="284" height="132" rx="8" fill="var(--color-paper)" stroke="currentColor" strokeOpacity=".35" />
      <path d="M18 39h284" stroke="currentColor" strokeOpacity=".25" />
      {[29, 36, 43].map(x => <circle key={x} cx={x} cy="29" r="2" fill="currentColor" opacity=".6" />)}
      {[29, 245].map(x => (
        <g key={x} transform={`translate(${x} 51)`} fill="currentColor">
          <rect width="46" height="53" rx="5" fillOpacity=".12" stroke="currentColor" strokeDasharray="3 2" />
          <path d="M23 10l2.6 7.4L33 20l-7.4 2.6L23 30l-2.6-7.4L13 20l7.4-2.6z" />
          <rect x="9" y="37" width="28" height="5" rx="2.5" />
        </g>
      ))}
      {[51, 83, 115].map((y,i) => (
        <g key={y} transform={`translate(86 ${y})`}>
          <rect width="148" height="27" rx="4" fill="var(--color-surface)" stroke="var(--color-edge)" />
          <rect x="7" y="7" width="14" height="6" rx="2" fill="currentColor" />
          <path d={`M28 10h${[62,82,54][i]}M28 18h40`} stroke="var(--color-ink)" strokeOpacity=".4" strokeWidth="3" strokeLinecap="round" />
        </g>
      ))}
    </svg>
  );
}
