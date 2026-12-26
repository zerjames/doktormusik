"use client";

import { useState } from "react";
import Image from "next/image";

interface TrackArtworkProps {
  artworkUrl: string | null | undefined;
  title: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const SIZE_MAP = {
  sm: { px: 40, box: "h-10 w-10 rounded-lg", icon: "h-4 w-4" },
  md: { px: 48, box: "h-12 w-12 rounded-[10px]", icon: "h-5 w-5" },
  lg: { px: 56, box: "h-14 w-14 rounded-xl", icon: "h-6 w-6" },
};

export function TrackArtwork({
  artworkUrl,
  title,
  size = "md",
  className = "",
}: TrackArtworkProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const spec = SIZE_MAP[size];
  const validUrl =
    artworkUrl && artworkUrl.trim().length > 0 && failedSrc !== artworkUrl
      ? artworkUrl
      : null;

  if (!validUrl) {
    return (
      <div
        className={`flex shrink-0 items-center justify-center border border-[#E5E8E3] bg-[#EEF1EC] text-[#7A847C] ${spec.box} ${className}`}
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={spec.icon}
        >
          <path d="M9 18V5l12-2v13" />
          <circle cx="6" cy="18" r="3" />
          <circle cx="18" cy="16" r="3" />
        </svg>
      </div>
    );
  }

  return (
    <div
      className={`relative shrink-0 overflow-hidden border border-[#E5E8E3] bg-[#EEF1EC] ${spec.box} ${className}`}
    >
      <Image
        src={validUrl}
        alt={`Sampul album ${title}`}
        width={spec.px}
        height={spec.px}
        unoptimized
        className="h-full w-full object-cover"
        onError={() => setFailedSrc(validUrl)}
      />
    </div>
  );
}
