import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { query } from "@/lib/db";
import { parseFeedback } from "@/lib/feedback";
import { notifyAdminOfFeedback } from "@/lib/mailer";
import { getClientIp, isRateLimited } from "@/lib/rate-limit";
import { readJson } from "@/lib/read-json";

export async function POST(request: NextRequest) {
  try {
    if (await isRateLimited("feedback-ip", getClientIp(request), 10, 60)) {
      return NextResponse.json({ error: "Too many requests. Try again later." }, { status: 429 });
    }
    const [body, error] = await readJson<unknown>(request);
    if (error) return error;
    const feedback = parseFeedback(body);
    if ("error" in feedback) return NextResponse.json(feedback, { status: 400 });

    // The account's address wins over whatever the form sent; the form's is
    // used when not signed in, or when the session ended while typing.
    const email = (await auth())?.user?.email ?? feedback.email;
    await query(`INSERT INTO feedback (email, message) VALUES ($1, $2)`, [email, feedback.message]);
    void notifyAdminOfFeedback(feedback.message, email);
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }
}
