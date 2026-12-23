// Publishes the digest's LinkedIn posts to two places:
// - page: the Ashby Jobs company Page, every day, 3 posts 6 hours apart. On
//   once LINKEDIN_PAGE_ACCESS_TOKEN (from a Community Management app, scope
//   w_organization_social; WhatRunsIndia's page token works, the user admins
//   both Pages) and LINKEDIN_PAGE_ID are set.
// - profile: the user's own profile, the Page's update post with the Page
//   tagged, at noon on the days WhatRunsIndia doesn't use it. On once
//   LINKEDIN_ACCESS_TOKEN is set: a 60-day token from LinkedIn's token
//   generator for an app with "Share on LinkedIn" and "Sign In with LinkedIn
//   using OpenID Connect" (scopes openid, profile, w_member_social).
const { logger, timeLimit } = require('../utils');

// ponytail: LinkedIn retires each API version about a year after release.
// When posts fail with a version error, bump this to a recent YYYYMM.
const API_VERSION = '202609';
// 09:00 IST, then 15:00 and 21:00 (the last one is the US morning).
const FIRST_SLOT_UTC = [3, 30];
const GAP_MS = 6 * 60 * 60 * 1000;
// 12:00 IST, away from the Page's times. Sunday, Tuesday, Thursday and
// Saturday: WhatRunsIndia's repo (marketing/src/linkedin.js) posts to the same
// profile on the other days, so change the days in both places.
const PROFILE_SLOT_UTC = [6, 30];
const PROFILE_DAYS = [0, 2, 4, 6];
// The Page's exact name: LinkedIn links a mention only when it matches.
const PAGE_NAME = 'Ashby Jobs';
// A post this late (the scraper was down) is skipped rather than published
// minutes before the next one.
const MAX_LATE_MS = 60 * 60 * 1000;

const TOKENS = { page: 'LINKEDIN_PAGE_ACCESS_TOKEN', profile: 'LINKEDIN_ACCESS_TOKEN' };
// When each token ends (YYYY-MM-DD), set by hand with the token: the digest warns ahead.
const TOKEN_EXPIRES = { page: 'LINKEDIN_PAGE_TOKEN_EXPIRES', profile: 'LINKEDIN_TOKEN_EXPIRES' };
const EXPIRY_WARNING_MS = 10 * 24 * 60 * 60 * 1000;

// One target, or with none, whether anything posts at all.
function enabled(target) {
  if (target === 'page') return Boolean(process.env.LINKEDIN_PAGE_ACCESS_TOKEN && process.env.LINKEDIN_PAGE_ID);
  if (target === 'profile') return Boolean(process.env.LINKEDIN_ACCESS_TOKEN);
  return enabled('page') || enabled('profile');
}

function expiringTokens(now = new Date()) {
  return Object.entries(TOKEN_EXPIRES)
    .map(([target, name]) => ({ target, on: process.env[name] }))
    .filter(({ target, on }) => enabled(target) && new Date(on) - now < EXPIRY_WARNING_MS);
}

// Today's fixed slots, one per post; a slot already behind `now` is null, and
// none left is []. Each post keeps its own time: a late digest drops the posts
// that missed theirs, never slides the 09:00 update into the evening.
function postSlots(count, now = new Date()) {
  const first = new Date(now);
  first.setUTCHours(FIRST_SLOT_UTC[0], FIRST_SLOT_UTC[1], 0, 0);
  const slots = Array.from({ length: count }, (_, i) => new Date(first.getTime() + i * GAP_MS)).map((slot) => (slot >= now ? slot : null));
  return slots.some(Boolean) ? slots : [];
}

// The profile's slot today, in a list like postSlots: [] on its days off and
// once noon has passed.
function profileSlots(now = new Date()) {
  const slot = new Date(now);
  slot.setUTCHours(PROFILE_SLOT_UTC[0], PROFILE_SLOT_UTC[1], 0, 0);
  return PROFILE_DAYS.includes(slot.getUTCDay()) && slot >= now ? [slot] : [];
}

// Post text is LinkedIn's "little" format, where these characters only show
// as plain text when escaped (and our posts are full of parentheses). A '#'
// that starts a word stays a hashtag.
function littleText(text) {
  return text.replace(/[\\|{}@[\]()<>#*_~]/g, '\\$&').replace(/(^|\s)\\#(?=[A-Za-z])/g, '$1#');
}

// A profile post as LinkedIn's commentary: the Page's name becomes a mention
// that links to the Page, where people can follow it.
function mentionPage(text, pageId = process.env.LINKEDIN_PAGE_ID) {
  const little = littleText(text);
  return pageId ? little.replaceAll(PAGE_NAME, `@[${PAGE_NAME}](urn:li:organization:${pageId})`) : little;
}

// One set of posts per UTC day and target, so a second digest (a manual send)
// can't double-post. All or nothing: the set goes in as one transaction, and
// the (day, target, position) key makes a concurrent digest wait, then find
// the day taken. Queues one post per slot; false when they're already queued.
async function schedulePosts(pool, texts, slots, target) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const [i, text] of texts.entries()) {
      if (!slots[i]) continue;
      const { rowCount } = await client.query(
        `INSERT INTO linkedin_posts (day, target, position, text, post_at)
         VALUES ((NOW() AT TIME ZONE 'UTC')::date, $1, $2, $3, $4)
         ON CONFLICT (day, target, position) DO NOTHING`,
        [target, i, text, slots[i]]
      );
      if (!rowCount) {
        await client.query('ROLLBACK');
        return false;
      }
    }
    await client.query('COMMIT');
    return true;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function request(path, body, token) {
  const res = await timeLimit(fetch(`https://api.linkedin.com${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(path.startsWith('/rest/') ? { 'LinkedIn-Version': API_VERSION, 'X-Restli-Protocol-Version': '2.0.0' } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  }), 30000);
  if (!res.ok) throw new Error(`LinkedIn ${path}: HTTP ${res.status} ${(await timeLimit(res.text(), 10000)).slice(0, 300)}`);
  return res;
}

async function publish(text, target) {
  const token = process.env[TOKENS[target]];
  if (!token) throw new Error(`${TOKENS[target]} isn't set`);
  const author = target === 'page'
    ? `urn:li:organization:${process.env.LINKEDIN_PAGE_ID}`
    : `urn:li:person:${(await timeLimit((await request('/v2/userinfo', null, token)).json(), 30000)).sub}`;
  const post = (commentary) => request('/rest/posts', {
    author,
    commentary,
    visibility: 'PUBLIC',
    distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
    lifecycleState: 'PUBLISHED',
    isReshareDisabledByAuthor: false,
  }, token);
  if (target === 'page') return (await post(littleText(text))).headers.get('x-restli-id');
  // A refused post (4xx) was never created, so sending it again without the
  // mention can't double-post.
  const res = await post(mentionPage(text)).catch((err) => {
    if (!/HTTP 4\d\d/.test(err.message)) throw err;
    logger.warn(`Posting without the Page mention: ${err.message}`);
    return post(littleText(text));
  });
  return res.headers.get('x-restli-id');
}

// Runs every 10 minutes: publishes the next post whose time has come.
// ponytail: no retries; a duplicate post on someone's profile is worse than a
// missed one, and the next digest lists the failure.
async function postDue(pool) {
  // Claimed before publishing: if the result can't be recorded, the post keeps
  // this error, so it's never published twice and the next digest lists it.
  const { rows } = await pool.query(
    `UPDATE linkedin_posts SET error = 'publishing, result not recorded: check LinkedIn before posting it again'
     WHERE id = (SELECT id FROM linkedin_posts
                 WHERE posted_at IS NULL AND error IS NULL AND post_at <= NOW()
                 ORDER BY post_at LIMIT 1)
     RETURNING id, target, text, post_at`
  );
  const post = rows[0];
  if (!post) return;
  if (Date.now() - post.post_at > MAX_LATE_MS) {
    await pool.query('UPDATE linkedin_posts SET error = $2 WHERE id = $1', [post.id, 'skipped: more than an hour late (the scraper was down)']);
    return;
  }
  let urn;
  try {
    urn = await publish(post.text, post.target);
  } catch (err) {
    await pool.query('UPDATE linkedin_posts SET error = $2 WHERE id = $1', [post.id, err.message]);
    logger.error(`LinkedIn post ${post.id} failed: ${err.message}`);
    return;
  }
  await pool.query('UPDATE linkedin_posts SET posted_at = NOW(), post_urn = $2, error = NULL WHERE id = $1', [post.id, urn]);
  logger.info(`Posted to LinkedIn (${post.target}): ${urn}`);
}

module.exports = { enabled, expiringTokens, postSlots, profileSlots, littleText, mentionPage, schedulePosts, postDue };
