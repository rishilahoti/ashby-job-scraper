import AddCompanyForm from "@/components/AddCompanyForm";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata() {
  const t = await getT();
  return {
    title: t("Add Company — Ashby Jobs"),
    description: t("Add a new company to track by pasting their Ashby job board URL."),
  };
}

export default function AddPage() {
  return <AddCompanyForm />;
}
