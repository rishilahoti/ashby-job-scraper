"use client";

import Image from "next/image";
import Link from "./LocalLink";
import { useEffect, useState } from "react";
import { COFFEE_URL } from "@/lib/contact";
import { FEED_SPONSORS, sponsorFor, type FeedSponsor } from "@/lib/feed-sponsors";
import { useI18n } from "./I18n";
import styles from "./FeedSponsors.module.css";

const card = "block rounded-xl border border-edge p-4 transition-colors hover:border-signal-muted";
const copy = "mt-2 text-sm leading-snug text-ink-secondary";
const action = "mt-4 block text-sm font-semibold text-signal";

// The feed is statically cached. Resolve dates in the visitor's browser so a
// cached page can't keep showing yesterday's advertiser after midnight UTC.
export default function FeedSponsors() {
  const { t } = useI18n();
  const [day, setDay] = useState("");
  useEffect(() => {
    if (!FEED_SPONSORS.length) return;
    let timer: ReturnType<typeof setTimeout>;
    function refresh() {
      clearTimeout(timer);
      const now = new Date();
      setDay(now.toISOString().slice(0, 10));
      timer = setTimeout(refresh, now.setUTCHours(24, 0, 0, 0) - Date.now());
    }
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  const left = sponsorFor("left", day);
  const right = sponsorFor("right", day);
  return (
    <>
      <aside className={styles.left} aria-label={t("Advertise")}>
        {left ? <SponsorCard sponsor={left} /> : (
          <Link href="/contact#sponsor" className={card + " bg-signal-soft/40"} data-umami-event="Feed advertise">
            <svg className="mb-3 size-6 text-signal" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" fill="none" aria-hidden>
              <path d="M3 9h5l10-5v15L8 14H3zM8 9v5M5 14l2 7h4l-2-6m12-6v5" />
            </svg>
            <h2 className="font-bold">{t("Sponsor Ashby Jobs")}</h2>
            <p className={copy}>{t("Show your product to people searching for their next role.")}</p>
            <span className={action}>{t("Advertise here")} <span aria-hidden className="inline-block rtl:-scale-x-100">→</span></span>
          </Link>
        )}
      </aside>
      <aside className={styles.right} aria-label={t("Feed partner or community support")}>
        {right ? <SponsorCard sponsor={right} /> : (
          <a href={COFFEE_URL} target="_blank" rel="noopener noreferrer" className={card} data-umami-event="Feed coffee">
            <h2 className="font-bold">{t("Found a job here?")}</h2>
            <p className={copy}>{t("Help cover the servers that keep this feed free.")}</p>
            <span className="mt-4 inline-block rounded-md bg-[#ffdd00] px-3 py-1.5 text-sm font-semibold text-black">{t("Buy me a coffee")}</span>
          </a>
        )}
      </aside>
    </>
  );
}

function SponsorCard({ sponsor }: { sponsor: FeedSponsor }) {
  const { t } = useI18n();
  return (
    <a href={sponsor.href} target="_blank" rel="sponsored noopener noreferrer"
      className={card} data-umami-event={`Feed sponsor: ${sponsor.name} (${sponsor.side})`}>
      <span className="block text-xs text-ink-secondary">{t("Sponsored")}</span>
      <Image src={sponsor.logo} alt={sponsor.name} width={144} height={40} className="mt-3 h-10 w-full object-contain object-left" />
      <p className={copy}>{sponsor.message}</p>
      <span className={action}>{sponsor.cta} <span aria-hidden>↗</span></span>
    </a>
  );
}
