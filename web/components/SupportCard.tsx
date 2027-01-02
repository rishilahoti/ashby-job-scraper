"use client";

import { useEffect, useState } from "react";
import { COFFEE_URL } from "@/lib/contact";
import { useI18n } from "./I18n";

// localStorage: the time (ms) until which the card stays away.
const KEY = "support-card";
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

function quietFor(ms: number) {
  try {
    localStorage.setItem(KEY, String(Date.now() + ms));
  } catch {
    // storage disabled: the card comes back on the next page load
  }
}

// Due after a minute of looking at the site, at most once a day. "Maybe later" brings it
// back after ten more minutes. Time in a background tab doesn't count.
export function useSupportDue(): [boolean, (later?: boolean) => void] {
  const [due, setDue] = useState(false);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let until = 0;
    try {
      until = Number(localStorage.getItem(KEY));
    } catch {}
    let left = Math.max(MINUTE, until - Date.now());
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") left -= 1000;
      if (left > 0) return;
      clearInterval(timer);
      setDue(true);
    }, 1000);
    return () => clearInterval(timer);
  }, [round]);
  return [due, (later) => {
    setDue(false);
    if (later) setRound((n) => n + 1);
  }];
}

export default function SupportCard({ onClose }: { onClose: (later?: boolean) => void }) {
  const { t } = useI18n();
  // Seen counts as asked, even if the visitor leaves without answering.
  useEffect(() => quietFor(DAY), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="relative rounded-xl border border-edge bg-paper shadow-xl p-4 animate-menu-in">
      <button
        type="button"
        onClick={() => onClose()}
        aria-label={t("Close")}
        className="absolute top-2 end-2 flex size-8 items-center justify-center rounded-md text-ink-muted hover:text-ink hover:bg-surface transition-colors cursor-pointer"
      >
        <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
      <div className="flex gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-[#ffdd00] text-black"><CoffeeIcon /></span>
        <div>
          <p className="pe-7 font-display text-base font-bold text-ink">{t("Love Ashby Jobs?")}</p>
          <p className="mt-1 text-sm leading-snug text-ink-secondary">{t("Support me on Buy Me a Coffee so I can keep it free forever.")}</p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <a
          href={COFFEE_URL}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => {
            quietFor(365 * DAY);
            onClose();
          }}
          data-umami-event="Support card coffee"
          className="inline-flex h-9 items-center gap-2 rounded-md bg-[#ffdd00] px-3.5 text-sm font-bold text-black hover:bg-[#ffcf00] transition-colors"
        >
          <CoffeeIcon /> {t("Buy me a coffee")}
        </a>
        <button
          type="button"
          onClick={() => {
            quietFor(10 * MINUTE);
            onClose(true);
          }}
          className="h-9 rounded-md border border-edge px-3.5 text-sm font-medium text-ink hover:bg-surface transition-colors cursor-pointer"
        >
          {t("Maybe later")}
        </button>
      </div>
    </div>
  );
}

function CoffeeIcon() {
  return (
    <svg className="size-4.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 9h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 10h1.5a2.5 2.5 0 0 1 0 5H17M7 3v2.5M10.5 3v2.5M14 3v2.5" />
    </svg>
  );
}
