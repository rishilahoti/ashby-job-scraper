"use client";

import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";
import { translator, type Lang, type T } from "@/lib/i18n";

const I18nContext = createContext<{ lang: Lang; t: T }>({ lang: "en", t: translator({}) });

/** { lang, t } in client components. Server components use getLang and getT. */
export const useI18n = () => useContext(I18nContext);

export function I18nProvider({ lang, messages, children }: { lang: Lang; messages: Record<string, string>; children: ReactNode }) {
  const value = useMemo(() => ({ lang, t: translator(messages) }), [lang, messages]);
  const pathname = usePathname();
  // An English-only page links to English ones; the script in <head> only runs on a full load.
  useEffect(() => {
    if (lang === "en") (window as { toSavedLang?: () => void }).toSavedLang?.();
  }, [lang, pathname]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
