"use client";

import { usePathname } from "next/navigation";
import { useRef, useState } from "react";
import { LANGS, SAVED_LANG, switchLang, type Lang } from "@/lib/i18n";
import { useCloseOnOutside } from "@/lib/useCloseOnOutside";
import { useI18n } from "./I18n";

function LanguageLinks({ className }: { className: string }) {
  const { lang } = useI18n();
  const pathname = usePathname();
  return (Object.keys(LANGS) as Lang[]).map((code) => (
    // A plain link: each language is its own root layout, so it loads in full anyway.
    <a
      key={code}
      href={switchLang(pathname, code)}
      hrefLang={code}
      lang={code}
      aria-current={code === lang || undefined}
      onClick={(event) => {
        try {
          localStorage.setItem(SAVED_LANG, code);
        } catch {
          // storage disabled: the choice lasts for this visit
        }
        // Keeps the filters. Read now: pushQuery changes them without a render here.
        event.currentTarget.search = window.location.search;
      }}
      className={className}
    >
      <span className="flex-1">{LANGS[code]}</span>
      {code === lang && <span aria-hidden>✓</span>}
    </a>
  ));
}

const GLOBE = (
  <svg className="size-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden>
    <path strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM3.6 9h16.8M3.6 15h16.8M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3Z" />
  </svg>
);

/** `menuClass` is the open list's colours: the feed and the home page have their own. */
export default function LanguagePicker({ buttonClass, menuClass, linkClass }: { buttonClass: string; menuClass: string; linkClass: string }) {
  const { lang, t } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useCloseOnOutside(ref, open, setOpen);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={`${t("Language")}: ${LANGS[lang]}`}
        title={t("Language")}
        translate="no"
        className={`flex items-center gap-1 cursor-pointer text-xs font-medium uppercase ${buttonClass}`}
      >
        {GLOBE}
        {lang}
      </button>
      {open && (
        <div className={`absolute end-0 top-full mt-2 z-50 w-44 max-h-[70vh] overflow-y-auto rounded-lg border p-1.5 shadow-xl ${menuClass}`}>
          <LanguageLinks className={`flex items-center px-3 py-2 rounded-md text-sm ${linkClass}`} />
        </div>
      )}
    </div>
  );
}

/** The same list in the feed's mobile menu, where it expands in place. */
export function MobileLanguageRow() {
  const { lang, t } = useI18n();
  const row = "flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium text-ink-secondary hover:text-ink hover:bg-surface transition-colors";
  return (
    <details>
      <summary className={`list-none [&::-webkit-details-marker]:hidden cursor-pointer ${row}`}>
        <span className="w-4.5 flex justify-center text-ink-muted">{GLOBE}</span>
        <span className="flex-1">{t("Language")}</span>
        <span className="text-xs text-ink-muted">{LANGS[lang]}</span>
      </summary>
      <LanguageLinks className={`${row} ps-10.5`} />
    </details>
  );
}
