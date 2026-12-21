// A paid partner placement. While it runs (UTC days, inclusive) it is pinned on
// top of the notification stack, on top of the bell's list, and above the
// changelog. Newer notifications never push it down.
export const PARTNER = {
  id: "partner-zapply",
  name: "Zapply",
  start: "2026-12-22", // the day of the "placements are live" notice
  end: "2027-01-04", // 14 days, Dec 22 through Jan 4
  href: "https://app.zapply.jobs/onboarding/?ref=website-cta-rishilahoti",
  logo: "/partners/zapply-logo.png",
  headline: "Apply to Jobs in",
  accent: "Seconds",
  description:
    "Zapply helps job seekers apply faster with its Chrome autofill extension, dedicated job board, multiple resume profiles, and application tracking tools.",
  cta: "Get Started",
};

const utcDay = (now: Date) => now.toISOString().slice(0, 10);

export function partnerLive(now = new Date()): boolean {
  const day = utcDay(now);
  return day >= PARTNER.start && day <= PARTNER.end;
}

// Dismissing the card hides it for the rest of the day only: the stored id
// carries the date, so it is back on the next visit after midnight UTC.
export function partnerDismissId(now = new Date()): string {
  return `${PARTNER.id}:${utcDay(now)}`;
}
