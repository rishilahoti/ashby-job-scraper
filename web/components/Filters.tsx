"use client";

import { useSearchParams } from "next/navigation";
import { pushQuery } from "@/lib/push-query";
import { useEffect, useRef, useState } from "react";
import { PROVIDERS } from "@/lib/providers";
import { parseLocationValues } from "@/lib/location-filter";
import { EXPERIENCE_OPTIONS } from "@/lib/scoring";
import { useCloseOnOutside } from "@/lib/useCloseOnOutside";
import type { Key } from "@/lib/i18n";
import { useI18n } from "./I18n";
import { CITY_ALTERNATE_NAMES } from "../../src/normalize/city-alternate-names";

// "Bangalore" finds Bengaluru (India): place labels use the current name only.
// Keyed by the city part of the label, lowercased.
const ALTERNATE_NAMES = new Map<string, string>();
for (const [alt, city] of CITY_ALTERNATE_NAMES) {
  const key = city.toLowerCase();
  ALTERNATE_NAMES.set(key, `${ALTERNATE_NAMES.get(key) ?? ""} ${alt}`);
}

function ChecklistDropdown({
  label,
  options,
  selected,
  onChange,
}: {
  label: string;
  options: readonly { value: string; label: string; keywords?: string }[];
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useCloseOnOutside(ref, open, setOpen);

  const toggle = (value: string) => {
    onChange(selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value]);
  };

  const selectedSet = new Set(selected);
  const searchTerm = search.trim().toLowerCase();
  const visibleOptions = options
    .filter(({ label: optionLabel, keywords = "" }) =>
      !searchTerm || `${optionLabel} ${keywords}`.toLowerCase().includes(searchTerm)
    )
    .sort((a, b) => {
      const selectedOrder = Number(selectedSet.has(b.value)) - Number(selectedSet.has(a.value));
      return selectedOrder || a.label.localeCompare(b.label);
    });

  const buttonLabel =
    selected.length === 0
      ? label
      : selected.length === 1
        ? options.find((o) => o.value === selected[0])?.label ?? label
        : `${label} (${selected.length})`;

  return (
    <div ref={ref} className="relative inline-flex h-8">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={`max-w-32.5 pl-2 pr-7.5 text-sm bg-surface border rounded-md focus:outline-none
                    focus:border-edge-strong cursor-pointer flex items-center
          ${selected.length > 0 ? "border-edge-strong text-ink" : "border-edge text-ink-secondary hover:border-edge-strong"}`}
      >
        <span className="truncate">{buttonLabel}</span>
      </button>
      {open && (
        <div
          className="absolute right-0 top-full mt-1 z-50 w-56 max-w-[calc(100vw-1rem)] rounded-md border border-edge
                     bg-paper shadow-xl overflow-hidden p-1"
        >
          <input
            type="search"
            placeholder={`${t("Search")}...`}
            aria-label={`${t("Search")}: ${label}`}
            className="mb-1 h-8 w-full rounded border border-edge bg-surface px-2 text-sm
                       text-ink placeholder:text-ink-muted focus:outline-none focus:border-edge-strong"
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
          />
          <div className="max-h-64 overflow-y-auto overscroll-contain">
          {visibleOptions.map(({ value, label: optLabel }) => (
            <label
              key={value}
              className="flex items-center gap-2 px-2 py-1.5 rounded text-sm text-ink-secondary
                         hover:bg-surface hover:text-ink cursor-pointer"
            >
              <input
                type="checkbox"
                checked={selectedSet.has(value)}
                onChange={() => toggle(value)}
                className="cursor-pointer"
              />
              <span className="min-w-0 truncate">{optLabel}</span>
            </label>
          ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function Filters({
  companies,
  departments,
  locations,
  tagOptions,
}: {
  companies: string[];
  departments: string[];
  locations: string[];
  tagOptions: string[];
}) {
  const { lang, t } = useI18n();
  const searchParams = useSearchParams();

  const setParam = (key: string, value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(key, value);
    else params.delete(key);
    params.delete("page");
    pushQuery(`?${params.toString()}`);
  };

  const currentLocations = parseLocationValues(searchParams.get("location"));
  // Same comma-list format as location.
  const currentDepartments = parseLocationValues(searchParams.get("department"));

  const current = {
    search: searchParams.get("search") || "",
    company: searchParams.get("company") || "",
    source: (searchParams.get("source") || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
    remote: searchParams.get("remote") || "",
    employmentType: searchParams.get("employmentType") || "",
    exp: searchParams.get("exp") || "",
    departments: currentDepartments,
    locations: currentLocations,
    tags: (searchParams.get("tags") || "")
      .split(",")
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean),
    // Set by /match; there's no control for it here, only the label and Clear all.
    match: (searchParams.get("match") || "").split(",").filter(Boolean),
    sort: searchParams.get("sort") || "score",
  };

  // The browser ignores a new defaultValue once someone has typed, so Clear all and Back
  // left the old text in the box. Not a key: a new box would lose the focus on Enter.
  const searchBox = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (searchBox.current) searchBox.current.value = current.search;
  }, [current.search]);

  const hasAnyFilter =
    current.search ||
    current.company ||
    current.source.length > 0 ||
    current.remote ||
    current.employmentType ||
    current.exp ||
    current.departments.length > 0 ||
    current.locations.length > 0 ||
    current.tags.length > 0 ||
    current.match.length > 0 ||
    current.sort !== "score";

  return (
    <div
      className="flex flex-wrap justify-start items-start gap-2 pt-4 border-b border-edge"
      style={{ paddingBottom: "15px" }}
    >
      {/* Search */}
      <input
        ref={searchBox}
        type="text"
        placeholder={t("Search skills, titles, companies...")}
        defaultValue={current.search}
        onKeyDown={(e) => {
          if (e.key === "Enter") setParam("search", e.currentTarget.value);
        }}
        className="h-8 px-3 text-sm bg-surface border border-edge rounded-md placeholder:text-ink-muted focus:outline-none focus:border-edge-strong focus:ring-1 focus:ring-edge-strong w-56 font-body"
      />

      {/* Company */}
      <select
        value={current.company}
        onChange={(e) => setParam("company", e.target.value)}
        className="h-8 max-w-32.5 px-2 text-sm bg-surface border border-edge rounded-md text-ink-secondary focus:outline-none focus:border-edge-strong cursor-pointer"
      >
        <option value="">{t("All companies")}</option>
        {/* The list is the top companies only; a ?company= link to another one still shows it. */}
        {current.company && !companies.includes(current.company) && (
          <option value={current.company}>{current.company}</option>
        )}
        {companies.map((c) => (
          <option key={c} value={c}>{c}</option>
        ))}
      </select>

      {/* Source — checklist dropdown */}
      <ChecklistDropdown
        label={t("All providers")}
        options={PROVIDERS}
        selected={current.source}
        onChange={(next) => setParam("source", next.join(","))}
      />

      {/* Department — searchable checklist */}
      <ChecklistDropdown
        label={t("All departments")}
        options={departments.map((department) => ({ value: department, label: t(department as Key), keywords: department }))}
        selected={current.departments}
        onChange={(next) => setParam("department", next.join(","))}
      />

      {/* Location — searchable checklist */}
      <ChecklistDropdown
        label={t("All locations")}
        // The list is the top locations only; a ?location= link to another one still shows it.
        options={[...current.locations.filter((l) => !locations.includes(l)), ...locations].map(
          (location) => ({ value: location, label: location, keywords: ALTERNATE_NAMES.get(location.toLowerCase().replace(/ \(.*\)$/, "")) })
        )}
        selected={current.locations}
        onChange={(next) => setParam("location", next.join(","))}
      />

      {/* Tags dropdown — single selection */}
      <select
        value={current.tags[0]?.toLowerCase() ?? ""}
        onChange={(e) => setParam("tags", e.target.value)}
        className="h-8 max-w-32.5 px-2 text-sm bg-surface border border-edge rounded-md text-ink-secondary focus:outline-none focus:border-edge-strong cursor-pointer"
      >
        <option value="">{t("All tags")}</option>
        {tagOptions.map((tag) => (
          <option key={tag} value={tag.toLowerCase()}>{tag}</option>
        ))}
      </select>

      {/* Remote Toggle */}
      <button
        onClick={() => setParam("remote", current.remote === "true" ? "" : "true")}
        className={`h-8 max-w-32.5 px-3 text-xs font-mono rounded-md border transition-colors cursor-pointer
          ${current.remote === "true"
            ? "bg-ink text-paper border-ink"
            : "bg-surface border-edge text-ink-secondary hover:border-edge-strong"
          }`}
      >
        {t("REMOTE")}
      </button>

      {/* Employment Type */}
      <select
        value={current.employmentType}
        onChange={(e) => setParam("employmentType", e.target.value)}
        className="h-8 max-w-32.5 px-2 text-sm bg-surface border border-edge rounded-md
                   text-ink-secondary focus:outline-none focus:border-edge-strong cursor-pointer"
      >
        <option value="">{t("All types")}</option>
        <option value="FullTime">{t("Full Time")}</option>
        <option value="Intern">{t("Intern")}</option>
        <option value="Contract">{t("Contract")}</option>
        <option value="PartTime">{t("Part Time")}</option>
      </select>

      {/* Experience: jobs asking at most this many years */}
      <select
        value={current.exp}
        onChange={(e) => setParam("exp", e.target.value)}
        aria-label={t("Experience")}
        className="h-8 max-w-32.5 px-2 text-sm bg-surface border border-edge rounded-md
                   text-ink-secondary focus:outline-none focus:border-edge-strong cursor-pointer"
      >
        <option value="">{t("Any experience")}</option>
        {EXPERIENCE_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>{t(o.label as Key)}</option>
        ))}
      </select>

      {/* Sort: only Score, Newest, Oldest */}
      <select
        value={current.sort}
        onChange={(e) => setParam("sort", e.target.value)}
        className="h-8 max-w-32.5 px-2 text-sm bg-surface border border-edge rounded-md
                   text-ink-secondary focus:outline-none focus:border-edge-strong cursor-pointer"
      >
        <option value="score">{t("Score")}</option>
        <option value="newest">{t("Newest first")}</option>
        <option value="oldest">{t("Oldest first")}</option>
      </select>

      {/* Clear */}
      {current.match.length > 0 && (
        <span className="h-8 inline-flex items-center text-xs text-ink-muted">
          {t("Matching your resume: {skills}", { skills: current.match.join(", ") })}
        </span>
      )}

      {hasAnyFilter && (
        <button
          onClick={() => pushQuery("?")}
          className="h-8 px-3 text-xs text-ink-muted hover:text-ink transition-colors cursor-pointer"
        >
          {t("Clear all")}
        </button>
      )}

      {lang !== "en" && (
        <p className="w-full text-xs text-ink-muted">
          {t("Job posts stay in their original language, mostly English. Search in English to find the most jobs.")}
        </p>
      )}
    </div>
  );
}
