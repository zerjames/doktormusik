"use client";

import { useEffect, useState } from "react";

interface LoadingPlaylistStateProps {
  mode: "generate" | "refine";
}

export function LoadingPlaylistState({ mode }: LoadingPlaylistStateProps) {
  const [step, setStep] = useState<1 | 2>(1);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setStep(2);
    }, 1700);
    return () => window.clearTimeout(timer);
  }, []);

  const title =
    mode === "refine"
      ? "Sedang meracik ulang playlist-mu"
      : "Sedang meracik playlist sesuai vibes-mu";

  const step1Label =
    mode === "refine"
      ? "Membaca penyesuaian & lagu pilihanmu"
      : "Menganalisis vibes";
  const step2Label = "Memilih & memverifikasi lagu";

  return (
    <section
      aria-live="polite"
      aria-busy="true"
      className="mx-auto w-full max-w-[1320px] px-4 py-8 sm:px-8 lg:px-14 lg:py-10"
    >
      {/* Stepped Progress Banner */}
      <div className="mb-6 rounded-2xl border border-[#E5E8E3] bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#165A3A]">
              Kurasi Berjalan
            </p>
            <h2 className="mt-1 text-[20px] font-bold tracking-[-0.02em] text-[#141815]">
              {title}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
            {/* Step 1 */}
            <div
              className={`flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
                step === 1
                  ? "border-[#165A3A] bg-[#E6F0EA] text-[#165A3A]"
                  : "border-[#D5E6DC] bg-[#F4F9F6] text-[#165A3A]"
              }`}
            >
              {step === 2 ? (
                <svg
                  viewBox="0 0 20 20"
                  fill="currentColor"
                  className="h-4 w-4 text-[#165A3A]"
                  aria-hidden="true"
                >
                  <path
                    fillRule="evenodd"
                    d="M16.704 5.29a1 1 0 010 1.42l-7.2 7.2a1 1 0 01-1.414 0l-3.2-3.2a1 1 0 111.414-1.42L8.8 11.79l6.49-6.5a1 1 0 011.414 0z"
                    clipRule="evenodd"
                  />
                </svg>
              ) : (
                <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#165A3A]" />
              )}
              <span>1. {step1Label}</span>
            </div>

            <span className="text-[#CBD2C8]" aria-hidden="true">
              →
            </span>

            {/* Step 2 */}
            <div
              className={`flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
                step === 2
                  ? "border-[#165A3A] bg-[#E6F0EA] text-[#165A3A]"
                  : "border-[#E5E8E3] bg-[#F7F8F5] text-[#7C857E]"
              }`}
            >
              {step === 2 ? (
                <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#165A3A]" />
              ) : (
                <span className="h-2 w-2 rounded-full bg-[#CBD2C8]" />
              )}
              <span>2. {step2Label}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Editorial Skeleton Grid matching Result View */}
      <div className="grid grid-cols-1 gap-7 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-5">
          {/* Header Card Skeleton */}
          <div className="rounded-2xl border border-[#E5E8E3] bg-white p-6">
            <div className="h-6 w-44 animate-pulse rounded-full bg-[#E6F0EA]" />
            <div className="mt-4 h-8 w-2/3 animate-pulse rounded-lg bg-[#EAECE8]" />
            <div className="mt-3 h-4 w-5/6 animate-pulse rounded bg-[#F1F3EF]" />
            <div className="mt-4 flex gap-2">
              <div className="h-6 w-16 animate-pulse rounded-full bg-[#F1F3EF]" />
              <div className="h-6 w-20 animate-pulse rounded-full bg-[#F1F3EF]" />
              <div className="h-6 w-16 animate-pulse rounded-full bg-[#F1F3EF]" />
            </div>
          </div>

          {/* Pacing Tabs Skeleton */}
          <div className="flex gap-2">
            {[96, 92, 78, 102].map((w, i) => (
              <div
                key={i}
                style={{ width: w }}
                className="h-9 animate-pulse rounded-full bg-[#E9ECE7]"
              />
            ))}
          </div>

          {/* Track List Skeleton */}
          <div className="overflow-hidden rounded-2xl border border-[#E5E8E3] bg-white divide-y divide-[#E5E8E3]">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between gap-4 p-4 sm:px-5"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3.5">
                  <div className="h-12 w-12 shrink-0 animate-pulse rounded-[10px] bg-[#ECEFE9]" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="h-4 w-44 animate-pulse rounded bg-[#E9ECE7]" />
                    <div className="h-3.5 w-60 max-w-full animate-pulse rounded bg-[#F2F4F0]" />
                    <div className="h-3 w-4/5 animate-pulse rounded bg-[#F5F7F3]" />
                  </div>
                </div>
                <div className="hidden sm:flex items-center gap-2">
                  <div className="h-8 w-16 animate-pulse rounded-lg bg-[#EFF2ED]" />
                  <div className="h-8 w-24 animate-pulse rounded-lg bg-[#EFF2ED]" />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Right Sidebar Skeleton */}
        <div className="space-y-4">
          <div className="h-32 animate-pulse rounded-2xl bg-[#165A3A]/15" />
          <div className="rounded-2xl border border-[#E5E8E3] bg-white p-5 space-y-3">
            <div className="h-5 w-40 animate-pulse rounded bg-[#EAECE8]" />
            <div className="h-3.5 w-full animate-pulse rounded bg-[#F2F4F0]" />
            <div className="h-11 w-full animate-pulse rounded-xl bg-[#F2F4F0]" />
            <div className="h-11 w-full animate-pulse rounded-xl bg-[#E6F0EA]" />
          </div>
        </div>
      </div>
    </section>
  );
}
