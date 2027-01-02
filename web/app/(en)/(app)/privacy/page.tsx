import type { Metadata } from "next";
import { CONTACT_EMAIL as CONTACT } from "@/lib/contact";
import { alternatesOf, localeOf } from "@/lib/i18n";
import { rich } from "@/lib/i18n/rich";
import { getLang, getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const [lang, t] = [await getLang(), await getT()];
  return {
    title: t("Privacy policy"),
    description: t("What Ashby Jobs stores about you, which cookies it and Google's ads use, and how to opt out."),
    alternates: alternatesOf(lang, "/privacy"),
  };
}

const H2 = "font-display text-base font-semibold tracking-tight mt-8 mb-2";
const P = "text-sm text-ink-secondary leading-relaxed mb-3";
const A = "text-signal underline";

export default async function PrivacyPage() {
  const [lang, t] = [await getLang(), await getT()];
  return (
    <div className="max-w-2xl mx-auto">
      <h1 className="font-display text-xl font-bold tracking-tight mb-2">{t("Privacy policy")}</h1>
      <p className="text-xs text-ink-muted mb-6">{t("Last updated {date}", { date: new Date("2027-01-02").toLocaleDateString(localeOf(lang), { dateStyle: "long", timeZone: "UTC" }) })}</p>

      <p className={P}>{t("Ashby Jobs (jobs.whatrunsindia.com) lists public job postings from company career pages. You can browse without an account. This page says what we keep, why, and how to remove it.")}</p>

      <h2 className={H2}>{t("If you sign in")}</h2>
      <p className={P}>{t("Signing in with Google, GitHub or an email code stores your email address, and your name and profile picture if the provider shares them. We also store the jobs you mark Applied or Ignored, so they follow you across devices. Email sign-in codes are stored hashed with your email address and deleted about a day after they expire.")}</p>

      <h2 className={H2}>{t("Stored in your browser")}</h2>
      <p className={P}>{t("Without an account, your Applied and Ignored marks, theme, language, dismissed notifications, and any resume you paste into Match resume stay in your browser's local storage. They never reach our server, except as described below.")}</p>

      <h2 className={H2}>{t("Match resume")}</h2>
      <p className={P}>{t("Skills are matched inside your browser. If you ask us to read your years of experience, the resume text is sent to Groq's AI model to get that number. If Groq fails or gives an unusable answer, the same text is also sent to Google Gemini, so either or both may receive it. We don't save the resume.")}</p>

      <h2 className={H2}>{t("Feedback")}</h2>
      <p className={P}>{t("If you send us feedback, we store your message. If you're signed in, we store your account's email address with it; if not, only the address you choose to enter.")}</p>

      <h2 className={H2}>{t("Cookies")}</h2>
      <p className={P}>{t("We set a sign-in cookie when you sign in, and a random survey cookie if you answer our one-question survey, so we don't ask you twice. Survey answers are stored with that random id, and with your account if you're signed in.")}</p>

      <h2 className={H2}>{t("IP addresses")}</h2>
      <p className={P}>{t("To stop abuse, we count requests per IP address when you request a sign-in code, add a company, read your years of experience, answer the survey, or send feedback. Those counts are deleted after about a day.")}</p>
      <p className={P}>{t("When you search, Cloudflare tells your browser which country your IP address is in, and we list jobs in that country first. We use only the country, and we don't store it with your account.")}</p>

      <h2 className={H2}>{t("Advertising")}</h2>
      <p className={P}>{t("The job feed may show labeled sponsor cards beside the listings. Sponsorship does not affect job rankings.")}</p>
      <p className={P}>{t("Our hiring insights report may show ads from Google AdSense. Third-party vendors, including Google, use cookies to serve ads based on your prior visits to this and other websites. Google's advertising cookies let it and its partners serve ads based on those visits.")}</p>
      <p className={P}>
        {rich(t("You can opt out of personalized advertising in {settings}, or opt out of other vendors' cookies at {site}. Read {policy}."), {
          settings: <a href="https://adssettings.google.com" target="_blank" rel="noopener noreferrer" className={A}>{t("Google's Ads Settings")}</a>,
          site: <a href="https://www.aboutads.info/choices" target="_blank" rel="noopener noreferrer" className={A}>aboutads.info</a>,
          policy: <a href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noopener noreferrer" className={A}>{t("how Google uses information from sites that use its services")}</a>,
        })}
      </p>

      <h2 className={H2}>{t("Analytics")}</h2>
      <p className={P}>{t("We count visits with Umami, which we host ourselves and which sets no cookies, and with Cloudflare Web Analytics, which also uses no cookies. Neither tracks you across sites.")}</p>

      <h2 className={H2}>{t("Deleting your data")}</h2>
      <p className={P}>
        {rich(t("Email {address} from your account's address and we'll delete your account and everything stored with it. Clearing your browser's site data removes what's kept locally."), {
          address: <a href={`mailto:${CONTACT}`} className={A}>{CONTACT}</a>,
        })}
      </p>
    </div>
  );
}
