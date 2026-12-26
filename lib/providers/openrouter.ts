import type { z } from "zod";
import {
  aiTimeoutError,
  aiUpstreamError,
  internalError,
  rateLimitError,
} from "@/lib/http/errors";

export const OPENROUTER_ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";

export const DEFAULT_FREE_MODELS = [
  "google/gemma-4-26b-a4b-it:free",
  "google/gemma-4-31b-it:free",
  "nvidia/nemotron-3.5-super-vl:free",
  "openrouter/free",
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
  "nvidia/nemotron-3.5-lightning:free",
] as const;

export interface OpenRouterMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface OpenRouterStructuredOptions<T> {
  messages: OpenRouterMessage[];
  schema: z.ZodType<T>;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  totalTimeoutMs?: number;
  /** Optional delay (ms) before launching a hedged backup model in parallel if the primary is still pending */
  hedgeAfterMs?: number;
  models?: string[];
  fetchFn?: typeof fetch;
}

export interface OpenRouterStructuredResult<T> {
  data: T;
  model: string;
  attempts: number;
}

export function buildFreeModelChain(preferredModel?: string): string[] {
  const configured = preferredModel?.trim() || process.env.OPENROUTER_MODEL?.trim();
  const candidates =
    configured && configured !== "openrouter/free"
      ? [configured, ...DEFAULT_FREE_MODELS]
      : [...DEFAULT_FREE_MODELS];
  const seen = new Set<string>();
  const chain: string[] = [];

  for (const model of candidates) {
    const trimmed = model.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    chain.push(trimmed);
  }

  return chain;
}

function sanitizeJsonCandidate(input: string): string {
  // Remove trailing commas before closing object/array braces
  return input.replace(/,\s*([}\]])/g, "$1");
}

function tryParseJson(candidate: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(candidate) };
  } catch {
    const sanitized = sanitizeJsonCandidate(candidate);
    if (sanitized !== candidate) {
      try {
        return { ok: true, value: JSON.parse(sanitized) };
      } catch {
        return { ok: false };
      }
    }
    return { ok: false };
  }
}

function findBalancedJsonSnippet(input: string): unknown | null {
  const startCandidates: number[] = [];
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === "{" || ch === "[") {
      startCandidates.push(i);
    }
  }

  for (const start of startCandidates) {
    const opener = input[start];
    const closer = opener === "{" ? "}" : "]";
    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let i = start; i < input.length; i++) {
      const ch = input[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }

      if (ch === '"') {
        inString = true;
        continue;
      }

      if (ch === opener) {
        depth++;
      } else if (ch === closer) {
        depth--;
        if (depth === 0) {
          const slice = input.slice(start, i + 1);
          const parsed = tryParseJson(slice);
          if (parsed.ok) {
            return parsed.value;
          }
          break;
        }
      }
    }
  }

  return null;
}

export function extractJsonFromText(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error("Empty model response.");
  }

  // 1. Direct JSON parse (with trailing-comma recovery)
  const direct = tryParseJson(trimmed);
  if (direct.ok) {
    return direct.value;
  }

  // 2. Markdown code fences (```json ... ``` or ``` ... ```)
  const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  while ((match = fenceRegex.exec(trimmed)) !== null) {
    const candidate = match[1]?.trim();
    if (!candidate) continue;
    const parsedFence = tryParseJson(candidate);
    if (parsedFence.ok) {
      return parsedFence.value;
    }
    const balanced = findBalancedJsonSnippet(candidate);
    if (balanced !== null) {
      return balanced;
    }
  }

  // 3. Prose surrounding JSON object or array
  const balanced = findBalancedJsonSnippet(trimmed);
  if (balanced !== null) {
    return balanced;
  }

  throw new Error("Could not extract valid JSON from model response.");
}

interface OpenRouterCompletionResponse {
  model?: string;
  choices?: Array<{
    finish_reason?: string | null;
    message?: {
      content?:
        | string
        | Array<{ type?: string; text?: string }>
        | null;
    };
  }>;
  error?: {
    message?: string;
    code?: number | string;
  };
}

function readMessageContent(payload: OpenRouterCompletionResponse): string {
  const content = payload.choices?.[0]?.message?.content;
  if (typeof content === "string") {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part?.text === "string" ? part.text : ""))
      .join("\n")
      .trim();
  }
  return "";
}

function isRetriableStatus(status: number): boolean {
  return (
    status === 400 ||
    status === 402 ||
    status === 404 ||
    status === 408 ||
    status === 429 ||
    (status >= 500 && status <= 599)
  );
}

export async function callOpenRouterStructured<T>(
  options: OpenRouterStructuredOptions<T>
): Promise<OpenRouterStructuredResult<T>> {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) {
    throw internalError(
      "Layanan AI belum dikonfigurasi di server (OPENROUTER_API_KEY belum diatur)."
    );
  }

  const siteUrl = process.env.OPENROUTER_SITE_URL?.trim() || "http://localhost:3000";
  const appName = process.env.OPENROUTER_APP_NAME?.trim() || "doktormusik";
  const modelChain =
    options.models && options.models.length > 0
      ? options.models
      : buildFreeModelChain();
  const perAttemptTimeoutMs = options.timeoutMs ?? 28_000;
  const totalBudgetMs =
    options.totalTimeoutMs ?? Math.max(48_000, perAttemptTimeoutMs);
  const deadline = Date.now() + totalBudgetMs;
  const fetchImpl = options.fetchFn ?? fetch;

  let attempts = 0;
  let rateLimitedCount = 0;
  let timeoutCount = 0;
  const failureSummaries: string[] = [];

  type AttemptOutcome =
    | { ok: true; result: OpenRouterStructuredResult<T> }
    | { ok: false; fatal?: Error; rateLimited?: boolean; timedOut?: boolean; summary: string };

  const runAttempt = async (
    model: string,
    attemptTimeout: number,
    externalSignal?: AbortSignal
  ): Promise<AttemptOutcome> => {
    const controller = new AbortController();
    const onExternalAbort = () => controller.abort();
    externalSignal?.addEventListener("abort", onExternalAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), attemptTimeout);

    try {
      const response = await fetchImpl(OPENROUTER_ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": siteUrl,
          "X-Title": appName,
        },
        body: JSON.stringify({
          model,
          messages: options.messages,
          temperature: options.temperature ?? 0.7,
          max_tokens: options.maxTokens ?? 2200,
          // Prevent reasoning-enabled free models from burning max_tokens on hidden thoughts
          reasoning: { effort: "none" },
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          return {
            ok: false,
            fatal: aiUpstreamError(
              "Autentikasi ke layanan AI (OpenRouter) gagal. Periksa API key di pengaturan server."
            ),
            summary: `${model}: HTTP ${response.status}`,
          };
        }

        if (isRetriableStatus(response.status)) {
          return {
            ok: false,
            rateLimited: response.status === 429,
            summary: `${model}: HTTP ${response.status}`,
          };
        }

        return {
          ok: false,
          fatal: aiUpstreamError(
            "Layanan AI menolak permintaan secara tidak terduga."
          ),
          summary: `${model}: HTTP ${response.status}`,
        };
      }

      const payload = (await response.json()) as OpenRouterCompletionResponse;
      if (payload.error) {
        return { ok: false, summary: `${model}: upstream error payload` };
      }

      const rawText = readMessageContent(payload);
      if (!rawText) {
        const finishReason = payload.choices?.[0]?.finish_reason ?? "empty";
        return { ok: false, summary: `${model}: empty response (${finishReason})` };
      }

      const extracted = extractJsonFromText(rawText);
      const validated = options.schema.safeParse(extracted);
      if (!validated.success) {
        const firstIssue = validated.error.issues[0];
        return {
          ok: false,
          summary: `${model}: schema validation failed (${firstIssue?.path.join(".") || "root"}: ${firstIssue?.message ?? "invalid"})`,
        };
      }

      return {
        ok: true,
        result: {
          data: validated.data,
          model: payload.model?.trim() || model,
          attempts,
        },
      };
    } catch (err) {
      if (err instanceof Error && err.name === "AppError") {
        return { ok: false, fatal: err, summary: `${model}: ${err.message}` };
      }
      if (err instanceof Error && err.name === "AbortError") {
        return {
          ok: false,
          timedOut: true,
          summary: `${model}: timeout (${attemptTimeout}ms)`,
        };
      }
      return {
        ok: false,
        summary: `${model}: ${err instanceof Error ? err.message : "unknown error"}`,
      };
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener("abort", onExternalAbort);
    }
  };

  const hedgeAfterMs = options.hedgeAfterMs;
  let index = 0;

  while (index < modelChain.length) {
    const remainingMs = deadline - Date.now();
    if (attempts > 0 && remainingMs < 2_000) {
      failureSummaries.push(`${modelChain[index]}: skipped (time budget exhausted)`);
      break;
    }

    const primaryModel = modelChain[index];
    index++;
    attempts++;

    const attemptTimeout = Math.max(10, Math.min(perAttemptTimeoutMs, remainingMs));

    // When hedging is enabled and another model is available, launch a backup if primary takes > hedgeAfterMs
    if (
      hedgeAfterMs &&
      hedgeAfterMs > 0 &&
      index < modelChain.length &&
      attemptTimeout > hedgeAfterMs + 2_000
    ) {
      const winnerAbort = new AbortController();
      const primaryPromise = runAttempt(primaryModel, attemptTimeout, winnerAbort.signal);

      let hedgeTimer: ReturnType<typeof setTimeout> | undefined;
      const raceFirst = await Promise.race([
        primaryPromise.then((outcome) => ({ kind: "primary" as const, outcome })),
        new Promise<{ kind: "hedge" }>((resolve) => {
          hedgeTimer = setTimeout(() => resolve({ kind: "hedge" }), hedgeAfterMs);
        }),
      ]);
      if (hedgeTimer) clearTimeout(hedgeTimer);

      if (raceFirst.kind === "primary") {
        const outcome = raceFirst.outcome;
        if (outcome.ok) {
          return { ...outcome.result, attempts };
        }
        if (outcome.fatal) throw outcome.fatal;
        if (outcome.rateLimited) rateLimitedCount++;
        if (outcome.timedOut) timeoutCount++;
        failureSummaries.push(outcome.summary);
        continue;
      }

      // Primary is still pending after hedgeAfterMs -> fire next model in parallel!
      const backupModel = modelChain[index];
      index++;
      attempts++;
      const backupTimeout = Math.max(
        10,
        Math.min(perAttemptTimeoutMs, deadline - Date.now())
      );
      const backupPromise = runAttempt(backupModel, backupTimeout, winnerAbort.signal);

      const outcomes = await new Promise<
        | { won: true; result: OpenRouterStructuredResult<T> }
        | { won: false; list: AttemptOutcome[] }
      >((resolve) => {
        const failed: AttemptOutcome[] = [];
        let settled = false;

        const onDone = (outcome: AttemptOutcome) => {
          if (settled) return;
          if (outcome.ok) {
            settled = true;
            winnerAbort.abort();
            resolve({ won: true, result: outcome.result });
            return;
          }
          failed.push(outcome);
          if (failed.length === 2) {
            settled = true;
            resolve({ won: false, list: failed });
          }
        };

        void primaryPromise.then(onDone);
        void backupPromise.then(onDone);
      });

      if (outcomes.won) {
        return { ...outcomes.result, attempts };
      }

      for (const fail of outcomes.list) {
        if (!fail.ok) {
          if (fail.fatal) throw fail.fatal;
          if (fail.rateLimited) rateLimitedCount++;
          if (fail.timedOut) timeoutCount++;
          failureSummaries.push(fail.summary);
        }
      }
      continue;
    }

    const outcome = await runAttempt(primaryModel, attemptTimeout);
    if (outcome.ok) {
      return { ...outcome.result, attempts };
    }
    if (outcome.fatal) throw outcome.fatal;
    if (outcome.rateLimited) rateLimitedCount++;
    if (outcome.timedOut) timeoutCount++;
    failureSummaries.push(outcome.summary);
  }

  console.warn("[doktormusik] OpenRouter fallback chain exhausted:", {
    attempts,
    failures: failureSummaries,
  });

  if (rateLimitedCount > 0 && rateLimitedCount === attempts) {
    throw rateLimitError(
      "Model AI gratis sedang padat sementara. Tunggu beberapa detik lalu coba racik lagi."
    );
  }

  if (timeoutCount > 0 && timeoutCount === attempts) {
    throw aiTimeoutError(
      "Kurator AI terlalu lama merespons. Coba racik ulang atau kurangi jumlah lagu."
    );
  }

  throw aiUpstreamError(
    "Layanan kurator AI gratis sedang terkendala. Klik Coba Lagi untuk mencoba model cadangan.",
    { attemptedModels: attempts, failures: failureSummaries }
  );
}
