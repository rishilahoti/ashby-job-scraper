"use client";

import Link from "./LocalLink";
import type { JobWithScore } from "@/lib/types";
import { useI18n } from "./I18n";
import ScoreBadge from "./ScoreBadge";
import StatusButton from "./StatusButton";
import SourceTag from "./SourceTag";

export default function JobRow({ job, index }: { job: JobWithScore; index: number }) {
  const { lang, t } = useI18n();
  return (
    <div
      // On a phone, longer words on the two buttons leave no room for the title: they go under it.
      className={`animate-row group grid ${lang === "en" ? "grid-cols-[auto_1fr_auto]" : "grid-cols-[auto_1fr] sm:grid-cols-[auto_1fr_auto]"} gap-x-4 items-start
                 py-3.5 px-4 -mx-4 rounded-lg hover:bg-surface transition-colors`}
      style={{ animationDelay: `${index * 30}ms` }}
    >
      {/* Score */}
      <div className="pt-0.5">
        <ScoreBadge score={job.score} />
      </div>

      {/* Content */}
      <div className="min-w-0">
        <Link
          href={`/jobs/${job.jobId}`}
          // Feed shows up to 100 rows; viewport prefetch hit the server for each.
          prefetch={false}
          className="text-sm font-medium text-ink hover:text-signal transition-colors leading-snug"
        >
          <bdi>{job.title}</bdi>
        </Link>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
          <span className="text-xs font-medium text-ink-secondary"><bdi>{job.company}</bdi></span>
          <Separator />
          <span className="text-xs text-ink-muted"><bdi>{job.location}</bdi></span>
          <Separator />
          <SourceTag source={job.source} />
          {!job.isActive && (
            <>
              <Separator />
              <span className="text-xs text-ink-muted font-mono">{t("CLOSED")}</span>
            </>
          )}
          {job.remote && (
            <>
              <Separator />
              <span className="text-xs text-ink-muted font-mono">{t("REMOTE")}</span>
            </>
          )}
          {job.compensationSummary && (
            <>
              <Separator />
              <span className="text-xs text-positive font-mono"><bdi>{job.compensationSummary}</bdi></span>
            </>
          )}
        </div>
        {job.matchedKeywords.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-1.5">
            {job.matchedKeywords.slice(0, 6).map((kw) => (
              <span
                key={kw}
                className="text-[10px] font-mono px-1.5 py-px rounded bg-signal-soft text-signal"
              >
                {kw}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Actions */}
      <div className={`flex items-center gap-1.5 pt-0.5 ${lang === "en" ? "" : "max-sm:col-start-2 max-sm:mt-2"}`}>
        <StatusButton
          jobId={job.jobId}
          targetStatus="applied"
          label={t("Applied")}
          compact
        />
        <StatusButton
          jobId={job.jobId}
          targetStatus="ignored"
          label={t("Ignore")}
          compact
        />
      </div>
    </div>
  );
}

function Separator() {
  return <span className="text-edge-strong select-none">&middot;</span>;
}
