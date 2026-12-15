const { setTimeout: delay } = require('node:timers/promises');

// Rejects when `promise` hasn't settled within `ms`. A fetch's own abort signal
// isn't enough: on 2026-10-09 a request never settled although its signal had
// fired and its socket was gone, and the nightly run, its cleanup and the
// digest waited on it for three hours. A plain timer always ends the wait.
function timeLimit(promise, ms) {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no response within ${ms / 1000}s`)), ms);
  });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

// Hosts that rate-limit by IP, and the gap every request to them keeps, from
// any caller. YC's Cloudflare allows a burst of ~60, then about one request
// per 4-5 s (probed from the A1 2026-12-14); at 16 boards in flight it 429ed
// ~750 of its 1,442 boards every night. Wellfound blocks for minutes above ~40 a
// minute (513 boards failed 2026-12-14, the first run without YC's boards slowing
// the shared pool down); nights at ~24 a minute had one or two 429s.
const HOST_GAP_MS = { 'www.ycombinator.com': 5000, 'wellfound.com': 2500 };
const nextSlot = new Map();

async function paceHost(url) {
  const { host } = new URL(url);
  const gap = HOST_GAP_MS[host];
  if (!gap) return;
  const now = Date.now();
  const at = Math.max(now, nextSlot.get(host) ?? 0);
  nextSlot.set(host, at + gap);
  if (at > now) await delay(at - now);
}

module.exports = { delay, timeLimit, paceHost };
