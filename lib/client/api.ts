import type {
  ApiErrorResponse,
  ErrorCode,
  GeneratePlaylistRequest,
  GeneratePlaylistResponse,
  RefinePlaylistRequest,
  RefinePlaylistResponse,
  TrackSearchResponse,
  VibeSuggestRequest,
  VibeSuggestResponse,
} from "@/lib/types/playlist";

export type ClientErrorCode = ErrorCode | "NETWORK_ERROR";

export class ApiClientError extends Error {
  readonly code: ClientErrorCode;
  readonly status: number;
  readonly retryAfterSeconds?: number;
  readonly serverMessage?: string;

  constructor(params: {
    code: ClientErrorCode;
    status: number;
    message: string;
    retryAfterSeconds?: number;
    serverMessage?: string;
  }) {
    super(params.message);
    this.name = "ApiClientError";
    this.code = params.code;
    this.status = params.status;
    this.retryAfterSeconds = params.retryAfterSeconds;
    this.serverMessage = params.serverMessage;
  }
}

export interface FriendlyErrorCopy {
  title: string;
  description: string;
  canRetry: boolean;
}

export function getFriendlyErrorCopy(error: ApiClientError): FriendlyErrorCopy {
  switch (error.code) {
    case "VALIDATION_ERROR":
      return {
        title: "Masukan belum lengkap atau tidak sesuai",
        description:
          error.serverMessage ||
          "Pastikan kamu sudah mengisi deskripsi nuansa, memilih mood, atau menambahkan minimal satu lagu awal sebelum melanjutkan.",
        canRetry: true,
      };
    case "RATE_LIMITED": {
      const waitHint = error.retryAfterSeconds
        ? ` Coba lagi dalam sekitar ${error.retryAfterSeconds} detik.`
        : " Tunggu beberapa saat lalu coba lagi ya.";
      return {
        title: "Terlalu banyak permintaan dalam waktu singkat",
        description:
          error.serverMessage ||
          `Batas permintaan sementara tercapai agar layanan tetap stabil.${waitHint}`,
        canRetry: true,
      };
    }
    case "AI_UPSTREAM_ERROR":
      return {
        title: "Kurator AI sedang sibuk atau lambat merespons",
        description:
          error.serverMessage ||
          "Permintaan ke layanan kurasi musik sempat terputus atau melewati batas waktu. Klik Coba Lagi untuk meracik ulang.",
        canRetry: true,
      };
    case "NETWORK_ERROR":
      return {
        title: "Koneksi ke server terputus",
        description:
          "Periksa koneksi internetmu lalu klik Coba Lagi untuk mengirim permintaan ulang.",
        canRetry: true,
      };
    case "INTERNAL_ERROR":
    default:
      return {
        title: "Terjadi kendala di sisi server",
        description:
          error.serverMessage ||
          "Ada gangguan tak terduga saat memproses playlist-mu. Silakan coba beberapa saat lagi.",
        canRetry: true,
      };
  }
}

function isApiErrorResponse(value: unknown): value is ApiErrorResponse {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  if (!record.error || typeof record.error !== "object") return false;
  const errObj = record.error as Record<string, unknown>;
  return typeof errObj.code === "string" && typeof errObj.message === "string";
}

function extractRetryAfter(
  response: Response,
  details?: unknown
): number | undefined {
  const headerVal = response.headers.get("Retry-After");
  if (headerVal) {
    const parsed = Number.parseInt(headerVal, 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  if (details && typeof details === "object") {
    const rec = details as Record<string, unknown>;
    if (
      typeof rec.retryAfterSeconds === "number" &&
      Number.isFinite(rec.retryAfterSeconds) &&
      rec.retryAfterSeconds > 0
    ) {
      return Math.ceil(rec.retryAfterSeconds);
    }
  }
  return undefined;
}

async function requestJson<T>(
  url: string,
  init?: RequestInit
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new ApiClientError({
      code: "NETWORK_ERROR",
      status: 0,
      message: "Tidak dapat terhubung ke server.",
    });
  }

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok) {
    if (isApiErrorResponse(body)) {
      const retryAfterSeconds = extractRetryAfter(response, body.error.details);
      throw new ApiClientError({
        code: body.error.code,
        status: response.status,
        message: body.error.message,
        serverMessage: body.error.message,
        retryAfterSeconds,
      });
    }

    const fallbackCode: ClientErrorCode =
      response.status === 429
        ? "RATE_LIMITED"
        : response.status === 400
          ? "VALIDATION_ERROR"
          : response.status === 502 || response.status === 504
            ? "AI_UPSTREAM_ERROR"
            : "INTERNAL_ERROR";

    throw new ApiClientError({
      code: fallbackCode,
      status: response.status,
      message: `Permintaan gagal dengan kode ${response.status}.`,
      retryAfterSeconds: extractRetryAfter(response),
    });
  }

  return body as T;
}

export async function searchTracksApi(
  query: string,
  limit = 6,
  signal?: AbortSignal
): Promise<TrackSearchResponse> {
  const params = new URLSearchParams({
    q: query.trim(),
    limit: String(limit),
  });
  return requestJson<TrackSearchResponse>(`/api/tracks/search?${params.toString()}`, {
    method: "GET",
    signal,
  });
}

export async function suggestVibesApi(
  payload: VibeSuggestRequest,
  signal?: AbortSignal
): Promise<VibeSuggestResponse> {
  return requestJson<VibeSuggestResponse>("/api/vibes/suggest", {
    method: "POST",
    body: JSON.stringify(payload),
    signal,
  });
}

export async function generatePlaylistApi(
  payload: GeneratePlaylistRequest,
  signal?: AbortSignal
): Promise<GeneratePlaylistResponse> {
  return requestJson<GeneratePlaylistResponse>("/api/playlists/generate", {
    method: "POST",
    body: JSON.stringify(payload),
    signal,
  });
}

export async function refinePlaylistApi(
  payload: RefinePlaylistRequest,
  signal?: AbortSignal
): Promise<RefinePlaylistResponse> {
  return requestJson<RefinePlaylistResponse>("/api/playlists/refine", {
    method: "POST",
    body: JSON.stringify(payload),
    signal,
  });
}
