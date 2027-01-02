// Single source of truth for the "What's new" page and the notification stack
// (components/NotificationStack.tsx) — newest first.
interface ChangelogEntry {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  description: string;
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    id: "languages",
    date: "2027-01-02",
    title: "Use the site in your language",
    description:
      "The feed, home page, job pages and resume matching are now available in Spanish, Japanese, French, German, Portuguese and Hindi. Pick a language from the globe in the header and it's remembered in this browser. Job posts stay in the language the company wrote them in.",
  },
  {
    id: "jobs-near-you-first",
    date: "2027-01-02",
    title: "Searches start with jobs in your country",
    description:
      "Search a role like \"software engineer\" and, among the titles that match it best, jobs in the country you're browsing from come first, then remote jobs that don't name a place, then everywhere else. Nothing is hidden. To look elsewhere, add a country or big city to your search, or pick a location.",
  },
  {
    id: "better-search-order",
    date: "2027-01-02",
    title: "Search finds the right jobs first, and faster",
    description:
      "Searching a role with a city or country, like \"ai engineer india\", now lists jobs that are really there first, and comes back much sooner. Titles that say what you typed come first, jobs over a year old come last, and one employer's copies of the same job no longer fill the page. Common misspellings such as Banglore and Gurgoan work too.",
  },
  {
    id: "home-job-search",
    date: "2027-01-02",
    title: "Search jobs from the home page",
    description:
      "Enter a job title, skill or company on the home page to open the feed with your search applied. You can also jump straight to remote roles or review your applications.",
  },
  {
    id: "steadier-search",
    date: "2027-01-02",
    title: "Search stays quick when it's busy",
    description:
      "New searches no longer reload the full list of places each time, so they come back sooner and fail less often when many people search at once.",
  },
  {
    id: "hiring-insights",
    date: "2026-12-24",
    title: "Compare roles with hiring insights",
    description:
      "Open Hiring insights from the feed to compare remote work, experience, pay and skill mentions across recent listings. Job pages now link to similar roles and show department benchmarks where we have enough data. Google ads may now appear only on that report, no longer on job pages.",
  },
  {
    id: "bigger-boards",
    date: "2026-12-23",
    title: "More jobs from the biggest employers",
    description:
      "We now check up to 500 jobs per company on SmartRecruiters and Teamtailor, up from 100. Jobs pushed beyond that limit stay listed for two weeks after we last saw them.",
  },
  {
    id: "faster-search",
    date: "2026-12-23",
    title: "Searches come back faster",
    description:
      "Most new searches now take about half as long as before, and the first one after an update to the site no longer keeps you waiting.",
  },
  {
    id: "search-shows-loading",
    date: "2026-12-23",
    title: "You can see when a search is running",
    description:
      "The list fades while new results load, instead of looking like nothing happened. The search box also empties when you clear the filters.",
  },
  {
    id: "search-types-and-places",
    date: "2026-12-23",
    title: "Job types and city names find far more",
    description:
      "Full Time, Part Time, Contract and Intern now cover every source, with jobs that don't state a type last under Full Time. Typing a busy city, a country or \"remote\" in the search box also finds the jobs there, so \"software engineer india\" shows more than twice as many.",
  },
  {
    id: "newest-first-real-dates",
    date: "2026-12-23",
    title: "Newest first shows every source",
    description:
      "New Workday jobs were dated by when we found them, so they filled the first pages of Newest first. They now carry the day the company posted them.",
  },
  {
    id: "open-workday-jobs-stay",
    date: "2026-12-23",
    title: "Open Workday jobs stay listed",
    description:
      "On large Workday boards, jobs that were still open could disappear after four days and come back dated as new. They now stay listed for two weeks after we last see them, and keep their original date.",
  },
  {
    id: "search-errors-and-old-locations",
    date: "2026-12-23",
    title: "Clearer when a search fails",
    description:
      "If the site is too busy to answer, you now see that and can try again, instead of \"no jobs\". Links with an old or unknown location no longer show jobs from everywhere, and the notification card no longer covers the Prev and Next buttons.",
  },
  {
    id: "keep-marked-jobs",
    date: "2026-12-23",
    title: "Your Applied and Ignored jobs stay",
    description:
      "Jobs you marked while signed in used to disappear from your lists about a month after they closed. They now stay, shown as closed.",
  },
  {
    id: "faster-broad-search",
    date: "2026-12-22",
    title: "Broad searches load again",
    description:
      "Searching for a common word like \"engineer\" could take over 20 seconds or come back empty. It now takes a few seconds at most.",
  },
  {
    id: "zapply-partner",
    date: "2026-12-22",
    title: "A sponsored card from Zapply",
    description:
      "For two weeks, a card from our first sponsor, Zapply, stays on top of the notifications, under the bell, and at the top of this page. It's marked as sponsored. Dismissing it clears it from the notifications until the next day; it stays under the bell. Sponsors help pay for the servers that read the job boards every night.",
  },
  {
    id: "feedback-form",
    date: "2026-12-15",
    title: "Tell us what to build next",
    description:
      "There's now a feedback page for what you'd like added or changed. You don't need an account, and your email is optional.",
  },
  {
    id: "every-board-every-night",
    date: "2026-12-15",
    title: "Every job board is checked every night again",
    description:
      "On December 15 the nightly update skipped most job boards because they had been read the afternoon before. It now covers every board each night. Wellfound pages are read at a pace Wellfound allows, after about a third of them failed for a day, and the search for new companies gets through its whole list.",
  },
  {
    id: "notification-dock",
    date: "2026-12-14",
    title: "Dismissed notifications stay under the bell",
    description:
      "The bell next to the theme switch keeps every notification you dismiss, so you can read it again or follow its link later. On a phone, it's in the menu.",
  },
  {
    id: "steadier-nightly-scrape",
    date: "2026-12-14",
    title: "Y Combinator jobs stop dropping out",
    description:
      "Y Combinator limits how fast its job pages can be read, and our nightly update was asking too fast, so about half of its 1,400 companies failed each night and their jobs went missing for days. We now read them at the pace it allows. Job boards that have been gone for a week are checked once a week instead of every night, and the nightly update writes far less to the database, which had been making it time out.",
  },
  {
    id: "stale-jobs-hidden",
    date: "2026-12-07",
    title: "Jobs we can no longer see are hidden again",
    description:
      "A job is hidden once its company's board hasn't listed it for three days. Since December 5 that step kept timing out, so about 50,000 jobs stayed listed after their boards stopped showing them. It runs in small batches now, and a few dozen companies a night no longer miss their update.",
  },
  {
    id: "workday-details",
    date: "2026-12-02",
    title: "Workday jobs get their descriptions and real posting dates",
    description:
      "Jobs from Workday career sites used to show no description and the day we first saw them as their posting date, so months-old openings looked new and ranked high. They now get the full description and the date the company posted them, newest jobs first, a few thousand a day. Large Workday employers also stop showing open jobs as closed and then new again each day: we only see 200 of their jobs at a time, so a job we didn't see isn't counted as closed until it's been missing for three days.",
  },
  {
    id: "location-places",
    date: "2026-11-27",
    title: "The location filter finds every job in a place",
    description:
      "Pick a country or state and you get every job in its cities: India now shows about 14 times as many jobs, Germany about 20 times. We read each job's location as its company wrote it, all of them when it lists several, so \"Whitefield, Bangalore\", \"KA Bangalore\" and \"Bangalore, India\" are all Bengaluru, and München is Munich. Typing an old city name like Bangalore or Gurgaon still finds it.",
  },
  {
    id: "location-old-city-names",
    date: "2026-11-26",
    title: "Find Bengaluru by typing Bangalore",
    description:
      "Jobs list a city under its current name, so Bangalore jobs show up as Bengaluru and Gurgaon jobs as Gurugram. Typing the old name in the location filter now finds them.",
  },
  {
    id: "yc-wellfound",
    date: "2026-11-26",
    title: "Y Combinator and Wellfound startup jobs",
    description:
      "The feed now includes jobs from Y Combinator's startup job board and from Wellfound, with full descriptions and the salary and equity ranges they list. New YC companies that are hiring join on their own each day. You can also add a startup from +Add by pasting its YC or Wellfound page.",
  },
  {
    id: "faster-filters",
    date: "2026-11-25",
    title: "Faster location filter and search, lighter feed",
    description:
      "Filtering by location now answers right away instead of taking several seconds, and broad searches like \"product manager\" are about three times faster. The location list shows the 1,000 places with the most jobs, which makes the feed page about three-quarters smaller; search still finds any location.",
  },
  {
    id: "workday-fresh",
    date: "2026-11-25",
    title: "Workday jobs are up to date again",
    description:
      "Workday's servers had been turning our checks away, so its listings went stale and some led to closed postings. Every Workday board is read again each night, and adding a Workday company from +Add works again.",
  },
  {
    id: "rippling",
    date: "2026-11-25",
    title: "Rippling, Personio and Breezy jobs, and closed jobs leave sooner",
    description:
      "We now read Rippling, Personio and Breezy job boards too (13 in all), with full descriptions, and you can add their companies from +Add. Thousands more companies on Greenhouse, Lever and Ashby are joining the feed. A job we can't see on its company's board for three days is taken off the site, so fewer listings lead to a closed posting.",
  },
  {
    id: "privacy-and-ads",
    date: "2026-10-30",
    title: "A privacy policy, and ads on job pages",
    description:
      "There's now a privacy policy (linked at the bottom of every page) that says what we store and how to remove it. Job pages with a full description may show a Google ad; the feed and empty listings won't.",
  },
  {
    id: "for-you-link",
    date: "2026-10-22",
    title: "A For you link to your matched jobs",
    description:
      "After you match your resume once, a For you link in the menu takes you back to the jobs that fit it, from any page. It lives in this browser; empty the box on Match resume to remove it.",
  },
  {
    id: "resume-kept",
    date: "2026-10-22",
    title: "Match resume remembers your resume",
    description:
      "The resume you paste on Match resume stays in your browser, so next time it's already there and one click finds your jobs again. We don't keep a copy. Empty the box to forget it. When your experience has to be read by an AI model and the first one is busy, a second one (Google's Gemini) now tries before asking you to pick.",
  },
  {
    id: "resume-years-in-browser",
    date: "2026-10-21",
    title: "Resume match counts your experience in your browser",
    description:
      "Match resume now adds up the dates in your resume's Experience section itself, instantly and without sending your resume anywhere. It only asks an AI model when there are no dates it can read. There's also a Fresher / new grad level, here and in the feed's Experience filter: jobs asking for at most a year, with new grad, junior and intern roles counted as fits.",
  },
  {
    id: "experience-filter",
    date: "2026-10-21",
    title: "Resume match now fits your experience level",
    description:
      "Match resume reads your years of work experience from your resume and hides jobs that ask for more, so early-career engineers stop seeing senior roles. There's also a new Experience filter on the feed. Jobs' required years come from their title and description.",
  },
  {
    id: "resume-match",
    date: "2026-10-21",
    title: "Match your resume to jobs",
    description:
      "Paste your resume on the new Match resume page to see the jobs that share the most skills with it. Your resume stays in your browser and is never uploaded or saved.",
  },
  {
    id: "open-source-library",
    date: "2026-10-19",
    title: "The scraping code is now a free library: ats-jobs",
    description:
      "The code that reads all ten job boards is published on npm as ats-jobs, so anyone can use it in their own projects. See the new Open source page in the menu.",
  },
  {
    id: "add-workday-fix",
    date: "2026-10-15",
    title: "Adding Workday companies works again, and job scores match",
    description:
      "Pasting a Workday careers link (or a North American Teamtailor one) into Add a company no longer fails. A job's own page now shows the same match score as the job list.",
  },
  {
    id: "new-home",
    date: "2026-10-13",
    title: "Ashby Jobs has a new home: jobs.whatrunsindia.com",
    description:
      "The old address redirects here, so links and bookmarks keep working. You'll need to sign in once more, and your applied and ignored jobs are still on your account. If you track jobs without signing in, those marks live in your browser at the old address and don't carry over.",
  },
  {
    id: "more-providers",
    date: "2026-10-06",
    title: "Keka jobs, and more companies from four job boards",
    description:
      "Keka is now the 10th job board we read, with many companies in India. Companies hiring on Workday, Teamtailor, Recruitee and Pinpoint are now found automatically every day, not only when someone adds them.",
  },
  {
    id: "department-groups",
    date: "2026-10-06",
    title: "Pick several departments at once",
    description:
      "The department filter now has 16 clear groups, like Engineering, Data & AI, Product, Design and Sales, instead of thousands of raw names. You can search it and select more than one. Locations like \"(canada)\" are cleaned up too.",
  },
  {
    id: "sponsors",
    date: "2026-10-06",
    title: "Ashby Jobs is on GitHub Sponsors",
    description:
      "The site is free, open source and ad-free. If it helped your job search, you can now support it on GitHub Sponsors.",
  },
  {
    id: "role-and-tech-tags",
    date: "2026-10-05",
    title: "Filter by role and tech stack",
    description:
      "New tags for AI/ML, DevOps/SRE, mobile, data, security, QA, embedded and web3 roles, plus tech like Go, Rust, Java, AWS, Kubernetes, PyTorch and GraphQL.",
  },
  {
    id: "community-bug-fixes",
    date: "2026-09-27",
    title: "10 community-reported bugs fixed",
    description:
      "Thanks to @regalleo: every page of results is reachable again, searches for C++, C# and Node.js work, Workday links open, and Applied/Ignored lists keep closed jobs instead of dropping them.",
  },
  {
    id: "fast-search",
    date: "2026-09-25",
    title: "Search got much faster",
    description: "Searches for common words like \"AI\" used to take 7 to 15 seconds. They now return in under a second.",
  },
  {
    id: "full-text-search",
    date: "2026-09-24",
    title: "Smarter search",
    description:
      "Words now match in any order across titles, companies, locations and descriptions. Use \"quotes\" for an exact phrase and -word to exclude one.",
  },
  {
    id: "workday",
    date: "2026-09-22",
    title: "Workday support added",
    description: "Jobs posted on Workday now show up in the feed alongside every other supported ATS.",
  },
  {
    id: "more-providers",
    date: "2026-09-21",
    title: "5 new job boards added",
    description: "Workable, Recruitee, Teamtailor, Pinpoint, and SmartRecruiters jobs now show up in the feed.",
  },
  {
    id: "auth",
    date: "2026-09-21",
    title: "Sign in with Google, GitHub, or email",
    description: "Create an account to track applied and ignored jobs across every device.",
  },
];

export const SPONSOR_URL = "https://github.com/sponsors/rishilahoti";
export const SPONSOR_ID = "sponsor";
export const FEEDBACK_ID = "feedback";

export interface AppNotification {
  id: string;
  kicker: string;
  title: string;
  description: string;
  action: { label: string; href: string; external?: boolean };
}

// Changelog entries that also get a notification, newest first. Not every
// entry deserves one: add an id here when a feature should be announced.
const ANNOUNCED_IDS = ["yc-wellfound", "resume-match", "more-providers", "department-groups", "role-and-tech-tags", "auth"];

const shortDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

// The notification stack, top first. The sponsor card goes last and never
// fully disappears: once dismissed it lives on as the nav bar's Sponsor button.
export const NOTIFICATIONS: AppNotification[] = [
  {
    id: FEEDBACK_ID,
    kicker: "Your say",
    title: "What should we build next?",
    description: "Tell us what you'd like added or changed. It takes a minute, no account needed.",
    action: { label: "Give feedback", href: "/feedback" },
  },
  ...ANNOUNCED_IDS.map((id) => {
    const entry = CHANGELOG.find((e) => e.id === id)!;
    return {
      id,
      kicker: `What's new · ${shortDate(entry.date)}`,
      title: entry.title,
      description: entry.description,
      action: { label: "See what's new", href: "/changelog" },
    };
  }),
  {
    id: SPONSOR_ID,
    kicker: "Free & open source",
    title: "Like Ashby Jobs? Sponsor it",
    description: "No paywall. Sponsors help keep the daily scraper and the servers running.",
    action: { label: "Sponsor ♥", href: SPONSOR_URL, external: true },
  },
];

// Dismissed ids as stored in localStorage. legacySeenId is the old
// single-toast "changelog-seen" value: whatever it announced counts as seen.
export function parseDismissed(stored: string | null, legacySeenId: string | null): Set<string> {
  let ids: unknown = [];
  try {
    ids = JSON.parse(stored ?? "[]");
  } catch {
    // Corrupt value: treat it as nothing dismissed.
  }
  const dismissed = new Set(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : []);
  if (legacySeenId) dismissed.add(legacySeenId);
  return dismissed;
}

export function visibleNotifications(dismissed: Set<string>): AppNotification[] {
  return NOTIFICATIONS.filter((n) => !dismissed.has(n.id));
}
