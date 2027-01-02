"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useI18n } from "./I18n";
import JobList from "./JobList";
import Pagination from "./Pagination";
import { visitorCountry } from "@/lib/visitor-country";
import type { JobWithScore, PaginatedResult } from "@/lib/types";

type Result = PaginatedResult<JobWithScore>;

const EMPTY: Result = { data: [], total: 0, page: 1, totalPages: 0 };

// The feed page is static (one cached render for everyone). Filtered/paged
// views are fetched here from /api/jobs, which the CDN caches per query
// string — instead of a full server render of the page per filter combo.
export default function FeedResults({ initial }: { initial: Result }) {
  const { t } = useI18n();
  const qs = useSearchParams().toString();
  // `qs`: the filters this result is for, which may no longer be the ones in the URL.
  const [fetched, setFetched] = useState<{ qs: string; result: Result | "failed" } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!qs) return;
    let cancelled = false;
    // A search lists jobs in the visitor's own country first.
    const near = new URLSearchParams(qs).get("search") ? visitorCountry() : Promise.resolve("");
    near
      .then((country) => fetch(`/api/jobs?${qs}${country && `&near=${country}`}`))
      .then((r) => {
        // 400 = a company we don't have: nothing to show, and a retry won't change it.
        if (r.status === 400) return EMPTY;
        if (!r.ok) throw new Error(`jobs ${r.status}`);
        return r.json();
      })
      .catch(() => "failed" as const)
      .then((result: Result | "failed") => {
        if (!cancelled) setFetched({ qs, result });
      });
    return () => {
      cancelled = true;
    };
  }, [qs, attempt]);

  // While a new filter loads, the previous result stays on screen, dimmed: a search can
  // take a few seconds, and an unchanged list looked like the filter did nothing.
  const loading = qs !== "" && fetched?.qs !== qs;
  const result = qs ? fetched?.result : initial;
  if (!result || (loading && result === "failed")) {
    return <p className="py-20 text-center text-sm text-ink-muted">{t("Loading jobs…")}</p>;
  }
  if (result === "failed") {
    return (
      <div role="alert" className="py-20 text-center text-sm text-ink-muted">
        <p>{t("Couldn't load jobs. The site may be busy.")}</p>
        <button
          type="button"
          onClick={() => {
            setFetched(null);
            setAttempt((n) => n + 1);
          }}
          className="mt-3 h-8 px-3 text-xs font-medium border border-edge rounded-md hover:bg-surface transition-colors cursor-pointer"
        >
          {t("Try again")}
        </button>
      </div>
    );
  }

  // Both fade in after 200 ms, so a cached answer doesn't flicker.
  return (
    <div className="relative">
      <p
        role="status"
        className={`pointer-events-none absolute inset-x-0 top-6 z-10 mx-auto w-fit rounded-md border border-edge bg-paper px-3 py-1.5 text-sm text-ink-secondary shadow-sm transition-opacity ${loading ? "delay-200" : "opacity-0"}`}
      >
        {loading && t("Loading jobs…")}
      </p>
      <div aria-busy={loading} className={`transition-opacity ${loading ? "opacity-40 delay-200" : ""}`}>
        <div className="mt-2">
          <JobList jobs={result.data} />
        </div>
        <Pagination page={result.page} totalPages={result.totalPages} total={result.total} />
      </div>
    </div>
  );
}
