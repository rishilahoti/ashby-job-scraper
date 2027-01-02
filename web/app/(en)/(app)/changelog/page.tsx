import type { Metadata } from "next";
import { CHANGELOG } from "@/lib/changelog";
import PartnerCard from "@/components/PartnerCard";
import { partnerLive } from "@/lib/partner";
import { alternatesOf } from "@/lib/i18n";
import { getLang, getT } from "@/lib/i18n/server";

// Cloudflare caches this page and deploys don't purge it: without this, Next's 1-year s-maxage
// would keep each deploy's new entries hidden at the edge.
export const revalidate = 3600;

export async function generateMetadata(): Promise<Metadata> {
  const [lang, t] = [await getLang(), await getT()];
  return {
    title: t("Changelog"),
    description: t("What's new on Ashby Jobs."),
    alternates: alternatesOf(lang, "/changelog"),
  };
}

export default async function ChangelogPage() {
  const t = await getT();
  return (
    <div className="max-w-2xl mx-auto">
      <h1 className="font-display text-xl font-bold tracking-tight mb-6">{t("Changelog")}</h1>
      {partnerLive() && (
        <div className="mb-8">
          <PartnerCard variant="banner" />
        </div>
      )}
      <div className="space-y-6">
        {CHANGELOG.map((entry) => (
          <div key={entry.id} className="pb-6 border-b border-edge last:border-0">
            <p className="text-xs font-mono text-ink-muted mb-1">{entry.date}</p>
            <h2 className="text-sm font-semibold text-ink mb-1">{t(entry.title)}</h2>
            <p className="text-sm text-ink-secondary">{t(entry.description)}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
