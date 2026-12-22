#!/usr/bin/env bash
# Hourly check on the web server. Emails EMAIL_FROM, once a day per problem, when searches fail or are
# slow, the disk fills up, or the nightly scrape or its digest is late. Cron:
#   20 * * * * ~/db-backups/health.sh >> ~/db-backups/health.log 2>&1
# Minute 20: at 03:20 UTC a normal run is long done (~02:10) and the 03:30 LinkedIn post is still ahead.
# Copied by hand next to backup.sh, whose mail.env it uses. Prints nothing when all is well.
# It runs on the server it watches, so it can't report that server being down.
set -uo pipefail
umask 077
cd "$(dirname "$0")"
today=$(date -u +%F)

problem() { # key, subject, details
  echo "$(date -u +%FT%TZ) $2: $3"
  grep -qxF "$today $1" health.sent 2>/dev/null && return
  . ./mail.env
  printf 'From: %s\r\nTo: %s\r\nSubject: %s\r\n\r\n%s\r\n' "$EMAIL_FROM" "$EMAIL_FROM" "Ashby Jobs: $2" "$3" |
    # The password goes in as a config file, not an argument: ps shows arguments.
    curl -sS -m 60 --ssl-reqd --url "smtp://$EMAIL_SERVER_HOST:$EMAIL_SERVER_PORT" \
      -K <(printf 'user = "%s:%s"\n' "$EMAIL_SERVER_USER" "$EMAIL_SERVER_PASSWORD") \
      --mail-from "$EMAIL_FROM" --mail-rcpt "$EMAIL_FROM" -T - &&
    echo "$today $1" >> health.sent
}

disk=$(df --output=pcent / | tr -dc 0-9)
[ "$disk" -le 80 ] || problem disk "server disk is $disk% full" "The database stops when it reaches 100%. Look at: df -h / and docker system df"

# A broad search no cache has seen, over the public address, so the tunnel is checked too. Two tries a
# minute apart: a deploy or a database restart is a 10-30 s gap.
search() {
  curl -s -o /dev/null -m 30 -w '%{http_code} in %{time_total}s' "https://jobs.whatrunsindia.com/api/jobs?search=engineer%20-zz$(date +%s)"
}
ok() { [[ $1 =~ ^200\ in\ [0-9]\. ]]; }
first=$(search)
if ! ok "$first"; then
  sleep 60
  second=$(search)
  ok "$second" || problem search "search is failing or slow" "A test search should answer 200 in under 10 s. Two tries a minute apart: $first, then $second. (000 = no answer.)"
fi

failed=$(docker logs --since 1h ashby-web-web-1 2>&1 | grep -cE 'Job search failed|timeout exceeded when trying to connect')
[ "$failed" -le 20 ] || problem errors "$failed failed searches or lookups in the last hour" "Look at: docker logs --since 1h ashby-web-web-1"

# From 03:20 UTC, when a normal night is over. 97.9% of the boards on a healthy one.
if [ "$(date -u +%H)" -ge 3 ]; then
  night=$(docker compose -f ~/ashby-web/docker-compose.yml exec -T db sh -c 'psql -qtA -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
SELECT (SELECT 100 * count(*) FILTER (WHERE last_scraped_at >= date_trunc('day', now(), 'UTC')) / count(*) FROM companies),
       (SELECT count(*) FROM app_state WHERE key = 'digest_sent_at' AND value::timestamptz >= date_trunc('day', now(), 'UTC'));
SQL
  )
  case $night in
    9[0-9]'|1' | 100'|1') ;;
    *'|'*) problem scrape "last night's scrape is late or incomplete" "Boards read since 00:00 UTC: ${night%|*}% (normally about 98%). Daily email sent: $([ "${night#*|}" = 1 ] && echo yes || echo no). LinkedIn posts go out after that email. Look at: docker logs --since 12h ashby-web-scraper-1" ;;
    *) problem database "the database did not answer" "The hourly check could not query it. Look at: docker logs --since 1h ashby-web-db-1" ;;
  esac
fi
