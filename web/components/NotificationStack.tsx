"use client";

import Link from "./LocalLink";
import { usePathname } from "next/navigation";
import { useRef, useState } from "react";
import { NOTIFICATIONS, visibleNotifications, type AppNotification } from "@/lib/changelog";
import { useI18n } from "@/components/I18n";
import SurveyCard, { useSurveyOpen } from "@/components/SurveyCard";
import SupportCard, { useSupportDue } from "@/components/SupportCard";
import { englishPath, localeOf } from "@/lib/i18n";
import PartnerCard from "@/components/PartnerCard";
import { dismissNotifications, useDismissed } from "@/lib/notification-store";
import { partnerDismissId, partnerLive } from "@/lib/partner";
import { useCloseOnOutside } from "@/lib/useCloseOnOutside";

const ACTION = "text-xs font-medium text-signal hover:text-signal/80 transition-colors";
const BUTTON = "text-xs text-ink-muted hover:text-ink transition-colors cursor-pointer";

// Bottom-right stack: the top card is live and up to two more peek out above
// it. Dismissing the top card brings the next one forward. The sponsor card,
// once dismissed, reappears as the header's Sponsor button. z-40 keeps it under
// the header (z-50) and its open menus.
export default function NotificationStack() {
  const { t } = useI18n();
  const dismissed = useDismissed();
  const [surveyOpen, closeSurvey] = useSurveyOpen();
  const [supportDue, closeSupport] = useSupportDue();
  const path = englishPath(usePathname());
  // On a phone the card would cover the feedback form it links to.
  if (!dismissed || path === "/feedback" || path === "/insights" || path === "/contact") return null;
  const items = visibleNotifications(dismissed);
  const partner = partnerLive() && !dismissed.has(partnerDismissId());
  if (items.length === 0 && !surveyOpen && !supportDue && !partner) return null;

  // A live partner card is pinned on top; under it, when due, the support card and then
  // the survey sit on top of the rest. The cards behind wait.
  const due = [partner, supportDue, surveyOpen].filter(Boolean).length;
  const top = due ? null : items[0];
  const rest = top ? items.slice(1) : items;
  const behind = rest.length + Math.max(due - 1, 0);
  const dismissTop = () => top && dismissNotifications([top.id]);
  const dismissAll = () => dismissNotifications(items.map((n) => n.id));

  return (
    <>
    {/* Room to scroll the end of the page clear of the card: it covered the feed's Prev and Next. */}
    <div aria-hidden className="h-72" />
    <section id="notifications" aria-label={t("Notifications")} className="fixed bottom-4 end-4 z-40 w-80 max-w-[calc(100vw-2rem)]">
      <div className="relative isolate">
        {Array.from({ length: Math.min(behind, 2) }, (_, i) => (
          <div
            key={i}
            aria-hidden
            className="absolute inset-0 -z-10 origin-top rounded-lg border border-edge bg-paper shadow-md transition-transform duration-300"
            style={{ transform: `translateY(${-(i + 1) * 8}px) scale(${1 - (i + 1) * 0.05})` }}
          />
        ))}
        {partner ? (
          <div className="animate-menu-in">
            <PartnerCard onDismiss={() => dismissNotifications([partnerDismissId()])} />
          </div>
        ) : supportDue ? (
          <SupportCard onClose={closeSupport} />
        ) : !top ? (
          <SurveyCard onClose={closeSurvey} />
        ) : (
        <div key={top.id} className="rounded-lg border border-edge bg-paper shadow-xl p-4 animate-menu-in">
          <div className="flex items-center justify-between gap-2 mb-1">
            <p className="text-[10px] font-mono uppercase tracking-wider text-signal"><Kicker of={top} /></p>
            {items.length > 1 && <p className="text-[10px] font-mono text-ink-muted">{t("{position} of {total}", { position: 1, total: items.length })}</p>}
          </div>
          <p className="text-sm font-semibold text-ink mb-1">{t(top.title)}</p>
          <p className="text-xs text-ink-secondary mb-3">{t(top.description)}</p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <ActionLink action={top.action} onClick={dismissTop} />
            <button type="button" onClick={dismissTop} className={BUTTON}>
              {t("Dismiss")}
            </button>
            {items.length > 1 && (
              <button type="button" onClick={dismissAll} className={`${BUTTON} ms-auto`}>
                {t("Dismiss all")}
              </button>
            )}
          </div>
        </div>
        )}
      </div>
    </section>
    </>
  );
}

function Kicker({ of: { kicker, date } }: { of: AppNotification }) {
  const { lang, t } = useI18n();
  return <>{t(kicker)}{date && ` · ${new Date(date).toLocaleDateString(localeOf(lang), { month: "short", day: "numeric", timeZone: "UTC" })}`}</>;
}

function ActionLink({ action, onClick }: { action: AppNotification["action"]; onClick?: () => void }) {
  const { t } = useI18n();
  return action.external ? (
    <a href={action.href} target="_blank" rel="noopener noreferrer" onClick={onClick} className={ACTION}>
      {t(action.label)}
    </a>
  ) : (
    <Link href={action.href} onClick={onClick} className={ACTION}>
      {t(action.label)}
    </Link>
  );
}

// The header bell, beside the theme toggle: every dismissed notification
// stays here for good, so it can be read again or its link followed later.
export function NotificationBell() {
  const { t } = useI18n();
  const dismissed = useDismissed();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useCloseOnOutside(ref, open, setOpen);
  if (!dismissed) return null;
  const docked = NOTIFICATIONS.filter((n) => dismissed.has(n.id));
  const count = docked.length + (partnerLive() ? 1 : 0);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`${t("Notifications")} (${count})`}
        aria-expanded={open}
        title={t("Notifications")}
        className="relative flex items-center justify-center w-7 h-7 ms-1 rounded text-ink-muted hover:text-ink hover:bg-surface transition-colors cursor-pointer"
      >
        <BellIcon />
        {count > 0 && (
          <span className="absolute -top-0.5 -end-0.5 min-w-3.5 h-3.5 px-0.5 rounded-full bg-signal text-paper text-[9px] font-mono leading-3.5 text-center">
            {count}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute end-0 top-full mt-2 z-50 w-80 max-h-[60vh] overflow-y-auto rounded-lg border border-edge bg-paper shadow-xl divide-y divide-edge animate-menu-in origin-top-right rtl:origin-top-left">
          <DockedList docked={docked} onNavigate={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}

// The same list in the mobile menu, where it expands in place.
export function MobileNotificationsRow({ onNavigate }: { onNavigate: () => void }) {
  const { t } = useI18n();
  const dismissed = useDismissed();
  if (!dismissed) return null;
  const docked = NOTIFICATIONS.filter((n) => dismissed.has(n.id));
  return (
    <details>
      <summary
        className="list-none [&::-webkit-details-marker]:hidden flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium
                   text-ink-secondary hover:text-ink hover:bg-surface transition-colors cursor-pointer"
      >
        <span className="w-4.5 h-4.5 shrink-0 flex items-center justify-center text-ink-muted">
          <BellIcon />
        </span>
        <span className="flex-1 text-start">{t("Notifications")}</span>
        <span className="text-xs font-mono text-ink-muted">{docked.length + (partnerLive() ? 1 : 0)}</span>
      </summary>
      <div className="divide-y divide-edge">
        <DockedList docked={docked} onNavigate={onNavigate} />
      </div>
    </details>
  );
}

function BellIcon() {
  return (
    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M14.857 17.082a23.848 23.848 0 0 0 5.454-1.31A8.967 8.967 0 0 1 18 9.75V9A6 6 0 0 0 6 9v.75a8.967 8.967 0 0 1-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 0 1-5.714 0m5.714 0a3 3 0 1 1-5.714 0" />
    </svg>
  );
}

// A live partner card stays pinned on top here too, dismissed or not.
function DockedList({ docked, onNavigate }: { docked: AppNotification[]; onNavigate: () => void }) {
  const { t } = useI18n();
  const partner = partnerLive() && (
    <div key="partner" className="p-2">
      <PartnerCard onNavigate={onNavigate} />
    </div>
  );
  if (docked.length === 0)
    return partner || <p className="p-4 text-xs text-ink-muted">{t("Notifications you dismiss show up here.")}</p>;
  return [partner, ...docked.map((n) => (
    <div key={n.id} className="p-4">
      <p className="text-[10px] font-mono uppercase tracking-wider text-signal mb-1"><Kicker of={n} /></p>
      <p className="text-sm font-semibold text-ink mb-1">{t(n.title)}</p>
      <p className="text-xs text-ink-secondary mb-2">{t(n.description)}</p>
      <ActionLink action={n.action} onClick={onNavigate} />
    </div>
  ))];
}
