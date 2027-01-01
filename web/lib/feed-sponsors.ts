export type FeedSponsor = {
  side: "left" | "right";
  start: string; // Inclusive UTC dates, YYYY-MM-DD
  end: string;
  name: string;
  logo: `/partners/${string}`;
  message: string;
  href: `https://${string}`;
  cta: string;
};

// Add booked sidebar campaigns here. Zapply's notification package is separate.
export const FEED_SPONSORS: readonly FeedSponsor[] = [];

export function sponsorFor(side: FeedSponsor["side"], day: string, campaigns = FEED_SPONSORS) {
  return campaigns.find(c => c.side === side && c.start <= day && day <= c.end);
}
