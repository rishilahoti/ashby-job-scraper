import type es from "./es.json";

// To add a language: a line here and its <code>.json beside es.json. English has no file:
// the English text in the code is the key, so a missing translation shows English.
export const LANGS = {
  en: "English",
  es: "Español",
  ja: "日本語",
  fr: "Français",
  de: "Deutsch",
  pt: "Português",
  hi: "हिन्दी",
} as const;

export type Lang = keyof typeof LANGS;
export type Key = keyof typeof es;
export type T = (key: Key, vars?: Record<string, string | number>) => string;

export const isLang = (value: string): value is Lang => Object.hasOwn(LANGS, value);
export const TRANSLATIONS = (Object.keys(LANGS) as Lang[]).filter((lang) => lang !== "en");

/** For dates, numbers and lists. */
export const localeOf = (lang: Lang) => (lang === "en" ? "en-US" : lang);

/** "{name}" becomes vars.name; one without a value stays as it is, for rich(). */
export const translator = (messages: Record<string, string>): T => (key, vars = {}) =>
  (messages[key] ?? key).replace(/\{(\w+)\}/g, (found, name) => String(vars[name] ?? found));

// The pages under app/[lang]. The others exist in English only.
const TRANSLATED = /^\/(?:(?:home|match|applied|ignored|signin|profile|jobs\/[^/?#]+)?(?=$|[?#]))/;

export const isTranslated = (path: string) => TRANSLATED.test(path);

/** An English address in `lang`: "/?remote=true" is "/ja?remote=true". English-only pages stay. */
export const localHref = (lang: Lang, href: string) =>
  lang === "en" || !isTranslated(href) ? href : `/${lang}${href.replace(/^\/(?=$|[?#])/, "")}`;

/** The same page in `lang`, from any page. An English-only page leads to the feed. */
export function switchLang(path: string, lang: Lang) {
  const english = path.replace(new RegExp(`^/(?:${TRANSLATIONS.join("|")})(?=/|$)`), "") || "/";
  return localHref(lang, isTranslated(english) || lang === "en" ? english : "/");
}

/** hreflang links between the languages of one page, for its metadata and the sitemap. */
export const languageLinks = (siteUrl: string, path: string) => ({
  ...Object.fromEntries((Object.keys(LANGS) as Lang[]).map((lang) => [lang, pageUrl(siteUrl, lang, path)])),
  "x-default": pageUrl(siteUrl, "en", path),
});

export const pageUrl = (siteUrl: string, lang: Lang, path: string) =>
  siteUrl + localHref(lang, path).replace(/^\/$/, "");

// Someone who picked a language gets it on the next visit too, on "/" and other English addresses.
// Runs in <head> before the page shows, so it is text, not a function the build could rename.
export const SAVED_LANG = "lang";
export const savedLangScript = `
window.toSavedLang = function() {
  try {
    var l = localStorage.getItem('${SAVED_LANG}'), p = location.pathname;
    if (/^(${TRANSLATIONS.join("|")})$/.test(l) && ${TRANSLATED}.test(p))
      location.replace('/' + l + (p === '/' ? '' : p) + location.search + location.hash);
  } catch (e) {}
};
window.toSavedLang();
`;
