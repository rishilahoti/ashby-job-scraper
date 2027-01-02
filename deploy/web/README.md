# Web app on the Oracle server

The server (Oracle Always Free ARM, shared with another project) runs these containers from `docker-compose.yml`
in `~/ashby-web`: `web` (the Next.js standalone image from `web/Dockerfile`), `db` (the jobs Postgres),
`scraper` (the job-board scraper, `Dockerfile` at the repo root; settings in `scraper.env`, see the compose file),
`cloudflared` (the tunnel connector) and `umami`/`umami-db` (analytics). No ports are published; Cloudflare
reaches `web:3000` and `db:5432` through the tunnel.

Files on the server (not in git):

- `.env` (mode 600): `TUNNEL_TOKEN` (the remotely-managed tunnel `ashby-web`) and `WEB_TAG` (the image tag
  `deploy.sh` last started).
- `web.env` (mode 600): the app's settings: `DATABASE_URL`, `DB_POOL_MAX`, `AUTH_SECRET`, `AUTH_URL`,
  `AUTH_TRUST_HOST`, `AUTH_GOOGLE_ID/SECRET`, `AUTH_GITHUB_ID/SECRET`, `EMAIL_*`. Changing it needs
  `docker compose up -d --force-recreate web`. `DATABASE_URL` is `postgres://<user>:<password>@db:5432/<db>`.
- `scraper.env` (mode 600, create it before the first `docker compose up -d`; compose refuses to start without it):
  `DATABASE_URL` (the same `@db:5432` value as `web.env`), `CRON_SCHEDULE` (`0 0 * * *`: after 00:00 UTC, since the digest goes out once per UTC day; a full scrape is ~75 min, so it is queued long before the 09:00 IST post), `DIGEST_EMAIL_TO`,
  `EMAIL_SERVER_HOST/PORT/USER/PASSWORD`, `EMAIL_FROM`, `GROQ_API_KEY`, `LINKEDIN_ACCESS_TOKEN`, `LINKEDIN_PAGE_ACCESS_TOKEN` + `LINKEDIN_PAGE_ID`. The last six are
  optional: the digest email, Groq-written LinkedIn copy and LinkedIn posting each stay off while theirs are unset.
  `LINKEDIN_TOKEN_EXPIRES` and `LINKEDIN_PAGE_TOKEN_EXPIRES` (YYYY-MM-DD, update them with the tokens): the digest
  asks for a new token from 10 days before.
- `db.env` (mode 600): `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, the same values the scraper
  server's `.env` uses.
- `deploy.sh`: copied from this folder. It is the only command the GitHub Actions deploy key may run
  (`restrict,command=...` in `~/.ssh/authorized_keys`). It pulls the new tag before recording it in
  `.env`, keeps only the new and previous image tags, and rolls back unless the new image is the one running,
  reports healthy and answers `https://jobs.whatrunsindia.com/api/health` (which runs `SELECT 1`) through Cloudflare.
  After a rollback it waits for the previous image the same way and says whether that worked.

Crontab on this server (`crontab -l`), besides the backup line in `deploy/db/backup.sh`:

```
# New scraper images (build-images.yml pushes :latest); recreates the container only when it changed,
# then drops the untagged image it replaced. Not from 23:00 to 03:00 UTC: a restart would cut the nightly
# scrape short. --no-deps: without it, an edited compose file restarts the database too.
*/15 3-22 * * * cd ~/ashby-web && docker compose pull -q scraper && docker compose up -d --no-deps scraper >/dev/null 2>&1 && docker image prune -f >/dev/null
# Every deploy leaves old images and build cache behind (5.8 GB of cache by 2026-11), and every CI run of the
# other project an unnamed Postgres volume (110 of them, 6 GB, by 2026-12-15). Only unnamed volumes and images no
# container uses, built over a week ago; a pruned rollback tag is pulled again by deploy.sh's compose up.
# Docker here is shared with the other project, whose unused images and cache this prunes too.
0 4 * * * docker volume prune -f >/dev/null; docker image prune -af --filter until=168h >/dev/null; docker builder prune -af --filter until=168h >/dev/null
# After a restart nothing is in memory, and a "quoted phrase" search reads job text (6 GB, kept outside the table's
# rows) from disk: they failed at the 15 s limit (2027-01-02). Reads it all once. Needs CREATE EXTENSION pg_prewarm.
@reboot until docker exec ashby-web-db-1 pg_isready -q -U app -d jobs; do sleep 5; done; docker exec ashby-web-db-1 psql -q -U app -d jobs -c "SELECT pg_prewarm(reltoastrelid::regclass, 'read') FROM pg_class WHERE oid = 'jobs'::regclass" >/dev/null
```

`deploy/db/health.sh` (also on cron, hourly) emails `EMAIL_FROM` when searches fail or are slow, the disk passes
80%, or the nightly scrape or its digest is late. It can't report this server being down: that needs Cloudflare's
Tunnel Health Alert (dashboard, Notifications).

Slow database work is logged (`docker logs ashby-web-db-1`). Set once with `ALTER SYSTEM`, so it lives in the data
volume and survives a new container, but not a restore into an empty one:

```
ALTER SYSTEM SET log_min_duration_statement = '5s';
ALTER SYSTEM SET log_parameter_max_length = 200;  -- a scrape's parameters are whole job descriptions
ALTER SYSTEM SET log_temp_files = '100MB';
ALTER SYSTEM SET log_lock_waits = on;
SELECT pg_reload_conf();
```

The backup server (the 1 GB Micro) runs no containers; its crontab is `deploy/db/offsite-keep.sh` only.

`deploy.sh` and `docker-compose.yml` are copied to the server by hand when they change: the deploy key
can only run `deploy.sh`, so it can't update either file (on purpose). Ship the image first when a change
depends on new app code (like a healthcheck route), then copy the files and run `docker compose up -d <service>`:
deploys and the scraper cron only touch their own container, so other changes wait for that.

Cloudflare (zone whatrunsindia.com, host `jobs`): a proxied CNAME to `<tunnel-id>.cfargotunnel.com`, the tunnel's
ingress `jobs.whatrunsindia.com -> http://web:3000`, Cache Rules for the public pages and `/api/jobs` (they honour
the app's `Cache-Control`), and a custom firewall rule blocking AI/SEO crawlers on `/jobs/`.

Trust boundaries (checked on the server 2026-10-15): nothing listens on a host port (`web` exposes 3000 only on
the compose network), so the tunnel is the only way in, and its ingress routes nothing but `jobs` (everything else
gets 404). That is why the app may trust `cf-connecting-ip` (lib/rate-limit.ts) and why `AUTH_URL` pins the sign-in
host to `https://jobs.whatrunsindia.com` whatever `Host` a request claims. The deploy key's `authorized_keys` line is
`restrict,command="…/deploy.sh"`, so it can't open a shell, forward ports or run anything else.

Database access from outside: the tunnel route `db.whatrunsindia.com -> tcp://db:5432` sits behind the Access
app `jobs-db`, whose only policy is Service Auth for the service token `jobs-db`. Clients run
`cloudflared access tcp --hostname db.whatrunsindia.com --url 127.0.0.1:5432` with
`TUNNEL_SERVICE_TOKEN_ID/SECRET` set: the scraper server (its `db` service), and `deploy-web.yml` and
`discover.yml` (GitHub secrets `CF_ACCESS_CLIENT_ID/SECRET`, `DATABASE_URL` pointing at `127.0.0.1:5432`).
Checked 2026-10-22: no token gets 403, a wrong one 401.

## Moving the database here (one-time, measured at ~10 min of no writes)

1. Here: write `db.env`, copy this folder's `docker-compose.yml` over, `docker compose up -d`. That starts `db` and
   recreates `web` and `cloudflared` onto its `jobs-db` network (a few seconds' restart; `web` still uses the old DB).
2. Scraper server: add `CF_ACCESS_CLIENT_ID/SECRET` to `~/app/.env`. Stop the scraper
   (`docker compose stop scraper`) and make the old DB read-only
   (`ALTER DATABASE <db> SET default_transaction_read_only = on`, then terminate the other sessions),
   so the site keeps serving reads while nothing can write.
3. Dump there (`pg_dump -Fc`, ~5.5 min), copy it here, `pg_restore --clean --if-exists` into `db` (~70 s).
   Compare row counts of `jobs`, `users`, `companies`, `user_job_status`.
4. Here: set `DATABASE_URL` in `web.env` to `@db:5432`, `docker compose up -d --force-recreate web`, check
   `/api/health`. GitHub: set the `DATABASE_URL` secret to `postgres://<user>:<password>@127.0.0.1:5432/<db>`.
5. Scraper server: `git pull`, `docker compose up -d` (its `db` becomes the forwarder, the old Postgres
   container goes, its volume `app_db_data` stays as the rollback copy). Check a scrape run completes.
6. Backups: `deploy/db/backup.sh` + `mail.env` + cron move here; on the scraper server `mkdir -p ~/db-backups/offsite`
   (rrsync can't create it), and the `backup-copy` ssh key goes in there, restricted to
   `rrsync -wo -no-del ~/db-backups/offsite` on the scraper server, which gets `deploy/db/offsite-keep.sh`
   on cron (moves copies out of the key's reach, keeps 8 days). Remove the old backup cron line there.
7. A few days later, if nothing needed the old copy: `docker volume rm app_db_data` there.

Rollback (before step 7): on the scraper server `git checkout <previous commit> -- docker-compose.yml`,
`docker compose up -d`, `ALTER DATABASE <db> SET default_transaction_read_only = off`; point `web.env` and the
GitHub `DATABASE_URL` secret back at it. Writes made on the new DB since the move are lost unless dumped first.

Deploys: `.github/workflows/deploy-web.yml` on every push to `main`. By hand: `ssh <key> ubuntu@<server> <image-tag>`
with a token that can read the GHCR package on stdin.
