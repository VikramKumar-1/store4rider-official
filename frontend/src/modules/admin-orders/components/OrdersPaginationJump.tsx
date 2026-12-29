"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";

export interface OrdersPaginationJumpProps {
  page: number;
  totalPages: number;
  disabled?: boolean;
  onPageChange: (page: number) => void;
  tone?: "neutral" | "slate";
}

const AUTO_JUMP_DEBOUNCE_MS = 450;

/**
 * Editable jump-to-page input used across Admin tables.
 * Keeps a local string draft so admins can clear "1" and type "3" without
 * getting stuck on "13", auto-selects on focus, and auto-jumps shortly after
 * typing a valid page number (or immediately on Enter / blur).
 */
export const OrdersPaginationJump: React.FC<OrdersPaginationJumpProps> = ({
  page,
  totalPages,
  disabled = false,
  onPageChange,
  tone = "neutral",
}) => {
  const safeTotal = Math.max(1, totalPages);
  const [draft, setDraft] = useState(String(page));
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearPendingTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    clearPendingTimer();
    setDraft(String(page));
  }, [page, clearPendingTimer]);

  useEffect(() => {
    return () => clearPendingTimer();
  }, [clearPendingTimer]);

  const commitValue = useCallback(
    (raw: string) => {
      clearPendingTimer();
      const trimmed = raw.trim();
      if (!trimmed) {
        setDraft(String(page));
        return;
      }
      const parsed = parseInt(trimmed, 10);
      if (!Number.isFinite(parsed) || parsed < 1) {
        setDraft(String(page));
        return;
      }
      const clamped = Math.min(safeTotal, Math.max(1, parsed));
      setDraft(String(clamped));
      if (clamped !== page) {
        onPageChange(clamped);
      }
    },
    [clearPendingTimer, onPageChange, page, safeTotal]
  );

  const scheduleAutoJump = useCallback(
    (digits: string) => {
      clearPendingTimer();
      if (!digits) return;
      const parsed = parseInt(digits, 10);
      if (!Number.isFinite(parsed) || parsed < 1 || parsed > safeTotal || parsed === page) {
        return;
      }
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        onPageChange(parsed);
      }, AUTO_JUMP_DEBOUNCE_MS);
    },
    [clearPendingTimer, onPageChange, page, safeTotal]
  );

  const borderClass =
    tone === "slate"
      ? "border-slate-300 text-slate-900"
      : "border-neutral-300 text-neutral-900";
  const labelClass = tone === "slate" ? "text-slate-600" : "text-neutral-600";

  return (
    <div className="flex items-center gap-2">
      <input
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        value={draft}
        disabled={disabled || safeTotal <= 1}
        aria-label="Jump to page"
        title={`Enter a page number between 1 and ${safeTotal}`}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          const digitsOnly = e.target.value.replace(/\D/g, "");
          setDraft(digitsOnly);
          scheduleAutoJump(digitsOnly);
        }}
        onBlur={() => commitValue(draft)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commitValue(draft);
            e.currentTarget.blur();
          } else if (e.key === "Escape") {
            clearPendingTimer();
            setDraft(String(page));
            e.currentTarget.blur();
          }
        }}
        className={`w-16 h-9 px-2.5 text-center bg-white border ${borderClass} rounded-lg text-sm font-semibold shadow-xs focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand disabled:opacity-40 disabled:cursor-not-allowed transition-colors`}
      />
      <span className={`text-sm font-semibold ${labelClass} whitespace-nowrap`}>
        / {safeTotal}
      </span>
    </div>
  );
};
