import { notFound } from "next/navigation";
import { lang as langParam } from "next/root-params";
import { isLang, translator, type Lang } from "./index";

/** The page's language: from /ja/..., or English for the pages without a prefix. */
export async function getLang(): Promise<Lang> {
  const lang = await langParam();
  if (lang === undefined) return "en";
  if (lang === "en" || !isLang(lang)) notFound();
  return lang;
}

export async function getMessages(): Promise<Record<string, string>> {
  const lang = await getLang();
  return lang === "en" ? {} : (await import(`./${lang}.json`)).default;
}

export const getT = async () => translator(await getMessages());
