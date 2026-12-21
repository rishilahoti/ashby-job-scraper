[![Apply to jobs in seconds with Zapply](apply-faster-banner.png)](https://app.zapply.jobs/onboarding/?ref=github-cta-rishilahoti)

<p align="right"><sub>Sponsored by Zapply</sub></p>

# Ashby Jobs

A production-grade system that scrapes public job listings from 15 sources (Ashby, Greenhouse, Lever, Workday, SmartRecruiters, Y Combinator, Wellfound and more) — 850K+ open jobs from 23,000+ companies, live at [jobs.whatrunsindia.com](https://jobs.whatrunsindia.com) — persists them in PostgreSQL, tracks changes over time, and surfaces actionable opportunities through a Next.js frontend with intelligent scoring.

## Features

- **Multi-ATS** — Ashby, Greenhouse, Lever, Workday, SmartRecruiters, Workable, Recruitee, Teamtailor, Pinpoint, Keka, Rippling, Personio, Breezy, Y Combinator and Wellfound in one feed, via per-source fetch/normalize adapters
- **Self-growing registry** — Daily crawl-based discovery (Common Crawl CDX API) finds new company boards on every source except Lever, verifies each against the live API, and adds it automatically — no manual JSON editing required
- **Self-Service Company Addition** — Paste a job board URL from any of the 15 sources in the frontend to add and scrape a new company in real time
- **Automated Scraping** — Runs its own cron (default daily) inside the scraper container (no external scheduler needed)
- **Change Detection** — Tracks new, updated, and removed postings via content hashing
- **Intelligent Scoring** — Ranks jobs by keyword relevance, location, remote preference, department, and freshness
- **Self-hosted Database** — Postgres next to the web app on the Oracle server (see [Deployment](#deployment)), with no public port: the scraper and GitHub Actions reach it through a Cloudflare Tunnel with an Access service token
- **Web Frontend** — Next.js 16 App Router (a container on an Oracle server, behind Cloudflare) with filtering, pagination, and per-browser apply/ignore tracking (localStorage)
- **Stealth-Aware** — Jittered scheduling, randomized delays, browser-like headers
- **Reports** — CLI summaries and daily Markdown reports with apply links

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│ Docker Compose (self-hosted VM)                              │
│                                                               │
│  scraper container ─→ Scheduler ─→ Registry + DB ─→ Fetch ─→ │
│  Normalize ─→ PgSQL   (one adapter per ATS source)            │
│                              │                                │
│                       Diff Engine                             │
│                              │                                │
│                   Intelligence ─→ Notifications               │
│                                                               │
│  db container ─→ cloudflared access tcp (forwards db:5432)    │
└──────────────────────────────┬───────────────────────────────┘
                               │  (Cloudflare Tunnel, Access service token)
┌──────────────────────────────┴───────────────────────────────┐
│ Frontend + database (Oracle server, behind Cloudflare)         │
│ db container ─→ Postgres 17, no published port                 │
│                                                                │
│ Server Components ─→ PostgreSQL queries ─→ Scored job feed    │
│ /add page ─→ POST /api/companies ─→ Live scrape + insert      │
│   (source selector: any of the 15 sources)                     │
│ Status tracking ─→ localStorage (per-browser, not DB)         │
└─────────────────────────────────────────────────────────────┘
```

## Deployment

The frontend, the database and the scraper share one server:

- **Frontend** — https://jobs.whatrunsindia.com. A Next.js standalone container on an Oracle ARM server, reached through a Cloudflare Tunnel (no open ports); Cloudflare provides DNS, edge caching and the firewall. `.github/workflows/deploy-web.yml` builds the arm64 image (`web/Dockerfile`) on every push to `main`, scans it, pushes it to GHCR, and ssh-es to the server with a key that can only run `deploy/web/deploy.sh` (pull, restart, roll back if the new image isn't healthy). Server layout, the compose file and the settings it expects are in `deploy/web/`. The old Vercel address only redirects (308) to the new one.
- **Database** — Postgres 17 runs on the same Oracle ARM server as the frontend (`db` in `deploy/web/docker-compose.yml`), with no published port. The web app reaches it on the compose network; everything else comes in through the Cloudflare Tunnel at `db.whatrunsindia.com`, which only lets through the Access service token `jobs-db` (`cloudflared access tcp` on the client side). Nightly backups: `deploy/db/backup.sh`.
- **Scraper** — `scraper` in `deploy/web/docker-compose.yml` (capped at one core and 2 GB) runs `node index.js start`, which scrapes immediately on boot then follows `CRON_SCHEDULE` (21:00 UTC daily, so the digest is ready long before the 09:00 IST LinkedIn post). `.github/workflows/build-images.yml` builds the arm64 image and pushes it to GHCR on every push to `main`; this server crontab line picks it up within 15 minutes, recreating the container only when the image changed:
  `*/15 * * * * cd ~/ashby-web && docker compose pull -q scraper && docker compose up -d scraper >/dev/null 2>&1 && docker image prune -f >/dev/null`
- **Re-scoring before a web deploy:** `docker compose exec scraper node index.js migrate` sets up the schema and re-scores jobs if the rules changed, so new columns are filled before the site reads them. The nightly run does the same on its own.

SSL note: the tunnel encrypts database traffic, so the database runs without SSL. `src/store/db.js` and `web/lib/db.ts` still turn SSL on (without CA verification) when a connection string includes `sslmode=require`.

## Quick Start

### Backend (Scraper)

```bash
# Install dependencies
npm install

# Configure environment (set DATABASE_URL)
cp .env.example .env

# Run a single scrape cycle
node index.js run

# Start the scheduled scraper
node index.js start
```

### Frontend (Web UI)

```bash
cd web
npm install

# Configure environment
echo "DATABASE_URL=your_postgres_connection_string" > .env.local

# Start the dev server
npx next dev -p 3000
```

## Adding Companies

### Automatically (every source except Lever)

The `discover` command scans Common Crawl's free CDX index for each ATS's hosted job-board domain (Y Combinator reads its own company list instead), verifies every candidate slug against the live posting API, and adds confirmed-active companies straight to the database:

```bash
node index.js discover --source ashby
node index.js discover --source greenhouse
node index.js discover --source ashby --dry-run   # preview without writing
```

Runs daily via `.github/workflows/discover.yml`: Y Combinator every day, each other source once a week. Lever isn't included here — it blocks Common Crawl's bot in its own `robots.txt`, so there's no free crawl index to query for it; new Lever companies currently need a manual `site:jobs.lever.co` search-engine query and a CLI `add`.

### Via the Web UI

Navigate to `/add` in the frontend. Pick a source, then paste a job board URL (e.g. `https://jobs.ashbyhq.com/stripe`) or just the slug (`stripe`). The system validates the board against that platform's API, scrapes all open positions, and adds them to the database in real time. Future cron runs pick up the new company automatically.

### Via the CLI

```bash
node index.js add <slug> -n "Company Name" -s <source>   # any of the 15 sources; defaults to ashby
node index.js run   # scrape immediately
```

## Commands

| Command | Description |
|---|---|
| `node index.js run` | Run a single scrape cycle across all due companies |
| `node index.js start` | Start the cron-based scheduler |
| `node index.js report` | Generate a Markdown report from existing data |
| `node index.js migrate` | Set up the schema and re-score jobs if the rules changed |
| `node index.js add <slug> [-s source]` | Add a company to the source registry (any of the 15 sources) |
| `node index.js discover -s <source> [--dry-run]` | Find new companies for a source (all but Lever) and verify+add them |

## Configuration

Copy `.env.example` to `.env` and set:

- `DATABASE_URL` — PostgreSQL connection string
- `CRON_SCHEDULE` — Cron expression for scrape frequency (default: daily, 00:00 UTC)
- `MIN_RELEVANCE_SCORE` — Minimum score threshold for surfaced jobs
- `LOG_LEVEL` — Logging verbosity (debug/info/warn/error)

Intelligence rules (keyword weights, preferred locations, etc.) are in `src/config/rules.json`.

## Tech Stack

| Layer | Technology |
|---|---|
| Backend runtime | Node.js (CommonJS), Docker Compose |
| Database | PostgreSQL 17, self-hosted, SSL, multi-URL failover |
| HTTP client | Axios with exponential backoff |
| Scheduling | node-cron with jitter, runs in-container |
| Discovery | Common Crawl CDX API (free, no key) |
| Frontend | Next.js 16 (App Router), TypeScript, Tailwind CSS — Docker on Oracle, behind Cloudflare |
| CLI | Commander with chalk output |

## Project Structure

```
├── index.js                CLI entry point (run, start, report, add, discover)
├── Dockerfile               Scraper image (built by build-images.yml → GHCR)
├── .github/workflows/
│   ├── build-images.yml    Builds + pushes the scraper image to GHCR (on push to main)
│   └── discover.yml        Scheduled discovery for every source but Lever (daily)
├── src/
│   ├── config/             Environment + rules.json + per-source fetch config
│   ├── scheduler/          Cron + pipeline orchestration
│   ├── sources/            Company registry (registry.json + DB, slug+source)
│   ├── fetch/              Axios client, per-source URL/response handling
│   ├── normalize/          Per-ATS adapters (ashby/lever/greenhouse) → shared schema
│   │   └── adapters/
│   ├── discovery/          Common Crawl candidate discovery + live verification
│   ├── store/              PostgreSQL persistence (async pg, multi-DB failover)
│   ├── diff/               Change detection (NEW/UPDATED/REMOVED)
│   ├── intelligence/       Multi-signal scoring engine
│   ├── notify/             CLI output + Markdown reports
│   └── utils/              Logger, hash, delay helpers
├── web/
│   ├── app/                Next.js pages (feed, detail, applied, ignored, add)
│   │   └── api/companies/  POST to add + scrape (any source)
│   ├── components/         UI components (filters, job list, add company form, source tag)
│   └── lib/                Database queries (multi-DB failover), scoring, types, localStorage status
├── reports/                Generated Markdown reports
└── md/INTERVIEW_GUIDE.md   End-to-end project walkthrough
```

## Data

Place names for the location filter come from [GeoNames](https://www.geonames.org) (CC BY 4.0), built into `src/normalize/places-data.json.gz` by `scripts/build-places-data.js`.
