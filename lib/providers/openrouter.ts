import type { z } from "zod";
import {
  aiTimeoutError,
  aiUpstreamError,
  internalError,
  rateLimitError,
} from "@/lib/http/errors";

export const OPENROUTER_ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";

/**
 * Active OpenRouter `:free` models diversified across independent providers.
 * Ordered with the most reliable non-congested model first so each request
 * consumes only 1 call against OpenRouter's free-tier daily/RPM quota.
 */
export const DEFAULT_FREE_MODELS = [
  "nvidia/nemotron-3.5-super-vl:free",
  "openrouter/free",
  "google/gemma-4-26b-a4b-it:free",
  "particle-ai/particle-1:free",
  "google/gemma-4-31b-it:free",
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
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
  /** Small delay (ms) between retries after temporary upstream 429 to avoid RPM bursts */
  retryJitterMs?: number;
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
    metadata?: {
      raw?: string;
    };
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

function isDailyQuotaLimitText(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower.includes("free-models-per-day") ||
    lower.includes("per day") ||
    lower.includes("daily limit") ||
    lower.includes("free_daily_limit")
  );
}

function parseResetRetryAfterSeconds(response: Response): number | undefined {
  const retryAfter = response.headers.get("retry-after");
  if (retryAfter) {
    const secs = Number.parseInt(retryAfter, 10);
    if (Number.isFinite(secs) && secs > 0) return secs;
  }

  const resetHeader = response.headers.get("x-ratelimit-reset");
  if (resetHeader) {
    const resetMs = Number.parseInt(resetHeader, 10);
    if (Number.isFinite(resetMs) && resetMs > Date.now()) {
      return Math.max(1, Math.ceil((resetMs - Date.now()) / 1000));
    }
  }

  return undefined;
}

async function readErrorBodyText(response: Response): Promise<string> {
  try {
    const text = await response.text();
    if (!text) return "";
    try {
      const parsed = JSON.parse(text) as OpenRouterCompletionResponse;
      const parts = [
        parsed.error?.message,
        parsed.error?.metadata?.raw,
      ].filter((p): p is string => typeof p === "string" && p.length > 0);
      return parts.length > 0 ? parts.join(" | ") : text;
    } catch {
      return text;
    }
  } catch {
    return "";
  }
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
  const perAttemptTimeoutMs = options.timeoutMs ?? 25_000;
  const totalBudgetMs =
    options.totalTimeoutMs ?? Math.max(48_000, perAttemptTimeoutMs);
  const retryJitterMs = options.retryJitterMs ?? 350;
  const deadline = Date.now() + totalBudgetMs;
  const fetchImpl = options.fetchFn ?? fetch;

  let attempts = 0;
  let rateLimitedCount = 0;
  let timeoutCount = 0;
  const failureSummaries: string[] = [];

  for (let i = 0; i < modelChain.length; i++) {
    const model = modelChain[i];
    const remainingMs = deadline - Date.now();
    if (attempts > 0 && remainingMs < 2_000) {
      failureSummaries.push(`${model}: skipped (time budget exhausted)`);
      break;
    }

    attempts++;
    const attemptTimeout = Math.max(10, Math.min(perAttemptTimeoutMs, remainingMs));
    const controller = new AbortController();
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
          throw aiUpstreamError(
            "Autentikasi ke layanan AI (OpenRouter) gagal. Periksa API key di pengaturan server."
          );
        }

        const errDetail = await readErrorBodyText(response);

        if (response.status === 429) {
          rateLimitedCount++;

          // Account-level daily free quota applies to ALL :free models — fail fast without burning further requests
          if (isDailyQuotaLimitText(errDetail)) {
            const retryAfterSeconds = parseResetRetryAfterSeconds(response);
            console.warn("[doktormusik] OpenRouter daily free quota reached:", {
              model,
              retryAfterSeconds,
            });
            throw rateLimitError(
              "Kuota harian model AI gratis OpenRouter (50 permintaan/hari) sudah habis. Kuota akan reset otomatis pada 00:00 UTC (07:00 WIB), atau tambahkan kredit/ganti API key OpenRouter di pengaturan server.",
              retryAfterSeconds
            );
          }

          failureSummaries.push(`${model}: HTTP 429`);
          if (i < modelChain.length - 1 && retryJitterMs > 0) {
            await new Promise((r) => setTimeout(r, retryJitterMs));
          }
          continue;
        }

        failureSummaries.push(`${model}: HTTP ${response.status}`);

        if (isRetriableStatus(response.status)) {
          continue;
        }

        throw aiUpstreamError(
          "Layanan AI menolak permintaan secara tidak terduga."
        );
      }

      const payload = (await response.json()) as OpenRouterCompletionResponse;
      if (payload.error) {
        failureSummaries.push(`${model}: upstream error payload`);
        continue;
      }

      const rawText = readMessageContent(payload);
      if (!rawText) {
        const finishReason = payload.choices?.[0]?.finish_reason ?? "empty";
        failureSummaries.push(`${model}: empty response (${finishReason})`);
        continue;
      }

      const extracted = extractJsonFromText(rawText);
      const validated = options.schema.safeParse(extracted);
      if (!validated.success) {
        const firstIssue = validated.error.issues[0];
        failureSummaries.push(
          `${model}: schema validation failed (${firstIssue?.path.join(".") || "root"}: ${firstIssue?.message ?? "invalid"})`
        );
        continue;
      }

      return {
        data: validated.data,
        model: payload.model?.trim() || model,
        attempts,
      };
    } catch (err) {
      if (err instanceof Error && err.name === "AppError") {
        throw err;
      }

      if (err instanceof Error && err.name === "AbortError") {
        timeoutCount++;
        failureSummaries.push(`${model}: timeout (${attemptTimeout}ms)`);
        continue;
      }

      failureSummaries.push(
        `${model}: ${err instanceof Error ? err.message : "unknown error"}`
      );
      continue;
    } finally {
      clearTimeout(timer);
    }
  }

  console.warn("[doktormusik] OpenRouter fallback chain exhausted:", {
    attempts,
    failures: failureSummaries,
  });

  if (rateLimitedCount > 0 && rateLimitedCount === attempts) {
    throw rateLimitError(
      "Model AI gratis sedang padat sementara di sisi penyedia. Tunggu beberapa detik lalu coba racik lagi."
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
