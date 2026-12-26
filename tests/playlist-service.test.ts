import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  assignBalancedPhases,
  deduplicateTrackCandidates,
  generatePlaylist,
  normalizeTrackKey,
  refinePlaylist,
} from "@/lib/playlist/service";
import { clearItunesCache } from "@/lib/providers/itunes";
import type { Playlist, TrackPhase } from "@/lib/types/playlist";

describe("Playlist deduplication, pacing, and iTunes graceful fallback", () => {
  beforeEach(() => {
    clearItunesCache();
    delete process.env.SPOTIFY_CLIENT_ID;
    delete process.env.SPOTIFY_CLIENT_SECRET;
    process.env.OPENROUTER_API_KEY = "test-openrouter-key";
  });

  it("deduplicates normalized artist+title variants and excludes seedTracks", () => {
    const seedKeys = new Set([normalizeTrackKey("Tulus", "Hati-Hati di Jalan")]);
    const candidates = [
      { artist: "Tulus", title: "Hati-Hati di Jalan (Official Audio)" },
      { artist: "Bernadya", title: "Satu Bulan" },
      { artist: "bernadya", title: "Satu Bulan (Acoustic)" },
      { artist: "Mahalini", title: "Sial" },
      { artist: "Mahalini", title: "Sial!" },
      { artist: "Juicy Luicy", title: "Lantas" },
    ];

    const deduped = deduplicateTrackCandidates(candidates, seedKeys);
    expect(deduped.map((c) => `${c.artist} - ${c.title}`)).toEqual([
      "Bernadya - Satu Bulan",
      "Mahalini - Sial",
      "Juicy Luicy - Lantas",
    ]);
  });

  it("balances imbalanced tracks into an opening -> peak -> cooldown arc", () => {
    const allPeak = Array.from({ length: 8 }, (_, idx) => ({
      id: `t-${idx + 1}`,
      phase: "peak" as TrackPhase,
    }));

    const balanced = assignBalancedPhases(allPeak);
    expect(balanced.map((t) => t.phase)).toEqual([
      "opening",
      "opening",
      "peak",
      "peak",
      "peak",
      "peak",
      "cooldown",
      "cooldown",
    ]);

    const threeTracks = assignBalancedPhases([
      { id: "a", phase: "cooldown" as TrackPhase },
      { id: "b", phase: "cooldown" as TrackPhase },
      { id: "c", phase: "cooldown" as TrackPhase },
    ]);
    expect(threeTracks.map((t) => t.phase)).toEqual([
      "opening",
      "peak",
      "cooldown",
    ]);
  });

  it("generates playlist with seed exclusion, iTunes verification, and graceful fallback", async () => {
    const aiPayload = {
      title: "Hujan & Bayangan Mantan",
      description: "Playlist galau malam untuk menemani rindu yang belum usai.",
      vibeTags: ["galau", "rindu mantan", "pop indonesia", "malam"],
      vibe: {
        mood: "galau rindu mantan",
        moods: ["galau", "melankolis", "nostalgia"],
        activity: "merenung malam",
        language: "id",
        era: "2020s",
        energy: "low",
        vibeTags: ["galau", "rindu", "akustik"],
        summary: "Lagu-lagu patah hati dan rindu mantan bernuansa intim.",
      },
      tracks: [
        // Matches seedTrack -> MUST be excluded!
        {
          title: "Hati-Hati di Jalan",
          artist: "Tulus",
          phase: "opening",
          reason: "Seed track duplicate that should be filtered out.",
        },
        // Duplicate pair -> second should be deduplicated
        {
          title: "Satu Bulan",
          artist: "Bernadya",
          phase: "peak",
          reason: "Lirik rindu yang menyayat di bulan pertama setelah putus.",
        },
        {
          title: "Satu Bulan (Acoustic)",
          artist: "Bernadya",
          phase: "peak",
          reason: "Duplicate variant.",
        },
        {
          title: "Lantas",
          artist: "Juicy Luicy",
          phase: "peak",
          reason: "Menggambarkan kebingungan mencintai yang bukan milik kita.",
        },
        {
          title: "Sial",
          artist: "Mahalini",
          phase: "peak",
          reason: "Puncak emosi penyesalan dan patah hati.",
        },
        {
          title: "Runtuh",
          artist: "Feby Putri",
          phase: "peak",
          reason: "Penutup lembut untuk menerima rasa lelah dan sedih.",
        },
      ],
    };

    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input.toString();

      if (url.includes("openrouter.ai")) {
        return new Response(
          JSON.stringify({
            model: "openrouter/free",
            choices: [{ message: { content: JSON.stringify(aiPayload) } }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      if (url.includes("itunes.apple.com")) {
        const parsedUrl = new URL(url);
        const term = (parsedUrl.searchParams.get("term") ?? "").toLowerCase();

        // Simulate iTunes verification success for Bernadya & Juicy Luicy
        if (term.includes("bernadya")) {
          return new Response(
            JSON.stringify({
              resultCount: 1,
              results: [
                {
                  trackId: 101,
                  trackName: "Satu Bulan",
                  artistName: "Bernadya",
                  collectionName: "Terlintas",
                  artworkUrl100: "https://is1-ssl.mzstatic.com/a/100x100bb.jpg",
                  previewUrl: "https://audio-ssl.itunes.apple.com/bernadya.m4a",
                  trackTimeMillis: 200000,
                  trackViewUrl: "https://music.apple.com/id/song/101",
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }

        if (term.includes("juicy luicy")) {
          return new Response(
            JSON.stringify({
              resultCount: 1,
              results: [
                {
                  trackId: 102,
                  trackName: "Lantas",
                  artistName: "Juicy Luicy",
                  collectionName: "Sentimental",
                  artworkUrl100: "https://is1-ssl.mzstatic.com/b/100x100bb.jpg",
                  previewUrl: "https://audio-ssl.itunes.apple.com/lantas.m4a",
                  trackTimeMillis: 234000,
                  trackViewUrl: "https://music.apple.com/id/song/102",
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }

        // Simulate iTunes rate limit / failure for remaining tracks -> graceful fallback!
        return new Response("Rate limit exceeded", { status: 429 });
      }

      throw new Error(`Unexpected URL in test: ${url}`);
    });

    vi.stubGlobal("fetch", fetchMock);

    const result = await generatePlaylist({
      prompt:
        "buatkan aku playlist untuk galau rindu mantan dan berikan musik musik yang cocok",
      language: "id",
      seedTracks: [{ title: "Hati-Hati di Jalan", artist: "Tulus" }],
      trackCount: 4,
    });

    expect(result.playlist.tracks).toHaveLength(4);

    // Seed track excluded
    expect(
      result.playlist.tracks.some((t) => t.title.toLowerCase().includes("hati-hati"))
    ).toBe(false);

    // Verified iTunes tracks have upgraded 600x600bb artwork
    const bernadya = result.playlist.tracks.find((t) => t.artist === "Bernadya");
    expect(bernadya).toMatchObject({
      id: "itunes-101",
      verified: true,
      source: "itunes",
      artworkUrl: "https://is1-ssl.mzstatic.com/a/600x600bb.jpg",
    });

    // Graceful fallback when iTunes returns 429
    const fallbackTracks = result.playlist.tracks.filter(
      (t) => t.source === "fallback"
    );
    expect(fallbackTracks.length).toBe(2);
    for (const fb of fallbackTracks) {
      expect(fb.verified).toBe(false);
      expect(fb.artworkUrl).toBeNull();
      expect(fb.previewUrl).toBeNull();
      expect(fb.durationMs).toBeNull();
      expect(fb.externalUrls.spotify).toContain("https://open.spotify.com/search/");
    }

    // Balanced pacing (opening -> peak -> cooldown)
    const phases = result.playlist.tracks.map((t) => t.phase);
    expect(phases[0]).toBe("opening");
    expect(phases).toContain("peak");
    expect(phases[phases.length - 1]).toBe("cooldown");

    // Meta breakdown accurate
    expect(result.meta.trackSourceBreakdown).toEqual({
      spotify: 0,
      itunes: 2,
      fallback: 2,
    });
    expect(result.meta.verifiedCount).toBe(2);
    expect(result.meta.totalCount).toBe(4);
  });

  it("refines a playlist honoring keepTrackIds, replaceTrackIds, and meta.changedTrackIds", async () => {
    const currentPlaylist: Playlist = {
      id: "pl-existing-1",
      title: "Hujan & Bayangan Mantan",
      description: "Galau malam.",
      vibeTags: ["galau", "rindu"],
      vibe: {
        mood: "galau",
        moods: ["galau"],
        activity: null,
        language: "id",
        era: "2020s",
        energy: "low",
        vibeTags: ["galau"],
        summary: "Galau malam.",
      },
      createdAt: "2026-12-26T00:00:00.000Z",
      tracks: [
        {
          id: "itunes-101",
          title: "Satu Bulan",
          artist: "Bernadya",
          album: "Terlintas",
          artworkUrl: "https://is1-ssl.mzstatic.com/a/600x600bb.jpg",
          previewUrl: "https://audio-ssl.itunes.apple.com/bernadya.m4a",
          durationMs: 200000,
          phase: "opening",
          reason: "Opening galau.",
          verified: true,
          source: "itunes",
          externalUrls: {
            spotify: "https://open.spotify.com/search/Bernadya%20Satu%20Bulan",
          },
        },
        {
          id: "itunes-102",
          title: "Lantas",
          artist: "Juicy Luicy",
          album: "Sentimental",
          artworkUrl: "https://is1-ssl.mzstatic.com/b/600x600bb.jpg",
          previewUrl: "https://audio-ssl.itunes.apple.com/lantas.m4a",
          durationMs: 234000,
          phase: "peak",
          reason: "Peak galau.",
          verified: true,
          source: "itunes",
          externalUrls: {
            spotify: "https://open.spotify.com/search/Juicy%20Luicy%20Lantas",
          },
        },
        {
          id: "itunes-103",
          title: "Sial",
          artist: "Mahalini",
          album: "Fabula",
          artworkUrl: "https://is1-ssl.mzstatic.com/c/600x600bb.jpg",
          previewUrl: "https://audio-ssl.itunes.apple.com/sial.m4a",
          durationMs: 240000,
          phase: "cooldown",
          reason: "Cooldown galau.",
          verified: true,
          source: "itunes",
          externalUrls: {
            spotify: "https://open.spotify.com/search/Mahalini%20Sial",
          },
        },
      ],
    };

    const refineAiResponse = {
      title: "Hujan & Bayangan Mantan (Lebih Akustik)",
      tracks: [
        {
          keepTrackId: "itunes-101",
          title: "Satu Bulan",
          artist: "Bernadya",
          phase: "opening",
          reason: "Tetap jadi pembuka terbaik.",
        },
        {
          keepTrackId: null,
          title: "Bertaut",
          artist: "Nadin Amizah",
          phase: "peak",
          reason: "Nuansa akustik yang lebih hangat dan emosional.",
        },
        {
          keepTrackId: "itunes-103",
          title: "Sial",
          artist: "Mahalini",
          phase: "cooldown",
          reason: "Penutup yang pas.",
        },
      ],
    };

    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("openrouter.ai")) {
        return new Response(
          JSON.stringify({
            model: "openrouter/free",
            choices: [{ message: { content: JSON.stringify(refineAiResponse) } }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      if (url.includes("itunes.apple.com")) {
        return new Response(
          JSON.stringify({
            resultCount: 1,
            results: [
              {
                trackId: 999,
                trackName: "Bertaut",
                artistName: "Nadin Amizah",
                collectionName: "Selamat Ulang Tahun",
                artworkUrl100: "https://is1-ssl.mzstatic.com/nadin/100x100bb.jpg",
                previewUrl: "https://audio-ssl.itunes.apple.com/bertaut.m4a",
                trackTimeMillis: 315000,
                trackViewUrl: "https://music.apple.com/id/song/999",
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      throw new Error(`Unexpected URL: ${url}`);
    });

    vi.stubGlobal("fetch", fetchMock);

    const refined = await refinePlaylist({
      currentPlaylist,
      instruction: "Ganti lagu kedua dengan yang lebih akustik dan intim",
      keepTrackIds: ["itunes-101"],
      replaceTrackIds: ["itunes-102"],
    });

    expect(refined.playlist.id).toBe("pl-existing-1");
    expect(refined.playlist.tracks.map((t) => t.id)).toEqual([
      "itunes-101",
      "itunes-999",
      "itunes-103",
    ]);
    expect(refined.meta.changedTrackIds).toEqual(["itunes-999"]);
  });
});
