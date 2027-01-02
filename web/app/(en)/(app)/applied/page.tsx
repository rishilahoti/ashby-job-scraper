import StatusJobsPage from "@/components/StatusJobsPage";
import { getT } from "@/lib/i18n/server";

export default async function AppliedPage() {
  const t = await getT();
  return <StatusJobsPage status="applied" title={t("Applied")} empty={t("No jobs marked as applied yet.")} />;
}
