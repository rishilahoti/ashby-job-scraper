"use client";

import Link from "./LocalLink";
import { usePathname } from "next/navigation";
import { Fragment, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useSession, signOut } from "next-auth/react";
import { useStatuses } from "./StatusProvider";
import { useI18n } from "./I18n";
import LanguagePicker, { MobileLanguageRow } from "./LanguagePicker";
import { THEME_ICON, THEME_NAME, nextTheme, useTheme, type Theme } from "./ThemeProvider";
import AccountMenu from "./AccountMenu";
import { MobileNotificationsRow, NotificationBell } from "./NotificationStack";
import { GITHUB_REPO, GitHubIcon, useGitHubStars } from "./GitHubBadge";
import { SPONSOR_ID, SPONSOR_URL } from "@/lib/changelog";
import { useDismissed } from "@/lib/notification-store";
import { useCloseOnOutside } from "@/lib/useCloseOnOutside";
import { forYouHref, subscribeForYou } from "@/lib/for-you";
import { localHref, msg } from "@/lib/i18n";

const FOR_YOU_ICON = "M15.75 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM4.501 20.118a7.5 7.5 0 0 1 14.998 0A17.933 17.933 0 0 1 12 21.75c-2.676 0-5.216-.584-7.499-1.632Z";

// d = the icon's svg path.
const MOBILE_LINKS: { href: string; label: string; d: string; accent?: boolean }[] = [
  { href: "/open-source", label: msg("Open source"), d: "M17.25 6.75 22.5 12l-5.25 5.25m-10.5 0L1.5 12l5.25-5.25m7.5-3-4.5 16.5" },
  { href: "/changelog", label: msg("Changelog"), d: "M9 4.5v15m6-15v15M4.5 9h15m-15 6h15" },
  { href: "/contact", label: msg("Contact"), d: "M3 5h18v14H3z M3 6l9 7 9-7" },
  { href: "/", label: msg("Feed"), d: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" },
  { href: "/match", label: msg("Match resume"), d: "M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z" },
  { href: "/applied", label: msg("Applied"), d: "M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" },
  { href: "/ignored", label: msg("Ignored"), d: "M3.98 8.223A10.477 10.477 0 0 0 1.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.45 10.45 0 0 1 12 4.5c4.756 0 8.773 3.162 10.065 7.498a10.523 10.523 0 0 1-4.293 5.774M6.228 6.228 3 3m3.228 3.228 3.65 3.65m7.894 7.894L21 21m-3.228-3.228-3.65-3.65m0 0a3 3 0 1 0-4.243-4.243" },
  { href: "/add", label: msg("+ Add"), d: "M12 4.5v15m7.5-7.5h-15", accent: true },
];

export default function Header() {
  const { lang, t } = useI18n();
  const { appliedCount, ignoredCount } = useStatuses();
  const { theme, setTheme } = useTheme();
  const { status: sessionStatus } = useSession();
  const isAuthed = sessionStatus === "authenticated";
  const [menuOpen, setMenuOpen] = useState(false);
  const pathname = usePathname();
  const forYou = useSyncExternalStore(subscribeForYou, forYouHref, () => null);
  const menuRef = useRef<HTMLDivElement>(null);

  const counts: Record<string, number | undefined> = {
    "/applied": appliedCount,
    "/ignored": ignoredCount,
  };

  useCloseOnOutside(menuRef, menuOpen, setMenuOpen);

  // Long languages (Tamil, Greek) don't fit in one row: then the menu button replaces the links.
  const navRef = useRef<HTMLElement>(null);
  const [tooLong, setTooLong] = useState(false);
  useEffect(() => {
    const nav = navRef.current!;
    const row = nav.parentElement!;
    const observer = new ResizeObserver(() => {
      const { paddingLeft, paddingRight } = getComputedStyle(row);
      const room = row.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
      setTooLong(row.firstElementChild!.scrollWidth + nav.offsetWidth + 12 > room);
    });
    observer.observe(nav);
    observer.observe(row);
    return () => observer.disconnect();
  }, []);

  return (
    <header className="border-b border-edge bg-paper/80 backdrop-blur-sm sticky top-0 z-50">
      <div className="container-main flex items-center justify-between h-14">
        <div className="flex items-center gap-2">
          <Link href="/home" className="flex items-center group" aria-label="Ashby Jobs">
            <img
              src="/icon.png"
              alt="Ashby Jobs"
              width={28}
              height={28}
              className="rounded-md group-hover:scale-110 transition-transform"
            />
          </Link>
          <a
            href={GITHUB_REPO}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center rounded-md text-sm font-medium text-ink-secondary hover:text-ink hover:bg-surface transition-colors"
          >
            <GitHubIcon className="w-6 h-6" />
          </a>
          <GitHubStars />
          <SponsorButton />
          <OpenSourceLink />
        </div>

        {/* Desktop nav */}
        <nav ref={navRef} className={`hidden min-[72rem]:flex items-center gap-1 ${tooLong ? "invisible absolute end-0 w-max" : ""}`}>
          {/* Open source has its own button beside the logo on desktop. */}
          {MOBILE_LINKS.filter(({ href }) => href !== "/open-source").map(({ href, label, accent }) => (
            <Fragment key={href}>
              <NavLink href={href} label={t(label)} count={counts[href]} accent={accent} />
              {href === "/" && forYou && <NavLink href={forYou} label={t("For you")} />}
            </Fragment>
          ))}
          <NotificationBell />
          <LanguagePicker
            buttonClass="h-7 px-1.5 ms-1 rounded text-ink-muted hover:text-ink hover:bg-surface transition-colors"
            menuClass="border-edge bg-paper"
            linkClass="text-ink-secondary hover:text-ink hover:bg-surface transition-colors"
          />
          {/* Theme lives in the account dropdown once signed in, per AccountMenu. */}
          {!isAuthed && <ThemeSwitcher theme={theme} setTheme={setTheme} />}
          <AccountMenu />
        </nav>

        {/* Mobile menu toggle + floating dropdown */}
        <div ref={menuRef} className={`relative ${tooLong ? "" : "min-[72rem]:hidden"}`}>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label={menuOpen ? t("Close menu") : t("Open menu")}
            aria-expanded={menuOpen}
            className="flex items-center justify-center w-9 h-9 -me-1.5 rounded-md text-ink-secondary hover:text-ink hover:bg-surface transition-colors cursor-pointer"
          >
            <MenuIcon open={menuOpen} />
          </button>

          {menuOpen && (
            <nav
              className="absolute end-0 top-full mt-2 z-50 w-56 rounded-lg border border-edge
                         bg-paper shadow-xl max-h-[calc(100dvh-4rem)] overflow-y-auto animate-menu-in origin-top-right"
            >
              <div className="p-1.5">
                {forYou && (
                  <MobileNavLink
                    href={forYou}
                    label={t("For you")}
                    d={FOR_YOU_ICON}
                    onNavigate={() => setMenuOpen(false)}
                  />
                )}
                {MOBILE_LINKS.map(({ href, label, d, accent }) => (
                  <MobileNavLink
                    key={href}
                    href={href}
                    label={t(label)}
                    d={d}
                    count={counts[href]}
                    accent={accent}
                    active={pathname === localHref(lang, href)}
                    onNavigate={() => setMenuOpen(false)}
                  />
                ))}
              </div>
              <div className="border-t border-edge p-1.5">
                {isAuthed ? (
                  <>
                    <MobileTextLink href="/profile" onNavigate={() => setMenuOpen(false)}>{t("Profile")}</MobileTextLink>
                    <MobileTextLink href="/profile?tab=jobs" onNavigate={() => setMenuOpen(false)}>{t("Jobs")}</MobileTextLink>
                    <MobileTextLink href="/profile?tab=integrations" onNavigate={() => setMenuOpen(false)}>{t("Integrations")}</MobileTextLink>
                  </>
                ) : (
                  <MobileTextLink href="/signin" onNavigate={() => setMenuOpen(false)}>{t("Sign in")}</MobileTextLink>
                )}
              </div>
              <div className="border-t border-edge p-1.5">
                <MobileNotificationsRow onNavigate={() => setMenuOpen(false)} />
                <MobileLanguageRow />
                <MobileThemeRow theme={theme} setTheme={setTheme} />
                {isAuthed && (
                  <button
                    type="button"
                    onClick={() => { setMenuOpen(false); signOut({ callbackUrl: localHref(lang, "/") }); }}
                    className="w-full flex items-center px-3 py-2.5 rounded-md text-sm font-medium
                               text-signal hover:bg-signal-soft transition-colors cursor-pointer"
                  >
                    {t("Sign out")}
                  </button>
                )}
              </div>
            </nav>
          )}
        </div>
      </div>
    </header>
  );
}

function MenuIcon({ open }: { open: boolean }) {
  return (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden>
      {open ? (
        <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
      ) : (
        <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5M3.75 17.25h16.5" />
      )}
    </svg>
  );
}

function GitHubStars() {
  const { t } = useI18n();
  const stars = useGitHubStars();

  return (
    <a
      href={GITHUB_REPO}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t("Open GitHub repository")}
      className="flex items-center rounded-md text-sm font-medium text-ink-secondary hover:text-ink hover:bg-surface transition-colors"
      title={t("Star on GitHub")}
    >
      <span className="text-amber-500 text-md" aria-hidden>★</span>
      <span className="font-mono text-xs tabular-nums inline-block min-w-[1.5em]">{stars !== null ? stars : "—"}</span>
    </a>
  );
}

// Where the sponsor notification lives once it's dismissed.
function SponsorButton() {
  const { t } = useI18n();
  const dismissed = useDismissed();
  if (!dismissed?.has(SPONSOR_ID)) return null;
  return (
    <a
      href={SPONSOR_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t("Sponsor Ashby Jobs on GitHub")}
      title={t("Sponsor on GitHub")}
      className="flex items-center gap-1 h-7 px-2 rounded-md border border-edge text-xs font-medium text-ink-secondary hover:text-ink hover:bg-surface transition-colors animate-menu-in"
    >
      <span className="text-pink-500" aria-hidden>♥</span>
      <span className="hidden sm:inline">{t("Sponsor")}</span>
    </a>
  );
}

function OpenSourceLink() {
  const { t } = useI18n();
  return (
    <Link
      href="/open-source"
      title={t("ats-jobs: the open-source library behind this site")}
      className="hidden sm:flex items-center gap-1 h-7 px-2 rounded-md border border-edge text-xs font-medium whitespace-nowrap text-ink-secondary hover:text-ink hover:bg-surface transition-colors"
    >
      <span className="font-mono text-ink-muted" aria-hidden>{"</>"}</span>
      <span>{t("Open source")}</span>
    </Link>
  );
}

function ThemeSwitcher({ theme, setTheme }: { theme: Theme; setTheme: (t: Theme) => void }) {
  const { t } = useI18n();
  const label = `${t("Theme")}: ${t(THEME_NAME[theme])} → ${t(THEME_NAME[nextTheme(theme)])}`;
  return (
    <button
      type="button"
      onClick={() => setTheme(nextTheme(theme))}
      aria-label={label}
      className="flex items-center justify-center w-7 h-7 ms-1 text-xs font-medium rounded text-ink-muted hover:text-ink hover:bg-surface transition-colors cursor-pointer border-s border-edge"
      title={label}
    >
      <span aria-hidden="true">{THEME_ICON[theme]}</span>
    </button>
  );
}

function MobileTextLink({
  href,
  onNavigate,
  children,
}: {
  href: string;
  onNavigate: () => void;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      // Mostly /profile links — server-rendered per request, so no prefetch.
      prefetch={false}
      onClick={onNavigate}
      className="flex items-center px-3 py-2.5 rounded-md text-sm font-medium
                 text-ink-secondary hover:text-ink hover:bg-surface transition-colors"
    >
      {children}
    </Link>
  );
}

function MobileThemeRow({ theme, setTheme }: { theme: Theme; setTheme: (t: Theme) => void }) {
  const { t } = useI18n();
  const label = `${t("Theme")}: ${t(THEME_NAME[theme])} → ${t(THEME_NAME[nextTheme(theme)])}`;
  return (
    <button
      type="button"
      onClick={() => setTheme(nextTheme(theme))}
      aria-label={label}
      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium
                 text-ink-secondary hover:text-ink hover:bg-surface transition-colors cursor-pointer"
    >
      <span className="w-4.5 h-4.5 shrink-0 flex items-center justify-center text-ink-muted" aria-hidden>
        {THEME_ICON[theme]}
      </span>
      <span className="flex-1 text-start">{t("Theme")}</span>
      <span className="text-xs font-mono text-ink-muted">{t(THEME_NAME[theme])}</span>
    </button>
  );
}

function NavLink({
  href,
  label,
  count,
  accent,
}: {
  href: string;
  label: string;
  count?: number;
  accent?: boolean;
}) {
  const { lang } = useI18n();
  return (
    <Link
      href={href}
      // Viewport prefetch fetched all five header pages on every page view.
      prefetch={false}
      className={`flex items-center gap-1.5 ${lang === "en" ? "px-3" : "px-2"} py-1.5 rounded-md text-sm font-medium whitespace-nowrap transition-colors
        ${accent
          ? "text-signal hover:text-signal/80 hover:bg-signal-soft"
          : "text-ink-secondary hover:text-ink hover:bg-surface"
        }`}
    >
      <span>{label}</span>
      {count !== undefined && count > 0 && (
        <span className="font-mono text-xs text-ink-muted">{count}</span>
      )}
    </Link>
  );
}

function MobileNavLink({
  href,
  label,
  d,
  count,
  accent,
  active,
  onNavigate,
}: {
  href: string;
  label: string;
  d: string;
  count?: number;
  accent?: boolean;
  active?: boolean;
  onNavigate: () => void;
}) {
  return (
    <Link
      href={href}
      prefetch={false}
      onClick={onNavigate}
      className={`flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors
        ${accent
          ? "text-signal hover:bg-signal-soft"
          : active
            ? "bg-surface text-ink"
            : "text-ink-secondary hover:text-ink hover:bg-surface"
        }`}
    >
      <svg className={`w-4.5 h-4.5 shrink-0 ${accent ? "" : "text-ink-muted"}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d={d} />
      </svg>
      <span className="flex-1">{label}</span>
      {count !== undefined && count > 0 && (
        <span className="font-mono text-xs text-ink-muted">{count}</span>
      )}
    </Link>
  );
}
