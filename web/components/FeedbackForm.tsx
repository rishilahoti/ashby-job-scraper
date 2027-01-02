"use client";

import { useState, type FormEvent } from "react";
import { useSession } from "next-auth/react";
import { useI18n } from "./I18n";
import { FEEDBACK_ID } from "@/lib/changelog";
import { MAX_FEEDBACK_CHARS } from "@/lib/feedback";
import { dismissNotifications } from "@/lib/notification-store";

const LABEL = "block text-xs font-medium text-ink-secondary mb-1.5";
const FIELD = `w-full px-3 text-sm bg-surface border border-edge rounded-md placeholder:text-ink-muted
  focus:outline-none focus:border-edge-strong focus:ring-1 focus:ring-edge-strong transition-colors`;

export default function FeedbackForm() {
  const { t } = useI18n();
  // Null when not signed in, and for accounts without an address.
  const accountEmail = useSession().data?.user?.email;
  const [message, setMessage] = useState("");
  const [typedEmail, setTypedEmail] = useState("");
  const [phase, setPhase] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState("");
  const email = accountEmail ?? typedEmail;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (phase === "sending") return;
    setPhase("sending");
    setError("");
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, email }),
      });
      if (!res.ok) {
        // A proxy's error page isn't JSON.
        const data = await res.json().catch(() => null);
        setError(t(data?.error ?? "Something went wrong. Try again."));
        setPhase("idle");
        return;
      }
      dismissNotifications([FEEDBACK_ID]);
      setMessage("");
      setPhase("sent");
    } catch {
      setError(t("Network error. Try again."));
      setPhase("idle");
    }
  }

  return (
    <div className="max-w-xl mx-auto">
      <h1 className="font-display text-xl font-bold tracking-tight mb-1">{t("Feedback")}</h1>
      <p className="text-sm text-ink-secondary leading-relaxed mb-8">{t("What should we add next, and what would you change? Every message gets read.")}</p>

      <form onSubmit={submit} className="space-y-4">
        <div>
          <label htmlFor="feedback-message" className={LABEL}>{t("Your feedback")}</label>
          <textarea
            id="feedback-message"
            required
            rows={6}
            maxLength={MAX_FEEDBACK_CHARS}
            value={message}
            readOnly={phase === "sending"}
            onChange={(e) => {
              setMessage(e.target.value);
              setPhase("idle");
            }}
            placeholder={t("I wish it could...")}
            className={`${FIELD} py-2`}
          />
        </div>
        <div>
          <label htmlFor="feedback-email" className={LABEL}>
            {accountEmail ? t("Email (from your account)") : t("Email (optional, if you'd like a reply)")}
          </label>
          <input
            id="feedback-email"
            type="email"
            maxLength={254}
            value={email}
            readOnly={!!accountEmail || phase === "sending"}
            onChange={(e) => setTypedEmail(e.target.value)}
            placeholder="you@example.com"
            autoComplete="email"
            className={`${FIELD} h-10 read-only:text-ink-secondary`}
          />
        </div>
        <button
          type="submit"
          disabled={!message.trim() || phase === "sending"}
          className="h-9 px-5 rounded-md text-sm font-medium bg-ink text-paper hover:bg-ink/90
                     disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
        >
          {phase === "sending" ? t("Sending...") : t("Send feedback")}
        </button>
        <p role="status" className="text-sm text-positive">{phase === "sent" && t("Thanks, we got it.")}</p>
        {error && <p role="alert" className="text-sm text-signal">{error}</p>}
      </form>
    </div>
  );
}
