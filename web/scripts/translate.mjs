// Fills in missing translations: `npm run translate`, and every deploy runs it too.
// Finds the texts in the code, asks Google Translate for the ones a language doesn't have yet,
// and keeps the rest, so a translation corrected by hand in lib/i18n/messages stays. A text that
// fails is left out and the site shows it in English.
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { TRANSLATIONS } from "../lib/i18n/index.ts";
import { CHANGELOG, NOTIFICATIONS } from "../lib/changelog.ts";
import { PARTNER } from "../lib/partner.ts";
import { DEPARTMENT_GROUPS } from "../../src/normalize/departments.js";
import { PROVIDER_NAMES } from "../lib/providers.ts";

const web = join(import.meta.dirname, "..");
const messages = join(web, "lib/i18n/messages");

// Names that must come back unchanged.
const NAMES = [
  ...PROVIDER_NAMES, "Ashby Jobs", "AshbyTracker", "AshbyHQ", "ats-jobs", "GitHub", "Google", "Groq", "Gemini", "AdSense",
  "Zapply", "Buy Me a Coffee", "Umami", "Cloudflare", "Node.js", "JSON", "OpenAI", "Figma", "Anthropic", "Linear", "Cursor", "Vercel",
];

// Google Translate sees no screen, so a short or ambiguous text goes out as what it means:
// "Dismiss" came back as "fire an employee" and "IT" as "it".
const MEANING = {
  "+ Add": "+ Company",
  "+{count} new": "+{count} new jobs",
  "A For you link to your matched jobs": "A link to the jobs that match your resume",
  "Add another": "Add another company",
  Advertise: "Advertise with us",
  "Advertise here": "Place your ad here",
  "All providers": "All job sites",
  "Any experience": "Any level of experience",
  Applied: "Submitted",
  Apply: "Apply for this job",
  "Ashby Jobs | Every Job from Ashby, Greenhouse, Lever & More": "Ashby Jobs | All jobs from Ashby, Greenhouse, Lever and other sites",
  "Ashby Jobs — Browse Ashby, Greenhouse, Lever & More Job Listings": "Ashby Jobs — job vacancies from Ashby, Greenhouse, Lever and other sites",
  "Back to feed": "Back to the job list",
  "Browse {total} Tech Startup Jobs on Ashby, Greenhouse, Lever & More": "{total} jobs at tech startups on Ashby, Greenhouse, Lever and other sites",
  Changelog: "News",
  "Clear all": "Clear all filters",
  Close: "Close this window",
  CLOSED: "Vacancy closed",
  Compensation: "Salary",
  Connect: "Connect account",
  Connected: "Account connected",
  Contact: "Contact",
  Contract: "Temporary contract",
  Dark: "Dark-colored theme",
  Design: "Design department",
  Disconnect: "Disconnect account",
  Dismiss: "Hide this message",
  "Dismiss all": "Hide all",
  "Dismiss for today": "Hide this ad until tomorrow",
  Experience: "Work experience",
  "Explore this role": "More about this job",
  FAQ: "Frequently asked questions",
  "Featured partner": "Our partner",
  Feed: "Job vacancies",
  "Feed partner or community support": "Partner or community support",
  Finance: "Finance department",
  "Find matching jobs": "Find suitable job vacancies",
  "For you": "Recommended for you",
  "Fresher / new grad": "No experience / recent graduate",
  "from the source.": "directly from companies.",
  "Full Time": "Full-time job",
  "Get Started": "Start now",
  "Help cover the servers that keep this feed free.": "Help pay for the servers that keep this site free of charge.",
  "Hiring insights": "Hiring statistics",
  "Hiring insights & methodology": "Hiring statistics and methodology",
  "How this role compares": "How this job compares with others",
  "I wish it could...": "I would like this site to...",
  Ignore: "Hide job",
  Ignored: "Hidden",
  Install: "Installation",
  Intern: "Internship",
  invalid: "not valid",
  IT: "Information technology",
  "Job types and city names find far more": "Searching by job type or city finds far more jobs",
  Jobs: "Job openings",
  "Keep the job board free": "Help keep this job site free of charge",
  Latest: "This week",
  Light: "Light-colored theme",
  "Like Ashby Jobs? Sponsor it": "Do you like Ashby Jobs? Become a sponsor",
  Listings: "Number of jobs",
  "Loading jobs…": "Loading job vacancies…",
  "Love Ashby Jobs?": "Do you love Ashby Jobs?",
  "Mark Applied": "I have applied for this job",
  "Mark roles as applied or ignored. See where you’ve already applied.": "Mark the jobs you have applied for and hide the ones you don’t want. See where you have already sent an application.",
  "Match resume": "My CV",
  "Match your resume": "Find jobs that match your resume",
  "Match your resume to jobs": "Find jobs that match your resume",
  "Match Your Resume — Ashby Jobs": "Find jobs that match your resume — Ashby Jobs",
  "Matched Signals": "Matching keywords",
  "More from {company}": "More jobs at {company}",
  "Newest first shows every source": "Sorting by newest shows every source",
  Next: "Next page",
  "No jobs ignored yet.": "You have not hidden any job vacancies yet.",
  "No jobs marked as applied yet.": "You have not marked any submitted applications yet.",
  "Not available.": "This is not available right now.",
  "Open listings by department": "Number of job postings by department",
  "Open source": "Source code",
  "Open Workday jobs stay listed": "Workday jobs that are still open stay in the list",
  Operations: "Operations department",
  Other: "Other departments",
  "Part Time": "Part-time job",
  "Pause company list": "Pause the animation",
  "Play company list": "Play the animation",
  Posted: "Date posted",
  Prev: "Previous page",
  Primary: "Main login",
  Prior: "Last week",
  Product: "Product department",
  Profile: "User profile",
  Provider: "Job site",
  "Read it from my resume": "Detect automatically from my resume",
  "Reading jobs...": "Loading jobs...",
  "Reading your experience...": "Your experience is being analyzed...",
  REMOTE: "Remote work",
  Remote: "Remote work",
  Role: "Job title",
  Sales: "Sales department",
  Save: "Save changes",
  Saved: "Changes saved",
  Score: "Relevance",
  "Search skills, titles, companies...": "Search by skill, job title or company...",
  Security: "Security department",
  "See what's new": "See the latest updates",
  Sponsor: "Become a sponsor",
  "Sponsor Ashby Jobs": "Become a sponsor of Ashby Jobs",
  "Sponsor Ashby Jobs on GitHub": "Become a sponsor of Ashby Jobs on GitHub",
  "Sponsor on GitHub": "Become a sponsor on GitHub",
  Sponsored: "Advertisement",
  "Star on GitHub": "Give a star on GitHub",
  "Support me on Buy Me a Coffee so I can keep it free forever.": "Support me on Buy Me a Coffee so that this site can stay free forever.",
  System: "System setting",
  Tag: "Skill",
  "Tech jobs, straight": "Jobs in technology,",
  "Thanks, we got it.": "Thank you, we received your message.",
  Type: "Job type",
  "What's new": "What is new",
  "Will check {address}": "This address will be checked: {address}",
  "Your say": "Your opinion",
  "{count} removed": "{count} jobs removed",
  "{count} unchanged": "{count} jobs unchanged",
  "{count} updated": "{count} jobs updated",
  "{department} led with {count} classified listings.": "{department} had the most job postings: {count}.",
  "{position} of {total}": "{position}/{total}",
};

// The site's own words, in any text. "Job board" came back as a committee, "listings" as real estate.
const GLOSSARY = [
  [/\bfeed\b/gi, "job list"], [/\bopen (?:positions|roles)\b/gi, "job openings"], [/(?<!\bjob )\blistings\b/gi, "job postings"],
  [/(?<!\bjob )\blisting\b/gi, "job posting"], [/\broles\b/gi, "jobs"], [/\brole\b/gi, "job"], [/\bscraped\b/gi, "collected"], [/\bscrapes?\b/gi, "update"], [/\bdismiss(ed|ing)?\b/gi, (_, end) => ({ ed: "hidden", ing: "hiding" })[end] ?? "hide"],
  [/\bhiring insights\b/gi, "hiring statistics"], [/(?<!\{)\bslug\b/gi, "short name"], [/\bboards?\b(?! on)/gi, "job site"], [/\bapplied(?:\/| and | or )ignored\b/gi, "submitted applications and hidden"],
  [/(?:\bthe )?(new )?\b(?:match resume|resume match)\b(?: page)?/gi, (_, fresh = "") => `the ${fresh}resume matching page`], [/& More\b/g, "and other sites"], [/(?<![-\w.])jobs\b(?!\.\w)/g, "job vacancies"],
];
const asAsked = (text) => MEANING[text] ?? GLOSSARY.reduce((sofar, [from, to]) => sofar.replace(from, to), text.replace(/\bjob board/gi, "job site"));

function sources(dir) {
  return readdirSync(join(web, dir), { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && /\.tsx?$/.test(f.name) && !f.name.endsWith(".test.ts"))
    .map((f) => join(f.parentPath, f.name));
}

/** The texts the browser needs, and those only the server uses: pages send the first kind along. */
export function findTexts() {
  const client = new Set(NOTIFICATIONS.flatMap((n) => [n.kicker, n.title, n.description, n.action.label]));
  for (const text of [`${PARTNER.headline} ${PARTNER.accent}`, PARTNER.description, PARTNER.cta]) client.add(text);
  for (const group of DEPARTMENT_GROUPS) client.add(group);
  const server = new Set();
  for (const file of ["app", "components", "lib"].flatMap(sources)) {
    const code = readFileSync(file, "utf8");
    const inBrowser = !/[\\/]app[\\/]/.test(file) || code.startsWith('"use client"') || /[\\/]app[\\/]api[\\/]/.test(file);
    // t("…"), msg("…") and the API's error: "…"
    for (const [, text] of code.matchAll(/(?:\b(?:t|msg)\(\s*|\berror: )("(?:\\.|[^"\\])*")/g))
      (inBrowser ? client : server).add(JSON.parse(text));
  }
  for (const entry of CHANGELOG) server.add(entry.title).add(entry.description);
  return { client: [...client], server: [...server].filter((text) => !client.has(text)) };
}

const count = (text, part) => text.split(part).length - 1;
const placeholders = (text) => text.match(/\{\w+\}/g) ?? [];
const kept = (from, to) => [...placeholders(from), ...NAMES.filter((name) => from.includes(name))].every((part) => to.includes(part))
  && placeholders(from).length === placeholders(to).length;

const ENTITIES = { "&#39;": "'", "&quot;": '"', "&lt;": "<", "&gt;": ">", "&nbsp;": " ", "&amp;": "&" };
const escape = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const unescape = (html) => html.replace(/&(?:#39|quot|lt|gt|nbsp|amp);/g, (entity) => ENTITIES[entity]);
const protect = (text) => {
  const parts = new RegExp(`\\{\\w+\\}|${[...NAMES].sort((a, b) => b.length - a.length).map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")}`, "g");
  return escape(text).replace(parts, '<span translate="no">$&</span>');
};
const unprotect = (html) => unescape(html.replace(/<\/span>\s+(?=[.,;:!?)])/g, "").replace(/<[^>]*>/g, "")).trim();

// A short label often comes back in lower case, or with a full stop.
const tidy = (from, to, lang) => {
  const text = /[.!?]$/.test(from) ? to : to.replace(/[.。।۔]$/, "");
  return /^[A-Z]/.test(from) && !NAMES.some((name) => text.startsWith(name)) ? text.charAt(0).toLocaleUpperCase(lang) + text.slice(1) : text;
};

async function google(lang, html) {
  const body = new URLSearchParams(html.map((q) => ["q", q]));
  const url = `https://translate.googleapis.com/translate_a/t?client=gtx&sl=en&tl=${lang === "zh" ? "zh-CN" : lang}&format=html`;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { method: "POST", body, signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const result = await res.json();
      if (!Array.isArray(result) || result.length !== html.length) throw new Error("unexpected answer");
      return result;
    } catch (err) {
      if (attempt === 3) throw err;
      await new Promise((done) => setTimeout(done, attempt * 5000));
    }
  }
}

async function translate(lang, texts) {
  const done = {};
  for (let i = 0; i < texts.length; i += 20) {
    const batch = texts.slice(i, i + 20);
    const asked = batch.map(asAsked);
    const plain = (await google(lang, asked.map(escape))).map(unprotect);
    // Plain reads better; the marked-up form is for texts that lost a placeholder or a name.
    const broken = batch.map((_, n) => n).filter((n) => !kept(asked[n], plain[n]));
    if (broken.length) {
      const again = await google(lang, broken.map((n) => protect(asked[n])));
      broken.forEach((n, k) => { plain[n] = unprotect(again[k]); });
    }
    batch.forEach((text, n) => {
      if (plain[n] && placeholders(text).every((part) => count(text, part) === count(plain[n], part))) done[text] = tidy(asked[n], plain[n], lang);
      else console.warn(`  ${lang}: left in English: ${text.slice(0, 70)}`);
    });
  }
  return done;
}

async function update(lang, client, server) {
  const file = join(messages, `${lang}.json`);
  const old = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const known = { ...old.client, ...old.server };
  const missing = [...client, ...server].filter((text) => !known[text]);
  if (missing.length) {
    console.log(`${lang}: ${missing.length} new`);
    try {
      Object.assign(known, await translate(lang, missing));
    } catch (err) {
      console.warn(`  ${lang}: ${err.message}; the new texts stay English for now`);
    }
  }
  const pick = (texts) => Object.fromEntries(texts.filter((text) => known[text]).map((text) => [text, known[text]]));
  writeFileSync(file, JSON.stringify({ client: pick(client), server: pick(server) }, null, 2) + "\n");
}

if (process.argv[1] === import.meta.filename) {
  const { client, server } = findTexts();
  await Promise.all([0, 1, 2, 3].map(async (worker) => {
    for (const lang of TRANSLATIONS.filter((_, i) => i % 4 === worker)) await update(lang, client, server);
  }));
}
