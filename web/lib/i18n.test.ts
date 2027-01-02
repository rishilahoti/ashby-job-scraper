import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { TRANSLATIONS, localHref, savedLangScript, switchLang, translator } from "./i18n/index.ts";

const dir = new URL("./i18n/messages/", import.meta.url);
const read = (lang: string): { client: Record<string, string>; server: Record<string, string> } =>
  JSON.parse(readFileSync(new URL(`${lang}.json`, dir), "utf8"));
const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

// Missing texts are allowed: they show in English until `npm run translate`, which each deploy runs.
test("every language has a file, and its texts keep their placeholders", () => {
  assert.deepEqual(readdirSync(dir).sort(), TRANSLATIONS.map((lang) => `${lang}.json`).sort());
  for (const lang of TRANSLATIONS) {
    const { client, server } = read(lang);
    for (const [key, text] of Object.entries({ ...client, ...server })) {
      assert.ok(text.trim(), `${lang}: ${key}`);
      assert.deepEqual(placeholders(text), placeholders(key), `${lang}: ${key}`);
    }
  }
});

test("a missing translation shows the English text", () => {
  const t = translator({ Jobs: "求人" });
  assert.equal(t("Jobs"), "求人");
  assert.equal(t("Code sent to {email}.", { email: "a@b.c" }), "Code sent to a@b.c.");
});

test("links to pages stay in the language, others are left alone", () => {
  assert.equal(localHref("en", "/?remote=true"), "/?remote=true");
  assert.equal(localHref("ja", "/"), "/ja");
  assert.equal(localHref("ja", "/?remote=true"), "/ja?remote=true");
  assert.equal(localHref("ja", "/home"), "/ja/home");
  assert.equal(localHref("ja", "/contact#sponsor"), "/ja/contact#sponsor");
  assert.equal(localHref("ja", "/jobs/ab-12"), "/ja/jobs/ab-12");
  for (const href of ["/homes", "/api/jobs", "https://x.com/", "mailto:a@b.c"]) assert.equal(localHref("ja", href), href);
});

test("the picker opens the same page in the other language", () => {
  assert.equal(switchLang("/ja/home", "es"), "/es/home");
  assert.equal(switchLang("/ja", "en"), "/");
  assert.equal(switchLang("/es/jobs/1", "en"), "/jobs/1");
  assert.equal(switchLang("/jobs/es", "fr"), "/fr/jobs/es");
  assert.equal(switchLang("/insights", "ja"), "/ja/insights");
  assert.equal(switchLang("/insights", "en"), "/insights");
});

test("a saved language moves English addresses only, and only to a known language", () => {
  const visit = (saved: string | null, pathname: string, search = "") => {
    let to: string | null = null;
    const location = { pathname, search, hash: "", replace: (url: string) => { to = url; } };
    new Function("window", "localStorage", "location", savedLangScript)({ toSavedLang() {} }, { getItem: () => saved }, location);
    return to;
  };
  assert.equal(visit("ja", "/", "?remote=true"), "/ja?remote=true");
  assert.equal(visit("ja", "/home"), "/ja/home");
  assert.equal(visit("ja", "/insights"), "/ja/insights");
  assert.equal(visit("ja", "/api/jobs"), null);
  assert.equal(visit("ja", "/ja"), null);
  assert.equal(visit("en", "/"), null);
  assert.equal(visit(null, "/"), null);
  assert.equal(visit("/evil.com", "/"), null);
});
