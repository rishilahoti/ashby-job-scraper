import ResumeMatch from "@/components/ResumeMatch";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata() {
  const t = await getT();
  return {
    title: t("Match Your Resume — Ashby Jobs"),
    description: t("Paste your resume to see the jobs that fit your skills and your level of experience."),
  };
}

export default function MatchPage() {
  return <ResumeMatch />;
}
