"use client";

import { useSearchParams } from "next/navigation";
import { pushQuery } from "@/lib/push-query";
import { useI18n } from "./I18n";

export default function Pagination({
  page,
  totalPages,
  total,
}: {
  page: number;
  totalPages: number;
  total: number;
}) {
  const { t } = useI18n();
  const searchParams = useSearchParams();

  if (totalPages <= 1) return null;

  function goTo(p: number) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("page", String(p));
    pushQuery(`?${params.toString()}`);
  }

  return (
    <div className="flex items-center justify-between pt-6 border-t border-edge mt-2">
      <span className="text-xs text-ink-muted font-mono">
        {t("{total} jobs · page {page}/{totalPages}", { total, page, totalPages })}
      </span>
      <div className="flex gap-1">
        <PageButton label={t("Prev")} disabled={page <= 1} onClick={() => goTo(page - 1)} />
        <PageButton
          label={t("Next")}
          disabled={page >= totalPages}
          onClick={() => goTo(page + 1)}
        />
      </div>
    </div>
  );
}

function PageButton({
  label,
  disabled,
  onClick,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      disabled={disabled}
      onClick={onClick}
      className="h-8 px-3 text-xs font-medium border border-edge rounded-md
                 hover:bg-surface transition-colors disabled:opacity-30 disabled:cursor-not-allowed
                 cursor-pointer"
    >
      {label}
    </button>
  );
}
