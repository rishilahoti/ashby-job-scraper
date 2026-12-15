import { isEmail } from "./email.ts";

export const MAX_FEEDBACK_CHARS = 2000;

// Checks a feedback form body; the email is optional, but a wrong one is an
// error: dropping it silently would leave the sender waiting for a reply.
export function parseFeedback(body: unknown): { message: string; email: string | null } | { error: string } {
  const { message: rawMessage, email: rawEmail } = (body ?? {}) as { message?: unknown; email?: unknown };
  // Postgres text can't hold NUL characters.
  const message = typeof rawMessage === "string" ? rawMessage.replaceAll("\0", "").trim() : "";
  if (!message) return { error: "Write a message first." };
  if (message.length > MAX_FEEDBACK_CHARS) return { error: `Keep it under ${MAX_FEEDBACK_CHARS} characters.` };
  const email = typeof rawEmail === "string" ? rawEmail.replaceAll("\0", "").trim() : "";
  if (email && !isEmail(email)) return { error: "Enter a valid email address, or leave it empty." };
  return { message, email: email || null };
}
