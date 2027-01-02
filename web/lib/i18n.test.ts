import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { TRANSLATIONS, localHref, savedLangScript, switchLang, translator } from "./i18n/index.ts";

const dir = new URL("./i18n/", import.meta.url);
const read = (lang: string): Record<string, string> => JSON.parse(readFileSync(new URL(`${lang}.json`, dir), "utf8"));
const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

test("every language has every text, with the same placeholders", () => {
  const files = readdirSync(dir).filter((name) => name.endsWith(".json")).map((name) => name.slice(0, -5));
  assert.deepEqual(files.sort(), [...TRANSLATIONS].sort());
  const keys = Object.keys(read("es")).sort();
  for (const lang of TRANSLATIONS) {
    const messages = read(lang);
    assert.deepEqual(Object.keys(messages).sort(), keys, lang);
    for (const [key, text] of Object.entries(messages)) {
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

test("links stay in the language, except to English-only pages", () => {
  assert.equal(localHref("en", "/?remote=true"), "/?remote=true");
  assert.equal(localHref("ja", "/"), "/ja");
  assert.equal(localHref("ja", "/?remote=true"), "/ja?remote=true");
  assert.equal(localHref("ja", "/home"), "/ja/home");
  assert.equal(localHref("ja", "/jobs/ab-12"), "/ja/jobs/ab-12");
  for (const href of ["/insights", "/contact#sponsor", "/homes", "https://x.com/", "mailto:a@b.c"]) assert.equal(localHref("ja", href), href);
});

test("the picker opens the same page in the other language", () => {
  assert.equal(switchLang("/ja/home", "es"), "/es/home");
  assert.equal(switchLang("/ja", "en"), "/");
  assert.equal(switchLang("/es/jobs/1", "en"), "/jobs/1");
  assert.equal(switchLang("/jobs/es", "fr"), "/fr/jobs/es");
  assert.equal(switchLang("/insights", "ja"), "/ja");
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
  assert.equal(visit("ja", "/insights"), null);
  assert.equal(visit("ja", "/ja"), null);
  assert.equal(visit("en", "/"), null);
  assert.equal(visit(null, "/"), null);
  assert.equal(visit("/evil.com", "/"), null);
});
