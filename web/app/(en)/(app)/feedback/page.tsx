import FeedbackForm from "@/components/FeedbackForm";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata() {
  const t = await getT();
  return {
    title: t("Feedback"),
    description: t("Tell us what Ashby Jobs should add or change next."),
  };
}

export default function FeedbackPage() {
  return <FeedbackForm />;
}
