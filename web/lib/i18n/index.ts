// To add a language: a line here, then `npm run translate` writes its file in messages/.
// The English text in the code is the key, so a missing translation shows English.
export const LANGS = {
  en: "English",
  zh: "简体中文",
  ja: "日本語",
  es: "Español",
  fr: "Français",
  de: "Deutsch",
  hi: "हिन्दी",
  pt: "Português",
  ru: "Русский",
  te: "తెలుగు",
  ta: "தமிழ்",
  pl: "Polski",
  nl: "Nederlands",
  kn: "ಕನ್ನಡ",
  vi: "Tiếng Việt",
  id: "Bahasa Indonesia",
  ur: "اردو",
  ko: "한국어",
  bn: "বাংলা",
  tr: "Türkçe",
  el: "Ελληνικά",
  ar: "العربية",
  fa: "فارسی",
} as const;

export type Lang = keyof typeof LANGS;
export type T = (text: string, vars?: Record<string, string | number>) => string;

export const isLang = (value: string): value is Lang => Object.hasOwn(LANGS, value);
export const TRANSLATIONS = (Object.keys(LANGS) as Lang[]).filter((lang) => lang !== "en");
export const dirOf = (lang: Lang) => (["ar", "fa", "ur"].includes(lang) ? "rtl" : "ltr");

/** Marks a text that reaches t() in a variable, so scripts/translate.mjs finds it. */
export const msg = (text: string) => text;

/** For dates, numbers and lists. */
export const localeOf = (lang: Lang) => (lang === "en" ? "en-US" : lang);

/** "{name}" becomes vars.name; one without a value stays as it is, for rich(). */
export const translator = (messages: Record<string, string>): T => (key, vars = {}) =>
  (messages[key] ?? key).replace(/\{(\w+)\}/g, (found, name) => String(vars[name] ?? found));

// Every page; not /api, files or sitemaps.
const PAGE = /^\/(?:(?:home|match|applied|ignored|signin|profile|insights|open-source|contact|add|feedback|changelog|privacy|jobs\/[^/?#]+)?(?=$|[?#]))/;

/** An English address in `lang`: "/?remote=true" is "/ja?remote=true". */
export const localHref = (lang: Lang, href: string) =>
  lang === "en" || !PAGE.test(href) ? href : `/${lang}${href.replace(/^\/(?=$|[?#])/, "")}`;

/** "/ja/contact" is "/contact". */
export const englishPath = (path: string) => path.replace(new RegExp(`^/(?:${TRANSLATIONS.join("|")})(?=/|$)`), "") || "/";

/** The same page in `lang`, from any language. */
export const switchLang = (path: string, lang: Lang) => localHref(lang, englishPath(path));

/** hreflang links between the languages of one page, for its metadata and the sitemap. */
export const languageLinks = (siteUrl: string, path: string) => ({
  ...Object.fromEntries((Object.keys(LANGS) as Lang[]).map((lang) => [lang, pageUrl(siteUrl, lang, path)])),
  "x-default": pageUrl(siteUrl, "en", path),
});

export const pageUrl = (siteUrl: string, lang: Lang, path: string) =>
  siteUrl + localHref(lang, path).replace(/^\/$/, "");

/** A page's own address and its other languages, for its metadata. Not for "/", which needs the whole address. */
export const alternatesOf = (lang: Lang, path: string) => ({ canonical: localHref(lang, path), languages: languageLinks("", path) });

// Someone who picked a language gets it on the next visit too, on "/" and other English addresses.
// Runs in <head> before the page shows, so it is text, not a function the build could rename.
export const SAVED_LANG = "lang";
export const savedLangScript = `
window.toSavedLang = function() {
  try {
    var l = localStorage.getItem('${SAVED_LANG}'), p = location.pathname;
    if (/^(${TRANSLATIONS.join("|")})$/.test(l) && ${PAGE}.test(p))
      location.replace('/' + l + (p === '/' ? '' : p) + location.search + location.hash);
  } catch (e) {}
};
window.toSavedLang();
`;
