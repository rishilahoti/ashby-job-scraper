// The digest's SMTP connection (same EMAIL_SERVER_* env vars).
import { smtpTransport } from "../../src/utils/smtp.js";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://ashbyhq-scraper.vercel.app";

// Throws on failure; callers that must not fail catch it themselves.
async function send(to: string, message: { subject: string; text: string; html?: string }): Promise<void> {
  const transport = smtpTransport();
  if (!transport) {
    throw new Error("Email is not configured — set EMAIL_SERVER_HOST, EMAIL_SERVER_USER, and EMAIL_SERVER_PASSWORD.");
  }
  const from = process.env.EMAIL_FROM || process.env.EMAIL_SERVER_USER;
  await transport.sendMail({ from: `Ashby Jobs <${from}>`, to, ...message });
}

export async function sendOtpEmail(to: string, code: string): Promise<void> {
  if (!process.env.EMAIL_SERVER_HOST && process.env.NODE_ENV !== "production") {
    // No SMTP configured locally — print the code instead of failing, so sign-in is testable without a real inbox.
    console.log(`[dev] OTP code for ${to}: ${code}`);
    return;
  }
  await send(to, {
    subject: `${code} is your Ashby Jobs sign-in code`,
    text: `Your sign-in code is ${code}. It expires in 10 minutes. If you didn't request this, you can ignore this email.`,
    html: `<p>Your sign-in code is <strong style="font-size:20px;letter-spacing:2px">${code}</strong>.</p><p>It expires in 10 minutes. If you didn't request this, you can ignore this email.</p>`,
  });
}

// Pure content builder — kept separate from the network call so it's
// testable without a real SMTP connection.
export function buildWelcomeEmail(name: string | null): { subject: string; text: string; html: string } {
  const greeting = name ? `Hi ${name}` : "Hi there";
  const subject = "Welcome to Ashby Jobs";
  const text = `${greeting},\n\nThanks for signing up for Ashby Jobs. You can now track applied and ignored jobs across every device.\n\nStart browsing: ${SITE_URL}\n\nSee what else is new: ${SITE_URL}/changelog`;
  const html = `
    <div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:480px;margin:0 auto">
      <h1 style="font-size:20px;color:#0C0A09;margin-bottom:4px">Welcome to Ashby Jobs 👋</h1>
      <p style="font-size:14px;color:#57534E;line-height:1.6">${greeting},</p>
      <p style="font-size:14px;color:#57534E;line-height:1.6">
        Thanks for signing up. Your account now syncs applied and ignored jobs across every device you sign in on.
      </p>
      <p style="margin:24px 0">
        <a href="${SITE_URL}" style="background:#473bce;color:#fff;padding:10px 20px;border-radius:8px;text-decoration:none;font-size:14px;font-weight:600">Browse jobs →</a>
      </p>
      <p style="font-size:12px;color:#A8A29E">
        Curious what's new? Check the <a href="${SITE_URL}/changelog" style="color:#473bce">changelog</a>.
      </p>
    </div>`;
  return { subject, text, html };
}

export async function sendWelcomeEmail(to: string, name: string | null): Promise<void> {
  try {
    await send(to, buildWelcomeEmail(name));
  } catch (err) {
    // Never let a mail-delivery failure (or missing SMTP config, e.g. in
    // local dev) break sign-up — this is a best-effort notification.
    console.error("sendWelcomeEmail failed", err);
  }
}

// Best effort: a mail problem never fails the request that triggered it.
// Plain text only: the text can hold what visitors typed, which must not become HTML.
async function notifyAdmin(subject: string, text: string): Promise<void> {
  try {
    await send(process.env.SIGNUP_NOTIFY_EMAIL || "rishilahoti99@gmail.com", { subject, text });
  } catch (err) {
    console.error(`Admin notification "${subject}" failed`, err);
  }
}

export const notifyAdminOfSurveyResponse = (score: number, total: number, email: string | null) =>
  notifyAdmin(`Survey: ${score}/5`, `${email ?? "Someone not signed in"} answered the pay survey: ${score}/5 (response ${total} of 100).`);

export const notifyAdminOfFeedback = (message: string, email: string | null) =>
  notifyAdmin(`Feedback from ${email ?? "someone not signed in"}`, message);

export const notifyAdminOfNewSignup = (email: string) =>
  notifyAdmin(`New signup: ${email}`, `${email} just signed up for Ashby Jobs.`);
