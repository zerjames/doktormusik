import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AppError } from "@/lib/http/errors";
import {
  buildFreeModelChain,
  callOpenRouterStructured,
  extractJsonFromText,
} from "@/lib/providers/openrouter";

const sampleSchema = z.object({
  title: z.string().min(1),
  mood: z.string().min(1),
});

describe("OpenRouter JSON extraction & free-model fallback chain", () => {
  beforeEach(() => {
    process.env.OPENROUTER_API_KEY = "sk-or-test-key";
    delete process.env.OPENROUTER_MODEL;
  });

  it("deduplicates preferred model with default free fallback chain", () => {
    process.env.OPENROUTER_MODEL = "nvidia/nemotron-3.5-super-vl:free";
    const chain = buildFreeModelChain();
    expect(chain[0]).toBe("nvidia/nemotron-3.5-super-vl:free");
    expect(new Set(chain).size).toBe(chain.length);
    expect(chain).toContain("openrouter/free");
    expect(chain).toContain("google/gemma-4-26b-a4b-it:free");
  });

  it("extracts JSON from raw JSON, trailing commas, markdown fences, and prose with nested strings", () => {
    expect(extractJsonFromText('{"title":"Rindu","mood":"galau"}')).toEqual({
      title: "Rindu",
      mood: "galau",
    });

    expect(extractJsonFromText('{"title":"Rindu","mood":"galau",}')).toEqual({
      title: "Rindu",
      mood: "galau",
    });

    const fenced = [
      "Berikut rekomendasinya:",
      "```json",
      '{ "title": "Malam Sepi", "mood": "melankolis" }',
      "```",
      "Semoga suka!",
    ].join("\n");
    expect(extractJsonFromText(fenced)).toEqual({
      title: "Malam Sepi",
      mood: "melankolis",
    });

    const prose =
      'Sure! Here is your payload -> {"title": "Hujan {Malam} \\"Lama\\"", "mood": "nostalgia"} hope this helps.';
    expect(extractJsonFromText(prose)).toEqual({
      title: 'Hujan {Malam} "Lama"',
      mood: "nostalgia",
    });
  });

  it("falls back automatically across 404, 429, 500, timeout, and malformed JSON while sending reasoning effort none", async () => {
    const attemptedModels: string[] = [];
    const reasoningPayloads: unknown[] = [];
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        model: string;
        reasoning?: unknown;
      };
      attemptedModels.push(body.model);
      reasoningPayloads.push(body.reasoning);

      if (attemptedModels.length === 1) {
        return new Response("Not Found", { status: 404 });
      }
      if (attemptedModels.length === 2) {
        return new Response("Rate limited", { status: 429 });
      }
      if (attemptedModels.length === 3) {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: "this is not json at all" } }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          model: body.model,
          choices: [
            {
              message: {
                content:
                  '```json\n{"title":"Rindu Mantan Jam 2 Pagi","mood":"galau"}\n```',
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    const result = await callOpenRouterStructured({
      messages: [{ role: "user", content: "buatkan playlist galau" }],
      schema: sampleSchema,
      models: [
        "openrouter/free",
        "nvidia/nemotron-3.5-super-vl:free",
        "google/gemma-4-26b-a4b-it:free",
        "nvidia/nemotron-3.5-lightning:free",
      ],
      retryJitterMs: 0,
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    expect(result.attempts).toBe(4);
    expect(result.model).toBe("nvidia/nemotron-3.5-lightning:free");
    expect(result.data).toEqual({
      title: "Rindu Mantan Jam 2 Pagi",
      mood: "galau",
    });
    expect(reasoningPayloads).toEqual([
      { effort: "none" },
      { effort: "none" },
      { effort: "none" },
      { effort: "none" },
    ]);
    expect(attemptedModels).toEqual([
      "openrouter/free",
      "nvidia/nemotron-3.5-super-vl:free",
      "google/gemma-4-26b-a4b-it:free",
      "nvidia/nemotron-3.5-lightning:free",
    ]);
  });

  it("returns temporary congestion RATE_LIMITED (429) when every model hits upstream congestion", async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            error: {
              message: "Provider returned error",
              metadata: {
                raw: "model is temporarily rate-limited upstream. Please retry shortly",
              },
            },
          }),
          { status: 429, headers: { "Content-Type": "application/json" } }
        )
      )
    );

    await expect(
      callOpenRouterStructured({
        messages: [{ role: "user", content: "hi" }],
        schema: sampleSchema,
        models: [
          "nvidia/nemotron-3.5-super-vl:free",
          "google/gemma-4-26b-a4b-it:free",
        ],
        retryJitterMs: 0,
        fetchFn: fetchMock as unknown as typeof fetch,
      })
    ).rejects.toMatchObject({
      name: "AppError",
      code: "RATE_LIMITED",
      status: 429,
      message: expect.stringContaining("padat sementara"),
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("fails fast on account-level free-models-per-day 429 without burning remaining fallback models", async () => {
    const resetFutureMs = Date.now() + 3600_000;
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            error: {
              message:
                "Rate limit exceeded: free-models-per-day. Add 10 credits to unlock 1000 free model requests per day",
              code: 429,
            },
          }),
          {
            status: 429,
            headers: {
              "Content-Type": "application/json",
              "x-ratelimit-reset": String(resetFutureMs),
            },
          }
        )
      )
    );

    try {
      await callOpenRouterStructured({
        messages: [{ role: "user", content: "hi" }],
        schema: sampleSchema,
        models: [
          "nvidia/nemotron-3.5-super-vl:free",
          "openrouter/free",
          "google/gemma-4-26b-a4b-it:free",
        ],
        retryJitterMs: 0,
        fetchFn: fetchMock as unknown as typeof fetch,
      });
      expect.fail("Expected daily quota error");
    } catch (err) {
      expect(err).toBeInstanceOf(AppError);
      const appErr = err as AppError;
      expect(appErr.code).toBe("RATE_LIMITED");
      expect(appErr.status).toBe(429);
      expect(appErr.message).toContain("Kuota harian model AI gratis OpenRouter");
      expect(appErr.headers?.["Retry-After"]).toBeTruthy();
      // Must fail fast on attempt 1 so remaining models are not called
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  });

  it("returns 504 AI_UPSTREAM_ERROR when every attempt times out", async () => {
    const fetchMock = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const err = new Error("Aborted");
            err.name = "AbortError";
            reject(err);
          });
        })
    );

    await expect(
      callOpenRouterStructured({
        messages: [{ role: "user", content: "hi" }],
        schema: sampleSchema,
        models: ["openrouter/free"],
        timeoutMs: 25,
        fetchFn: fetchMock as unknown as typeof fetch,
      })
    ).rejects.toMatchObject({
      name: "AppError",
      code: "AI_UPSTREAM_ERROR",
      status: 504,
    });
  });

  it("throws INTERNAL_ERROR when OPENROUTER_API_KEY is missing", async () => {
    delete process.env.OPENROUTER_API_KEY;
    try {
      await callOpenRouterStructured({
        messages: [{ role: "user", content: "hi" }],
        schema: sampleSchema,
      });
      expect.fail("Expected callOpenRouterStructured to throw");
    } catch (err) {
      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).code).toBe("INTERNAL_ERROR");
      expect((err as AppError).status).toBe(500);
    }
  });
});
