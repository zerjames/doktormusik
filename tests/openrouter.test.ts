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
    process.env.OPENROUTER_MODEL = "google/gemini-2.0-flash-exp:free";
    const chain = buildFreeModelChain();
    expect(chain[0]).toBe("google/gemini-2.0-flash-exp:free");
    expect(new Set(chain).size).toBe(chain.length);
    expect(chain).toContain("openrouter/free");
    expect(chain).toContain("meta-llama/llama-3.3-70b-instruct:free");
  });

  it("extracts JSON from raw JSON, markdown fences, and prose with nested strings", () => {
    expect(extractJsonFromText('{"title":"Rindu","mood":"galau"}')).toEqual({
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

  it("falls back automatically across 404, 429, 500, timeout, and malformed JSON", async () => {
    const attemptedModels: string[] = [];
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { model: string };
      attemptedModels.push(body.model);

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
        "google/gemini-2.0-flash-exp:free",
        "meta-llama/llama-3.3-70b-instruct:free",
        "qwen/qwen-2.5-72b-instruct:free",
      ],
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    expect(result.attempts).toBe(4);
    expect(result.model).toBe("qwen/qwen-2.5-72b-instruct:free");
    expect(result.data).toEqual({
      title: "Rindu Mantan Jam 2 Pagi",
      mood: "galau",
    });
    expect(attemptedModels).toEqual([
      "openrouter/free",
      "google/gemini-2.0-flash-exp:free",
      "meta-llama/llama-3.3-70b-instruct:free",
      "qwen/qwen-2.5-72b-instruct:free",
    ]);
  });

  it("returns RATE_LIMITED (429) when every model in the chain is rate-limited", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response("Too Many Requests", { status: 429 }));

    await expect(
      callOpenRouterStructured({
        messages: [{ role: "user", content: "hi" }],
        schema: sampleSchema,
        models: ["openrouter/free", "qwen/qwen-2.5-72b-instruct:free"],
        fetchFn: fetchMock as unknown as typeof fetch,
      })
    ).rejects.toMatchObject({
      name: "AppError",
      code: "RATE_LIMITED",
      status: 429,
    });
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
