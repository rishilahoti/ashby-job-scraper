"use client";

import type { JobWithScore } from "@/lib/types";
import { useI18n } from "./I18n";
import JobRow from "./JobRow";

export default function JobList({
  jobs,
  emptyMessage,
}: {
  jobs: JobWithScore[];
  emptyMessage?: string;
}) {
  const { t } = useI18n();
  if (jobs.length === 0) {
    return (
      <div className="py-20 text-center">
        <p className="text-sm text-ink-muted">{emptyMessage ?? t("No jobs match your filters.")}</p>
      </div>
    );
  }

  return (
    <div className="divide-y divide-edge">
      {jobs.map((job, i) => (
        <JobRow key={`${job.company}-${job.jobId}`} job={job} index={i} />
      ))}
    </div>
  );
}
