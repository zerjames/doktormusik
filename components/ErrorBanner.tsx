"use client";

import { ApiClientError, getFriendlyErrorCopy } from "@/lib/client/api";

interface ErrorBannerProps {
  error: ApiClientError | null;
  onRetry?: () => void;
  onDismiss?: () => void;
  retryLabel?: string;
}

export function ErrorBanner({
  error,
  onRetry,
  onDismiss,
  retryLabel = "Coba Lagi",
}: ErrorBannerProps) {
  if (!error) return null;

  const copy = getFriendlyErrorCopy(error);

  const badgeLabel =
    error.code === "RATE_LIMITED"
      ? "Batas Permintaan"
      : error.code === "VALIDATION_ERROR"
        ? "Periksa Masukan"
        : error.code === "AI_UPSTREAM_ERROR"
          ? "Layanan AI"
          : error.code === "NETWORK_ERROR"
            ? "Koneksi"
            : "Gangguan Sistem";

  return (
    <div
      role="alert"
      className="rounded-2xl border border-[#E9C9C0] bg-[#FDF6F4] p-4 sm:p-5 text-[#141815]"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <span
            className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F8E2DC] text-[#A93E22]"
            aria-hidden="true"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-4 w-4"
            >
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
          </span>

          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-[#F6DFD8] px-2.5 py-0.5 text-[11px] font-semibold text-[#9E381D]">
                {badgeLabel}
              </span>
              <h3 className="text-[14px] font-semibold text-[#141815]">
                {copy.title}
              </h3>
            </div>
            <p className="text-[13px] leading-relaxed text-[#5C655E]">
              {copy.description}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 sm:pl-4">
          {copy.canRetry && onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="rounded-lg bg-[#165A3A] px-3.5 py-2 text-[13px] font-semibold text-white transition-colors hover:bg-[#124A30]"
            >
              {retryLabel}
            </button>
          )}
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="rounded-lg border border-[#E5E8E3] bg-white px-3 py-2 text-[13px] font-medium text-[#5C655E] transition-colors hover:bg-[#F7F8F5] hover:text-[#141815]"
            >
              Tutup
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
