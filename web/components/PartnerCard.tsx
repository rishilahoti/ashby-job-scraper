"use client";

import Image from "next/image";
import localFont from "next/font/local";
import { PARTNER } from "@/lib/partner";
import { useI18n } from "./I18n";

// The partner's own type, loaded only where this card is used. Latin subsets stored in ./fonts, like
// the home page's: next/font/google can fail the build when Google answers with /l/font?kit= URLs.
const sans = localFont({ src: "./fonts/montserrat-latin.woff2", weight: "500 700", display: "swap" });
const script = localFont({ src: "./fonts/kalam-bold-latin.woff2", weight: "700", display: "swap" });

// Always dark, whatever the site theme: it's the partner's creative.
// "compact" fits the 320px notification stack and the bell's list; "banner"
// is the wide layout above the changelog.
export default function PartnerCard({
  variant = "compact",
  onDismiss,
  onNavigate,
}: {
  variant?: "compact" | "banner";
  onDismiss?: () => void;
  onNavigate?: () => void;
}) {
  const { lang, t } = useI18n();
  const banner = variant === "banner";
  return (
    <aside
      aria-label={`${t("Sponsored")}: ${PARTNER.name}`}
      className={`${sans.className} rounded-xl p-[2px] bg-[linear-gradient(100deg,#ff5a36_0%,#ff6a3d_55%,#e8b54a_100%)] shadow-[0_0_22px_rgba(255,95,58,0.45)]`}
    >
      <div className={`rounded-[10px] bg-[#1b1b1b] text-white ${banner ? "p-5 sm:p-6 sm:flex sm:items-center sm:gap-6" : "p-4"}`}>
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-3 mb-3">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1 bg-[#ff5f3a]/15 text-[#ff5f3a] text-[10px] font-bold uppercase tracking-[0.16em]">
              <svg className="w-3 h-3" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                <path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z" />
              </svg>
              {t("Featured partner")}
            </span>
            <Logo className={banner ? "h-5 sm:hidden" : "h-4"} />
          </div>
          <p className={`font-bold leading-tight tracking-tight ${banner ? "text-2xl sm:text-[1.7rem]" : "text-[1.2rem]"}`}>
            {/* Word order differs, so a translation is one sentence without the accent. */}
            {lang === "en" ? <>{PARTNER.headline} <span className={`${script.className} text-[#ff5f3a] text-[1.12em]`}>{PARTNER.accent}</span></> : t(`${PARTNER.headline} ${PARTNER.accent}`)}
          </p>
          <p className={`mt-2 font-medium text-white/75 ${banner ? "text-sm/relaxed" : "text-xs/relaxed"}`}>{t(PARTNER.description)}</p>
        </div>
        <div className={banner ? "mt-5 sm:mt-0 sm:w-40 sm:shrink-0 sm:self-stretch sm:flex sm:flex-col sm:justify-between sm:items-end sm:gap-6" : "mt-4"}>
          {banner && <Logo className="hidden sm:block h-7" />}
          <a
            href={PARTNER.href}
            target="_blank"
            rel="sponsored noopener"
            onClick={onNavigate}
            className={`block w-full text-center rounded-lg font-bold text-white bg-[linear-gradient(90deg,#ff5f3a,#ff8a1f)] shadow-[0_3px_0_#d9442a] hover:brightness-110 active:translate-y-px transition ${banner ? "py-3 text-base" : "py-2.5 text-sm"}`}
          >
            {t(PARTNER.cta)}
          </a>
          {onDismiss && (
            <div className="mt-2.5 flex items-center justify-between text-[11px] text-white/45">
              <span>{t("Sponsored")}</span>
              <button type="button" onClick={onDismiss} className="hover:text-white transition-colors cursor-pointer">
                {t("Dismiss for today")}
              </button>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}

function Logo({ className }: { className: string }) {
  return <Image src={PARTNER.logo} alt={PARTNER.name} width={514} height={120} className={`${className} w-auto`} />;
}
