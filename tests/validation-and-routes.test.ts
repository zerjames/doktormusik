import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET as searchTracksGet } from "@/app/api/tracks/search/route";
import { POST as suggestVibesPost } from "@/app/api/vibes/suggest/route";
import { POST as generatePlaylistPost } from "@/app/api/playlists/generate/route";
import { POST as refinePlaylistPost } from "@/app/api/playlists/refine/route";
import {
  aiTimeoutError,
  aiUpstreamError,
  errorResponse,
  internalError,
  rateLimitError,
} from "@/lib/http/errors";
import { resetRateLimitStore } from "@/lib/http/rate-limit";
import { clearItunesCache } from "@/lib/providers/itunes";

describe("Request validation & standardized error responses", () => {
  beforeEach(() => {
    resetRateLimitStore();
    clearItunesCache();
    delete process.env.SPOTIFY_CLIENT_ID;
    delete process.env.SPOTIFY_CLIENT_SECRET;
    process.env.OPENROUTER_API_KEY = "test-openrouter-key";
  });

  it("maps standard error classes to expected HTTP status codes and shape", async () => {
    const cases = [
      { err: rateLimitError("Slow down", 12), status: 429, code: "RATE_LIMITED" },
      { err: aiUpstreamError("Upstream failed"), status: 502, code: "AI_UPSTREAM_ERROR" },
      { err: aiTimeoutError("Timed out"), status: 504, code: "AI_UPSTREAM_ERROR" },
      { err: internalError("Internal boom"), status: 500, code: "INTERNAL_ERROR" },
    ];

    for (const c of cases) {
      const res = errorResponse(c.err);
      expect(res.status).toBe(c.status);
      const body = await res.json();
      expect(body.error.code).toBe(c.code);
      expect(typeof body.error.message).toBe("string");
    }
  });

  it("validates GET /api/tracks/search query parameters", async () => {
    const missingQ = new NextRequest("http://localhost:3000/api/tracks/search");
    const resMissing = await searchTracksGet(missingQ);
    expect(resMissing.status).toBe(400);
    const bodyMissing = await resMissing.json();
    expect(bodyMissing.error.code).toBe("VALIDATION_ERROR");

    const badLimit = new NextRequest(
      "http://localhost:3000/api/tracks/search?q=tulus&limit=99"
    );
    const resLimit = await searchTracksGet(badLimit);
    expect(resLimit.status).toBe(400);
    const bodyLimit = await resLimit.json();
    expect(bodyLimit.error.code).toBe("VALIDATION_ERROR");
  });

  it("returns verified tracks from GET /api/tracks/search via iTunes", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          resultCount: 1,
          results: [
            {
              trackId: 123456,
              trackName: "Hati-Hati di Jalan",
              artistName: "Tulus",
              collectionName: "Manusia",
              artworkUrl100: "https://is1-ssl.mzstatic.com/image/thumb/x/100x100bb.jpg",
              previewUrl: "https://audio-ssl.itunes.apple.com/preview.m4a",
              trackTimeMillis: 242000,
              trackViewUrl: "https://music.apple.com/id/album/123456",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const req = new NextRequest(
      "http://localhost:3000/api/tracks/search?q=Tulus%20Hati-Hati%20di%20Jalan&limit=5"
    );
    const res = await searchTracksGet(req);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.source).toBe("itunes");
    expect(body.total).toBe(1);
    expect(body.tracks[0]).toMatchObject({
      id: "itunes-123456",
      title: "Hati-Hati di Jalan",
      artist: "Tulus",
      artworkUrl: "https://is1-ssl.mzstatic.com/image/thumb/x/600x600bb.jpg",
      verified: true,
      source: "itunes",
    });
  });

  it("rejects invalid JSON and empty payloads on POST endpoints with 400 VALIDATION_ERROR", async () => {
    const badJsonReq = new NextRequest("http://localhost:3000/api/vibes/suggest", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.1" },
      body: "{not-json",
    });
    const resBadJson = await suggestVibesPost(badJsonReq);
    expect(resBadJson.status).toBe(400);
    expect((await resBadJson.json()).error.code).toBe("VALIDATION_ERROR");

    const emptyGenerateReq = new NextRequest(
      "http://localhost:3000/api/playlists/generate",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.2" },
        body: JSON.stringify({}),
      }
    );
    const resEmptyGen = await generatePlaylistPost(emptyGenerateReq);
    expect(resEmptyGen.status).toBe(400);
    expect((await resEmptyGen.json()).error.code).toBe("VALIDATION_ERROR");

    const tooManyTracksReq = new NextRequest(
      "http://localhost:3000/api/playlists/generate",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.3" },
        body: JSON.stringify({ prompt: "galau", trackCount: 40 }),
      }
    );
    const resTooMany = await generatePlaylistPost(tooManyTracksReq);
    expect(resTooMany.status).toBe(400);
    expect((await resTooMany.json()).error.code).toBe("VALIDATION_ERROR");

    const badRefineReq = new NextRequest(
      "http://localhost:3000/api/playlists/refine",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.4" },
        body: JSON.stringify({ instruction: "x" }),
      }
    );
    const resBadRefine = await refinePlaylistPost(badRefineReq);
    expect(resBadRefine.status).toBe(400);
    expect((await resBadRefine.json()).error.code).toBe("VALIDATION_ERROR");
  });

  it("enforces per-IP rate limiting with 429 RATE_LIMITED and Retry-After", async () => {
    const ip = "203.0.113.55";
    for (let i = 0; i < 20; i++) {
      const req = new NextRequest("http://localhost:3000/api/playlists/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
        body: JSON.stringify({}),
      });
      const res = await generatePlaylistPost(req);
      expect(res.status).toBe(400);
    }

    const blockedReq = new NextRequest("http://localhost:3000/api/playlists/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify({ prompt: "playlist galau" }),
    });
    const blockedRes = await generatePlaylistPost(blockedReq);
    expect(blockedRes.status).toBe(429);
    expect(blockedRes.headers.get("Retry-After")).toBeTruthy();
    const body = await blockedRes.json();
    expect(body.error.code).toBe("RATE_LIMITED");
    expect(body.error.message).toContain("perangkatmu");
  });
});
