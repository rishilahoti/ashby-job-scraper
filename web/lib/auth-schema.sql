-- Auth.js (@auth/pg-adapter) tables, from
-- https://authjs.dev/getting-started/adapters/pg minus sessions and
-- verification_token: JWT sessions and no Email provider never touch them.
-- Run once against the app DB; safe to re-run (IF NOT EXISTS everywhere).

CREATE TABLE IF NOT EXISTS users
(
  id SERIAL,
  name VARCHAR(255),
  email VARCHAR(255),
  "emailVerified" TIMESTAMPTZ,
  image TEXT,
  -- Tracks what set the current `image`, so a later-connected OAuth provider
  -- never silently overwrites an avatar that's already "locked in" — see
  -- events.linkAccount / events.createUser in web/auth.ts.
  avatar_source TEXT,
  role VARCHAR(255),

  PRIMARY KEY (id),
  UNIQUE (email)
);

CREATE TABLE IF NOT EXISTS accounts
(
  id SERIAL,
  "userId" INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type VARCHAR(255) NOT NULL,
  provider VARCHAR(255) NOT NULL,
  "providerAccountId" VARCHAR(255) NOT NULL,
  refresh_token TEXT,
  access_token TEXT,
  expires_at BIGINT,
  id_token TEXT,
  scope TEXT,
  session_state TEXT,
  token_type TEXT,

  PRIMARY KEY (id),
  UNIQUE (provider, "providerAccountId")
);

-- Custom Email-OTP flow (Auth.js's stock Email provider sends magic links, not
-- numeric codes — this app-specific table backs a Credentials provider instead).
CREATE TABLE IF NOT EXISTS email_otp_codes
(
  id SERIAL PRIMARY KEY,
  email VARCHAR(255) NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Partial index matching the actual lookup in verifyCode() (unconsumed codes
-- for an email, most recent first) — a plain email-only index would still
-- need to scan every historical row for that address.
CREATE INDEX IF NOT EXISTS idx_email_otp_codes_active
  ON email_otp_codes (email, created_at DESC)
  WHERE consumed_at IS NULL;

-- Server-side applied/ignored status, keyed by user — replaces localStorage-only
-- StatusProvider for signed-in users so status syncs across devices.
CREATE TABLE IF NOT EXISTS user_job_status
(
  id SERIAL PRIMARY KEY,
  "userId" INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  job_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('applied', 'ignored')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE ("userId", job_id)
);

-- Generic fixed-window rate limiter (web/lib/rate-limit.ts) — one counter row
-- per bucket (e.g. "otp-request-ip", "add-company-ip"), key (e.g. an IP) and
-- window, incremented atomically. Day-old windows are opportunistically
-- deleted on every call, same as email_otp_codes above.
CREATE TABLE IF NOT EXISTS rate_limit_counters
(
  bucket TEXT NOT NULL,
  key TEXT NOT NULL,
  window_start TIMESTAMPTZ NOT NULL,
  hits INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (bucket, key, window_start)
);

CREATE INDEX IF NOT EXISTS idx_rate_limit_counters_window ON rate_limit_counters (window_start);

-- "Would you pay up to $3/month?" survey (web/app/api/survey/route.ts): 1-5
-- score per row, the prompt stops once 100 rows exist. One answer per browser
-- (`device`, a random cookie id) and per account (`user_id`, set when signed in).
CREATE TABLE IF NOT EXISTS survey_responses
(
  id SERIAL PRIMARY KEY,
  device TEXT NOT NULL UNIQUE,
  user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  score SMALLINT NOT NULL CHECK (score BETWEEN 1 AND 5),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- /feedback form (web/app/api/feedback/route.ts). email is the account's when
-- signed in, otherwise whatever the sender typed, if anything.
CREATE TABLE IF NOT EXISTS feedback
(
  id SERIAL PRIMARY KEY,
  email TEXT,
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
