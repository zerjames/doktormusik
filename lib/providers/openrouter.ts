import type { z } from "zod";
import {
  aiTimeoutError,
  aiUpstreamError,
  internalError,
  rateLimitError,
} from "@/lib/http/errors";

export const OPENROUTER_ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";

export const DEFAULT_FREE_MODELS = [
  "openrouter/free",
  "google/gemini-2.0-flash-exp:free",
  "meta-llama/llama-3.3-70b-instruct:free",
  "qwen/qwen-2.5-72b-instruct:free",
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
  const candidates = [
    configured || "openrouter/free",
    ...DEFAULT_FREE_MODELS,
  ];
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

function findBalancedJsonSnippet(input: string): string | null {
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
          try {
            JSON.parse(slice);
            return slice;
          } catch {
            break;
          }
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

  // 1. Direct JSON parse
  try {
    return JSON.parse(trimmed);
  } catch {
    // continue to fenced/prose extraction
  }

  // 2. Markdown code fences (```json ... ``` or ``` ... ```)
  const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  while ((match = fenceRegex.exec(trimmed)) !== null) {
    const candidate = match[1]?.trim();
    if (!candidate) continue;
    try {
      return JSON.parse(candidate);
    } catch {
      const balanced = findBalancedJsonSnippet(candidate);
      if (balanced) {
        return JSON.parse(balanced);
      }
    }
  }

  // 3. Prose surrounding JSON object or array
  const balanced = findBalancedJsonSnippet(trimmed);
  if (balanced) {
    return JSON.parse(balanced);
  }

  throw new Error("Could not extract valid JSON from model response.");
}

interface OpenRouterCompletionResponse {
  model?: string;
  choices?: Array<{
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
    throw internalError("AI service is not configured on the server.");
  }

  const siteUrl = process.env.OPENROUTER_SITE_URL?.trim() || "http://localhost:3000";
  const appName = process.env.OPENROUTER_APP_NAME?.trim() || "doktormusik";
  const modelChain =
    options.models && options.models.length > 0
      ? options.models
      : buildFreeModelChain();
  const timeoutMs = options.timeoutMs ?? 20_000;
  const fetchImpl = options.fetchFn ?? fetch;

  let attempts = 0;
  let rateLimitedCount = 0;
  let timeoutCount = 0;
  const failureSummaries: string[] = [];

  for (const model of modelChain) {
    attempts++;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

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
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          throw aiUpstreamError(
            "AI provider authentication failed. Check server credentials."
          );
        }

        if (response.status === 429) {
          rateLimitedCount++;
        }

        failureSummaries.push(`${model}: HTTP ${response.status}`);

        if (isRetriableStatus(response.status)) {
          continue;
        }

        throw aiUpstreamError(
          "AI provider rejected the request unexpectedly."
        );
      }

      const payload = (await response.json()) as OpenRouterCompletionResponse;
      if (payload.error) {
        failureSummaries.push(`${model}: upstream error payload`);
        continue;
      }

      const rawText = readMessageContent(payload);
      if (!rawText) {
        failureSummaries.push(`${model}: empty response`);
        continue;
      }

      const extracted = extractJsonFromText(rawText);
      const validated = options.schema.safeParse(extracted);
      if (!validated.success) {
        failureSummaries.push(`${model}: schema validation failed`);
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
        failureSummaries.push(`${model}: timeout`);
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

  if (rateLimitedCount > 0 && rateLimitedCount === attempts) {
    throw rateLimitError(
      "Free AI models are currently rate-limited. Please try again shortly."
    );
  }

  if (timeoutCount > 0 && timeoutCount === attempts) {
    throw aiTimeoutError(
      "AI playlist curation timed out across all fallback models."
    );
  }

  throw aiUpstreamError(
    "Unable to generate a valid response from AI models right now.",
    { attemptedModels: modelChain.length, failures: failureSummaries }
  );
}
