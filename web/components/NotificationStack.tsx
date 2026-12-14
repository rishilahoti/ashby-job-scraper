"use client";

import Link from "next/link";
import { NOTIFICATIONS, visibleNotifications, type AppNotification } from "@/lib/changelog";
import SurveyCard, { useSurveyOpen } from "@/components/SurveyCard";
import { dismissNotifications, useDismissed } from "@/lib/notification-store";

const ACTION = "text-xs font-medium text-signal hover:text-signal/80 transition-colors";
const BUTTON = "text-xs text-ink-muted hover:text-ink transition-colors cursor-pointer";

// Bottom-right stack: the top card is live and up to two more peek out above
// it. Dismissing the top card brings the next one forward. The sponsor card,
// once dismissed, reappears as the header's Sponsor button.
export default function NotificationStack() {
  const dismissed = useDismissed();
  const [surveyOpen, closeSurvey] = useSurveyOpen();
  if (!dismissed) return null;
  const items = visibleNotifications(dismissed);
  if (items.length === 0 && !surveyOpen) return <Dock dismissed={dismissed} />;

  // The survey, when due, sits on top of the stack; the cards behind it wait.
  const top = surveyOpen ? null : items[0];
  const rest = surveyOpen ? items : items.slice(1);
  const dismissTop = () => top && dismissNotifications([top.id]);
  const dismissAll = () => dismissNotifications(items.map((n) => n.id));

  return (
    <section aria-label="Notifications" className="fixed bottom-4 right-4 z-50 w-80 max-w-[calc(100vw-2rem)]">
      <div className="relative isolate">
        {rest.slice(0, 2).map((n, i) => (
          <div
            key={n.id}
            aria-hidden
            className="absolute inset-0 -z-10 origin-top rounded-lg border border-edge bg-paper shadow-md transition-transform duration-300"
            style={{ transform: `translateY(${-(i + 1) * 8}px) scale(${1 - (i + 1) * 0.05})` }}
          />
        ))}
        {!top ? (
          <SurveyCard onClose={closeSurvey} />
        ) : (
        <div key={top.id} className="rounded-lg border border-edge bg-paper shadow-xl p-4 animate-menu-in">
          <div className="flex items-center justify-between gap-2 mb-1">
            <p className="text-[10px] font-mono uppercase tracking-wider text-signal">{top.kicker}</p>
            {items.length > 1 && <p className="text-[10px] font-mono text-ink-muted">1 of {items.length}</p>}
          </div>
          <p className="text-sm font-semibold text-ink mb-1">{top.title}</p>
          <p className="text-xs text-ink-secondary mb-3">{top.description}</p>
          <div className="flex items-center gap-3">
            <ActionLink action={top.action} onClick={dismissTop} />
            <button type="button" onClick={dismissTop} className={BUTTON}>
              Dismiss
            </button>
            {items.length > 1 && (
              <button type="button" onClick={dismissAll} className={`${BUTTON} ml-auto`}>
                Dismiss all
              </button>
            )}
          </div>
        </div>
        )}
      </div>
    </section>
  );
}

function ActionLink({ action, onClick }: { action: AppNotification["action"]; onClick?: () => void }) {
  return action.external ? (
    <a href={action.href} target="_blank" rel="noopener noreferrer" onClick={onClick} className={ACTION}>
      {action.label}
    </a>
  ) : (
    <Link href={action.href} onClick={onClick} className={ACTION}>
      {action.label}
    </Link>
  );
}

// Once the stack is empty, dismissed cards wait behind a bell in the same
// corner. A native <details>, so it opens and closes without any state.
// Clearing stores "cleared:<id>" in the same dismissed set, which nothing
// else matches, so the bell goes away until a newer card is dismissed.
function Dock({ dismissed }: { dismissed: Set<string> }) {
  const docked = NOTIFICATIONS.filter((n) => dismissed.has(n.id) && !dismissed.has(`cleared:${n.id}`));
  if (docked.length === 0) return null;
  const clear = () => dismissNotifications(docked.map((n) => `cleared:${n.id}`));
  return (
    <details className="fixed bottom-4 right-4 z-50">
      <summary
        aria-label={`Dismissed notifications (${docked.length})`}
        className="list-none [&::-webkit-details-marker]:hidden flex items-center gap-1.5 rounded-full border border-edge bg-paper shadow-md px-3 py-1.5 text-xs font-mono text-ink-muted hover:text-ink transition-colors cursor-pointer"
      >
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M14.857 17.082a23.848 23.848 0 0 0 5.454-1.31A8.967 8.967 0 0 1 18 9.75V9A6 6 0 0 0 6 9v.75a8.967 8.967 0 0 1-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 0 1-5.714 0m5.714 0a3 3 0 1 1-5.714 0" />
        </svg>
        {docked.length}
      </summary>
      <div className="absolute bottom-full right-0 mb-2 w-80 max-w-[calc(100vw-2rem)] max-h-[60vh] overflow-y-auto rounded-lg border border-edge bg-paper shadow-xl divide-y divide-edge animate-menu-in">
        <div className="flex items-center justify-between px-4 py-2">
          <p className="text-[10px] font-mono uppercase tracking-wider text-ink-muted">Dismissed</p>
          <button type="button" onClick={clear} className={BUTTON}>
            Clear
          </button>
        </div>
        {docked.map((n) => (
          <div key={n.id} className="p-4">
            <p className="text-[10px] font-mono uppercase tracking-wider text-signal mb-1">{n.kicker}</p>
            <p className="text-sm font-semibold text-ink mb-1">{n.title}</p>
            <p className="text-xs text-ink-secondary mb-2">{n.description}</p>
            <ActionLink action={n.action} />
          </div>
        ))}
      </div>
    </details>
  );
}
