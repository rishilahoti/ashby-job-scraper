import StatusJobsPage from "@/components/StatusJobsPage";
import { getT } from "@/lib/i18n/server";

export default async function IgnoredPage() {
  const t = await getT();
  return <StatusJobsPage status="ignored" title={t("Ignored")} empty={t("No jobs ignored yet.")} />;
}
