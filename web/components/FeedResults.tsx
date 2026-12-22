"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import JobList from "./JobList";
import Pagination from "./Pagination";
import type { JobWithScore, PaginatedResult } from "@/lib/types";

type Result = PaginatedResult<JobWithScore>;

const EMPTY: Result = { data: [], total: 0, page: 1, totalPages: 0 };

// The feed page is static (one cached render for everyone). Filtered/paged
// views are fetched here from /api/jobs, which the CDN caches per query
// string — instead of a full server render of the page per filter combo.
export default function FeedResults({ initial }: { initial: Result }) {
  const qs = useSearchParams().toString();
  const [fetched, setFetched] = useState<Result | "failed" | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!qs) return;
    let cancelled = false;
    fetch(`/api/jobs?${qs}`)
      .then((r) => {
        // 400 = a company we don't have: nothing to show, and a retry won't change it.
        if (r.status === 400) return EMPTY;
        if (!r.ok) throw new Error(`jobs ${r.status}`);
        return r.json();
      })
      .catch(() => "failed" as const)
      .then((result: Result | "failed") => {
        if (!cancelled) setFetched(result);
      });
    return () => {
      cancelled = true;
    };
  }, [qs, attempt]);

  // While a new filter loads, the previous result stays on screen.
  const result = qs ? fetched : initial;
  if (!result) {
    return <p className="py-20 text-center text-sm text-ink-muted">Loading jobs…</p>;
  }
  if (result === "failed") {
    return (
      <div role="alert" className="py-20 text-center text-sm text-ink-muted">
        <p>Couldn&apos;t load jobs. The site may be busy.</p>
        <button
          type="button"
          onClick={() => {
            setFetched(null);
            setAttempt((n) => n + 1);
          }}
          className="mt-3 h-8 px-3 text-xs font-medium border border-edge rounded-md hover:bg-surface transition-colors cursor-pointer"
        >
          Try again
        </button>
      </div>
    );
  }

  return (
    <>
      <div className="mt-2">
        <JobList jobs={result.data} />
      </div>
      <Pagination page={result.page} totalPages={result.totalPages} total={result.total} />
    </>
  );
}
