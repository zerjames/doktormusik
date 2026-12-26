export type LanguageOption = "id" | "en" | "mixed" | "any";

export type TrackPhase = "opening" | "peak" | "cooldown";

export type TrackSource = "spotify" | "itunes" | "fallback";

export type EnergyLevel = "low" | "medium" | "high";

export type ErrorCode =
  | "VALIDATION_ERROR"
  | "RATE_LIMITED"
  | "AI_UPSTREAM_ERROR"
  | "INTERNAL_ERROR";

export interface NormalizedVibe {
  mood: string;
  moods: string[];
  activity: string | null;
  language: LanguageOption;
  era: string | null;
  energy: EnergyLevel;
  vibeTags: string[];
  summary: string;
}

export interface VibeSuggestion {
  id: string;
  title: string;
  description: string;
  vibeTags: string[];
  moods: string[];
  energy: EnergyLevel;
  sampleArtists: string[];
}

export interface SeedTrackInput {
  id?: string;
  title: string;
  artist: string;
  album?: string | null;
  artworkUrl?: string | null;
  previewUrl?: string | null;
  durationMs?: number | null;
  source?: TrackSource;
}

export interface TrackExternalUrls {
  spotify: string;
  appleMusic?: string;
}

export interface SearchTrack {
  id: string;
  title: string;
  artist: string;
  album: string | null;
  artworkUrl: string | null;
  previewUrl: string | null;
  durationMs: number | null;
  verified: boolean;
  source: TrackSource;
  externalUrls: TrackExternalUrls;
}

export interface Track extends SearchTrack {
  phase: TrackPhase;
  reason: string;
}

export interface Playlist {
  id: string;
  title: string;
  description: string;
  vibeTags: string[];
  vibe: NormalizedVibe;
  tracks: Track[];
  createdAt: string;
}

export interface TrackSourceBreakdown {
  spotify: number;
  itunes: number;
  fallback: number;
}

export interface PlaylistMeta {
  model: string;
  provider: "openrouter";
  trackSourceBreakdown: TrackSourceBreakdown;
  verifiedCount: number;
  totalCount: number;
  generatedAt: string;
  changedTrackIds?: string[];
}

export interface ApiErrorResponse {
  error: {
    code: ErrorCode;
    message: string;
    details?: unknown;
  };
}

// 1. GET /api/tracks/search
export interface TrackSearchRequest {
  q: string;
  limit?: number;
}

export interface TrackSearchResponse {
  query: string;
  tracks: SearchTrack[];
  total: number;
  source: "spotify" | "itunes" | "none";
}

// 2. POST /api/vibes/suggest
export interface VibeSuggestRequest {
  prompt?: string;
  moods?: string[];
  language?: LanguageOption;
  era?: string;
  seedTracks?: SeedTrackInput[];
}

export interface VibeSuggestResponse {
  normalizedVibe: NormalizedVibe;
  suggestions: VibeSuggestion[];
  meta: {
    model: string;
    provider: "openrouter";
    generatedAt: string;
  };
}

// 3. POST /api/playlists/generate
export interface GeneratePlaylistRequest {
  prompt?: string;
  selectedTitle?: string;
  moods?: string[];
  activity?: string;
  language?: LanguageOption;
  era?: string;
  energy?: EnergyLevel | number;
  seedArtists?: string[];
  seedTracks?: SeedTrackInput[];
  trackCount?: number;
}

export interface GeneratePlaylistResponse {
  playlist: Playlist;
  meta: PlaylistMeta;
}

// 4. POST /api/playlists/refine
export interface RefinePlaylistRequest {
  currentPlaylist: Playlist;
  instruction: string;
  replaceTrackIds?: string[];
  keepTrackIds?: string[];
}

export interface RefinePlaylistResponse {
  playlist: Playlist;
  meta: PlaylistMeta & {
    changedTrackIds: string[];
  };
}
