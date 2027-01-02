// The country Cloudflare places the visitor in ("IN"), or "" when it can't say. The pages are
// one cached copy for everyone, so the browser asks: Cloudflare answers /cdn-cgi/trace itself,
// on every site it serves. Asked once per page load; a search doesn't wait over a second for it.
let country: Promise<string> | undefined;

export function visitorCountry(): Promise<string> {
  // async, so a browser without AbortSignal.timeout also ends in the catch.
  country ??= (async () => parseCountry(await (await fetch("/cdn-cgi/trace", { signal: AbortSignal.timeout(1000) })).text()))()
    .catch(() => "");
  return country;
}

export function parseCountry(trace: string): string {
  return trace.match(/^loc=([A-Z]{2})$/m)?.[1] ?? "";
}
