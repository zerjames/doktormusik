import type { SearchTrack, Track, TrackPhase } from "@/lib/types/playlist";

const ITUNES_SEARCH_ENDPOINT = "https://itunes.apple.com/search";
const ITUNES_TIMEOUT_MS = 3_500;
const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;
const MAX_CONCURRENT_REQUESTS = 6;

interface ItunesRawTrack {
  trackId?: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  artworkUrl100?: string;
  artworkUrl60?: string;
  previewUrl?: string;
  trackTimeMillis?: number;
  trackViewUrl?: string;
}

interface ItunesSearchApiResponse {
  resultCount?: number;
  results?: ItunesRawTrack[];
}

interface CacheEntry {
  tracks: SearchTrack[];
  expiresAt: number;
}

const searchCache = new Map<string, CacheEntry>();

// Simple concurrency semaphore (max 3 in-flight iTunes requests)
let activeCount = 0;
const waitQueue: Array<() => void> = [];

async function withItunesConcurrency<T>(fn: () => Promise<T>): Promise<T> {
  if (activeCount >= MAX_CONCURRENT_REQUESTS) {
    await new Promise<void>((resolve) => {
      waitQueue.push(resolve);
    });
  }
  activeCount++;
  try {
    return await fn();
  } finally {
    activeCount--;
    const next = waitQueue.shift();
    if (next) next();
  }
}

export function buildSpotifySearchUrl(artist: string, title: string): string {
  const query = `${artist} ${title}`.trim();
  return `https://open.spotify.com/search/${encodeURIComponent(query)}`;
}

export function upgradeItunesArtworkUrl(url?: string | null): string | null {
  if (!url) return null;
  return url.replace(/\d+x\d+bb\./i, "600x600bb.");
}

function normalizeCompareText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\((?:feat|ft|with|remaster|live|official|audio|video|version|edit)[^)]*\)/gi, " ")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function mapItunesResult(item: ItunesRawTrack): SearchTrack | null {
  if (!item.trackId || !item.trackName || !item.artistName) {
    return null;
  }

  const title = item.trackName.trim();
  const artist = item.artistName.trim();
  const artworkUrl = upgradeItunesArtworkUrl(
    item.artworkUrl100 ?? item.artworkUrl60 ?? null
  );

  return {
    id: `itunes-${item.trackId}`,
    title,
    artist,
    album: item.collectionName?.trim() || null,
    artworkUrl,
    previewUrl: item.previewUrl?.trim() || null,
    durationMs:
      typeof item.trackTimeMillis === "number" && item.trackTimeMillis > 0
        ? item.trackTimeMillis
        : null,
    verified: true,
    source: "itunes",
    externalUrls: {
      spotify: buildSpotifySearchUrl(artist, title),
      ...(item.trackViewUrl ? { appleMusic: item.trackViewUrl } : {}),
    },
  };
}

function pruneCacheIfNeeded(now: number): void {
  if (searchCache.size < MAX_CACHE_ENTRIES) return;
  for (const [key, entry] of searchCache.entries()) {
    if (entry.expiresAt <= now) {
      searchCache.delete(key);
    }
  }
  if (searchCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = searchCache.keys().next().value;
    if (firstKey) searchCache.delete(firstKey);
  }
}

async function fetchItunesRaw(
  query: string,
  limit: number,
  country: "ID" | "US",
  fetchFn: typeof fetch = fetch
): Promise<SearchTrack[]> {
  const normalizedQuery = query.trim().toLowerCase();
  const cacheKey = `${country}:${limit}:${normalizedQuery}`;
  const now = Date.now();

  const cached = searchCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.tracks;
  }

  const params = new URLSearchParams({
    term: query.trim(),
    media: "music",
    entity: "song",
    country,
    limit: String(limit),
  });

  const tracks = await withItunesConcurrency(async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ITUNES_TIMEOUT_MS);

    try {
      const response = await fetchFn(
        `${ITUNES_SEARCH_ENDPOINT}?${params.toString()}`,
        {
          method: "GET",
          headers: { Accept: "application/json" },
          signal: controller.signal,
        }
      );

      if (!response.ok) {
        return [];
      }

      const payload = (await response.json()) as ItunesSearchApiResponse;
      const results = Array.isArray(payload.results) ? payload.results : [];
      return results
        .map(mapItunesResult)
        .filter((track): track is SearchTrack => track !== null);
    } catch {
      return [];
    } finally {
      clearTimeout(timer);
    }
  });

  if (tracks.length > 0) {
    pruneCacheIfNeeded(now);
    searchCache.set(cacheKey, {
      tracks,
      expiresAt: now + CACHE_TTL_MS,
    });
  }

  return tracks;
}

export async function searchItunesTracks(
  query: string,
  limit = 8,
  fetchFn: typeof fetch = fetch
): Promise<SearchTrack[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const safeLimit = Math.min(20, Math.max(1, Math.floor(limit)));
  const idResults = await fetchItunesRaw(trimmed, safeLimit, "ID", fetchFn);
  if (idResults.length > 0) {
    return idResults.slice(0, safeLimit);
  }

  const usResults = await fetchItunesRaw(trimmed, safeLimit, "US", fetchFn);
  return usResults.slice(0, safeLimit);
}

function scoreTrackMatch(
  candidate: SearchTrack,
  targetTitle: string,
  targetArtist: string
): number {
  const candTitle = normalizeCompareText(candidate.title);
  const candArtist = normalizeCompareText(candidate.artist);
  const wantTitle = normalizeCompareText(targetTitle);
  const wantArtist = normalizeCompareText(targetArtist);

  let score = 0;

  if (candTitle === wantTitle) {
    score += 50;
  } else if (candTitle.includes(wantTitle) || wantTitle.includes(candTitle)) {
    score += 30;
  } else {
    const wantWords = wantTitle.split(" ").filter(Boolean);
    const matchedWords = wantWords.filter((w) => candTitle.includes(w));
    if (wantWords.length > 0) {
      score += Math.round((matchedWords.length / wantWords.length) * 20);
    }
  }

  if (candArtist === wantArtist) {
    score += 45;
  } else if (candArtist.includes(wantArtist) || wantArtist.includes(candArtist)) {
    score += 30;
  } else {
    const artistWords = wantArtist.split(" ").filter(Boolean);
    const matchedArtistWords = artistWords.filter((w) => candArtist.includes(w));
    if (artistWords.length > 0) {
      score += Math.round((matchedArtistWords.length / artistWords.length) * 20);
    }
  }

  // Penalize karaoke / tribute / instrumental covers unless requested
  const rawLower = `${candidate.title} ${candidate.artist}`.toLowerCase();
  const targetLower = `${targetTitle} ${targetArtist}`.toLowerCase();
  for (const noisy of ["karaoke", "tribute", "lullaby", "8-bit", "ringtone"]) {
    if (rawLower.includes(noisy) && !targetLower.includes(noisy)) {
      score -= 40;
    }
  }

  if (candidate.previewUrl) score += 3;
  if (candidate.artworkUrl) score += 2;

  return score;
}

function pickBestMatch(
  candidates: SearchTrack[],
  title: string,
  artist: string
): SearchTrack | null {
  let best: SearchTrack | null = null;
  let bestScore = -Infinity;

  for (const candidate of candidates) {
    const score = scoreTrackMatch(candidate, title, artist);
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }

  // Require reasonable confidence so we don't attach a completely unrelated song
  return bestScore >= 35 ? best : null;
}

export async function lookupItunesTrack(
  title: string,
  artist: string,
  fetchFn: typeof fetch = fetch
): Promise<SearchTrack | null> {
  const term = `${artist} ${title}`.trim();
  if (!term) return null;

  const idCandidates = await fetchItunesRaw(term, 5, "ID", fetchFn);
  const idBest = pickBestMatch(idCandidates, title, artist);
  if (idBest) return idBest;

  const usCandidates = await fetchItunesRaw(term, 5, "US", fetchFn);
  return pickBestMatch(usCandidates, title, artist);
}

export function createFallbackTrack(params: {
  title: string;
  artist: string;
  phase: TrackPhase;
  reason: string;
}): Track {
  const slug = normalizeCompareText(`${params.artist}-${params.title}`)
    .replace(/\s+/g, "-")
    .slice(0, 48);

  return {
    id: `fallback-${slug || "track"}`,
    title: params.title.trim(),
    artist: params.artist.trim(),
    album: null,
    artworkUrl: null,
    previewUrl: null,
    durationMs: null,
    phase: params.phase,
    reason: params.reason.trim() || "Selected to match your playlist vibe.",
    verified: false,
    source: "fallback",
    externalUrls: {
      spotify: buildSpotifySearchUrl(params.artist, params.title),
    },
  };
}

export function clearItunesCache(): void {
  searchCache.clear();
}
