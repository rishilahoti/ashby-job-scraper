import { notFound } from "next/navigation";
import { lang as langParam } from "next/root-params";
import { isLang, translator, type Lang } from "./index";

/** The page's language: from /ja/..., or English without a prefix. */
export async function getLang(): Promise<Lang> {
  const lang = await langParam();
  if (lang === undefined) return "en";
  if (lang === "en" || !isLang(lang)) notFound();
  return lang;
}

type Messages = { client: Record<string, string>; server: Record<string, string> };

async function getMessages(): Promise<Messages> {
  const lang = await getLang();
  return lang === "en" ? { client: {}, server: {} } : (await import(`./messages/${lang}.json`)).default;
}

/** The texts to send to the browser. */
export const getClientMessages = async () => (await getMessages()).client;

export async function getT() {
  const { client, server } = await getMessages();
  return translator({ ...client, ...server });
}
