import { describe, expect, it } from "vitest";
import { ApiClientError, getFriendlyErrorCopy } from "@/lib/client/api";
import {
  formatAudioTime,
  formatPlaylistAsText,
  formatTotalDuration,
  formatTrackDuration,
} from "@/lib/client/storage";
import type { Playlist } from "@/lib/types/playlist";

const SAMPLE_PLAYLIST: Playlist = {
  id: "pl-test-001",
  title: "Hujan, Kopi, dan Commit Tengah Malam",
  description: "Kombinasi indie santai dan lo-fi untuk fokus tanpa ngantuk.",
  vibeTags: ["chill", "coding", "indie"],
  vibe: {
    mood: "tenang",
    moods: ["tenang", "fokus"],
    activity: "ngoding",
    language: "mixed",
    era: "2020s",
    energy: "low",
    vibeTags: ["chill", "coding"],
    summary: "Hangat, melankolis ringan, ritme stabil",
  },
  tracks: [
    {
      id: "itunes-1",
      title: "Secukupnya",
      artist: "Hindia",
      album: "Menari dengan Bayangan",
      artworkUrl: null,
      previewUrl: "https://audio.example.com/1.m4a",
      durationMs: 205000,
      phase: "opening",
      reason: "Tempo stabil dan lirik reflektif pas untuk pembuka sesi malam.",
      verified: true,
      source: "itunes",
      externalUrls: {
        spotify: "https://open.spotify.com/search/Hindia%20Secukupnya",
        appleMusic: "https://music.apple.com/id/album/1",
      },
    },
    {
      id: "itunes-2",
      title: "Rehat",
      artist: "Kunto Aji",
      album: "Mantra Mantra",
      artworkUrl: null,
      previewUrl: null,
      durationMs: 358000,
      phase: "cooldown",
      reason: "Menurunkan tempo perlahan sebagai penutup sesi.",
      verified: true,
      source: "itunes",
      externalUrls: {
        spotify: "https://open.spotify.com/search/Kunto%20Aji%20Rehat",
      },
    },
  ],
  createdAt: "2026-01-01T12:00:00.000Z",
};

describe("Client UI helpers (formatting & error mapping)", () => {
  it("formats track duration, total playlist duration, and audio timer cleanly", () => {
    expect(formatTrackDuration(205000)).toBe("3:25");
    expect(formatTrackDuration(null)).toBe("—");
    expect(formatTotalDuration(SAMPLE_PLAYLIST.tracks)).toBe("9 menit 23 detik");
    expect(formatTotalDuration([{ durationMs: null }])).toBe("Durasi bervariasi");
    expect(formatAudioTime(14.8)).toBe("0:14");
    expect(formatAudioTime(0)).toBe("0:00");
  });

  it("formats playlist tracklist as clean plain text for clipboard copy", () => {
    const text = formatPlaylistAsText(SAMPLE_PLAYLIST);
    expect(text).toContain("Hujan, Kopi, dan Commit Tengah Malam");
    expect(text).toContain("#chill #coding #indie");
    expect(text).toContain("01. Secukupnya — Hindia (3:25) [Opening]");
    expect(text).toContain("02. Rehat — Kunto Aji (5:58) [Cooldown]");
    expect(text).toContain("Diracik di doktormusik");
  });

  it("maps every backend ErrorCode to friendly Bahasa Indonesia copy", () => {
    const validation = getFriendlyErrorCopy(
      new ApiClientError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Bad input",
        serverMessage: "Prompt terlalu pendek.",
      })
    );
    expect(validation.description).toContain("Prompt terlalu pendek.");

    const rateLimited = getFriendlyErrorCopy(
      new ApiClientError({
        code: "RATE_LIMITED",
        status: 429,
        message: "Too many requests",
        retryAfterSeconds: 25,
      })
    );
    expect(rateLimited.description).toContain("25 detik");

    const upstream = getFriendlyErrorCopy(
      new ApiClientError({
        code: "AI_UPSTREAM_ERROR",
        status: 502,
        message: "Timeout",
      })
    );
    expect(upstream.canRetry).toBe(true);
    expect(upstream.title).toContain("AI");

    const internal = getFriendlyErrorCopy(
      new ApiClientError({
        code: "INTERNAL_ERROR",
        status: 500,
        message: "Boom",
      })
    );
    expect(internal.canRetry).toBe(true);
  });
});
