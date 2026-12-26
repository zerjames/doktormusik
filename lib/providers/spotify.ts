import type { SearchTrack } from "@/lib/types/playlist";
import { buildSpotifySearchUrl } from "@/lib/providers/itunes";

const SPOTIFY_TOKEN_ENDPOINT = "https://accounts.spotify.com/api/token";
const SPOTIFY_SEARCH_ENDPOINT = "https://api.spotify.com/v1/search";
const SPOTIFY_TIMEOUT_MS = 5_000;

interface SpotifyTokenCache {
  accessToken: string;
  expiresAt: number;
}

interface SpotifyTrackItem {
  id?: string;
  name?: string;
  artists?: Array<{ name?: string }>;
  album?: {
    name?: string;
    images?: Array<{ url?: string; width?: number }>;
  };
  preview_url?: string | null;
  duration_ms?: number;
  external_urls?: {
    spotify?: string;
  };
}

interface SpotifySearchApiResponse {
  tracks?: {
    items?: SpotifyTrackItem[];
  };
}

let tokenCache: SpotifyTokenCache | null = null;

export function isSpotifyConfigured(): boolean {
  return Boolean(
    process.env.SPOTIFY_CLIENT_ID?.trim() &&
      process.env.SPOTIFY_CLIENT_SECRET?.trim()
  );
}

async function getSpotifyAccessToken(
  fetchFn: typeof fetch = fetch
): Promise<string | null> {
  if (!isSpotifyConfigured()) return null;

  const now = Date.now();
  if (tokenCache && tokenCache.expiresAt > now) {
    return tokenCache.accessToken;
  }

  const clientId = process.env.SPOTIFY_CLIENT_ID!.trim();
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET!.trim();
  const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SPOTIFY_TIMEOUT_MS);

  try {
    const response = await fetchFn(SPOTIFY_TOKEN_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "grant_type=client_credentials",
      signal: controller.signal,
    });

    if (!response.ok) {
      return null;
    }

    const payload = (await response.json()) as {
      access_token?: string;
      expires_in?: number;
    };

    if (!payload.access_token) {
      return null;
    }

    const ttlMs = Math.max(60, (payload.expires_in ?? 3600) - 60) * 1000;
    tokenCache = {
      accessToken: payload.access_token,
      expiresAt: now + ttlMs,
    };
    return tokenCache.accessToken;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function mapSpotifyTrack(item: SpotifyTrackItem): SearchTrack | null {
  if (!item.id || !item.name) return null;
  const artistNames = (item.artists ?? [])
    .map((a) => a.name?.trim())
    .filter((name): name is string => Boolean(name));

  if (artistNames.length === 0) return null;

  const title = item.name.trim();
  const artist = artistNames.join(", ");
  const artworkUrl = item.album?.images?.[0]?.url ?? null;

  return {
    id: `spotify-${item.id}`,
    title,
    artist,
    album: item.album?.name?.trim() || null,
    artworkUrl,
    previewUrl: item.preview_url ?? null,
    durationMs:
      typeof item.duration_ms === "number" && item.duration_ms > 0
        ? item.duration_ms
        : null,
    verified: true,
    source: "spotify",
    externalUrls: {
      spotify:
        item.external_urls?.spotify?.trim() ||
        buildSpotifySearchUrl(artist, title),
    },
  };
}

export async function searchSpotifyTracks(
  query: string,
  limit = 8,
  fetchFn: typeof fetch = fetch
): Promise<SearchTrack[]> {
  if (!isSpotifyConfigured()) return [];

  const token = await getSpotifyAccessToken(fetchFn);
  if (!token) return [];

  const safeLimit = Math.min(20, Math.max(1, Math.floor(limit)));
  const params = new URLSearchParams({
    q: query.trim(),
    type: "track",
    market: "ID",
    limit: String(safeLimit),
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SPOTIFY_TIMEOUT_MS);

  try {
    const response = await fetchFn(
      `${SPOTIFY_SEARCH_ENDPOINT}?${params.toString()}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
        },
        signal: controller.signal,
      }
    );

    if (!response.ok) {
      if (response.status === 401) {
        tokenCache = null;
      }
      return [];
    }

    const payload = (await response.json()) as SpotifySearchApiResponse;
    const items = payload.tracks?.items ?? [];
    return items
      .map(mapSpotifyTrack)
      .filter((track): track is SearchTrack => track !== null)
      .slice(0, safeLimit);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export async function lookupSpotifyTrack(
  title: string,
  artist: string,
  fetchFn: typeof fetch = fetch
): Promise<SearchTrack | null> {
  if (!isSpotifyConfigured()) return null;

  const query = `track:${title.trim()} artist:${artist.trim()}`;
  const results = await searchSpotifyTracks(query, 3, fetchFn);
  if (results.length > 0) {
    return results[0] ?? null;
  }

  const broad = await searchSpotifyTracks(`${artist} ${title}`.trim(), 3, fetchFn);
  return broad[0] ?? null;
}

export function clearSpotifyTokenCache(): void {
  tokenCache = null;
}
