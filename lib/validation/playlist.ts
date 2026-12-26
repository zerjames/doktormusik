import { z } from "zod";
import type { EnergyLevel, TrackPhase } from "@/lib/types/playlist";

export const languageOptionSchema = z.enum(["id", "en", "mixed", "any"]);
export const trackPhaseSchema = z.enum(["opening", "peak", "cooldown"]);
export const trackSourceSchema = z.enum(["spotify", "itunes", "fallback"]);
export const energyLevelSchema = z.enum(["low", "medium", "high"]);

const nonEmptyTrimmedString = (max: number) => z.string().trim().min(1).max(max);

const optionalTrimmedString = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((val) => (val && val.length > 0 ? val : undefined));

export function normalizeEnergyValue(
  input?: EnergyLevel | number | string | null
): EnergyLevel | undefined {
  if (input === undefined || input === null) {
    return undefined;
  }
  if (typeof input === "number" && Number.isFinite(input)) {
    const scaled = input >= 0 && input <= 1 ? input * 100 : input;
    if (scaled <= 33) return "low";
    if (scaled <= 66) return "medium";
    return "high";
  }
  if (typeof input === "string") {
    const lower = input.trim().toLowerCase();
    if (lower === "low" || lower === "chill" || lower === "calm" || lower === "sad") {
      return "low";
    }
    if (lower === "high" || lower === "upbeat" || lower === "hype" || lower === "intense") {
      return "high";
    }
    if (lower === "medium" || lower === "mid" || lower === "balanced" || lower === "moderate") {
      return "medium";
    }
  }
  return undefined;
}

export const energyInputSchema = z.union([
  energyLevelSchema,
  z.number().min(0).max(100),
]);

export const seedTrackInputSchema = z.object({
  id: z.string().trim().min(1).max(120).optional(),
  title: nonEmptyTrimmedString(200),
  artist: nonEmptyTrimmedString(200),
  album: z.string().trim().max(200).nullable().optional(),
  artworkUrl: z.string().trim().max(1000).nullable().optional(),
  previewUrl: z.string().trim().max(1000).nullable().optional(),
  durationMs: z.number().int().nonnegative().nullable().optional(),
  source: trackSourceSchema.optional(),
});

export const trackExternalUrlsSchema = z.object({
  spotify: z.string().trim().min(1).max(1000),
  appleMusic: z.string().trim().min(1).max(1000).optional(),
});

export const trackSchema = z.object({
  id: nonEmptyTrimmedString(120),
  title: nonEmptyTrimmedString(200),
  artist: nonEmptyTrimmedString(200),
  album: z.string().trim().max(200).nullable(),
  artworkUrl: z.string().trim().max(1000).nullable(),
  previewUrl: z.string().trim().max(1000).nullable(),
  durationMs: z.number().int().nonnegative().nullable(),
  phase: trackPhaseSchema,
  reason: z.string().trim().max(400),
  verified: z.boolean(),
  source: trackSourceSchema,
  externalUrls: trackExternalUrlsSchema,
});

export const normalizedVibeSchema = z.object({
  mood: nonEmptyTrimmedString(100),
  moods: z.array(nonEmptyTrimmedString(60)).max(10),
  activity: z.string().trim().max(120).nullable(),
  language: languageOptionSchema,
  era: z.string().trim().max(80).nullable(),
  energy: energyLevelSchema,
  vibeTags: z.array(nonEmptyTrimmedString(60)).max(12),
  summary: z.string().trim().max(400),
});

export const playlistSchema = z.object({
  id: nonEmptyTrimmedString(120),
  title: nonEmptyTrimmedString(160),
  description: z.string().trim().max(600),
  vibeTags: z.array(nonEmptyTrimmedString(60)).max(12),
  vibe: normalizedVibeSchema,
  tracks: z.array(trackSchema).min(1).max(30),
  createdAt: nonEmptyTrimmedString(80),
});

// --- Request Schemas ---

export const trackSearchQuerySchema = z.object({
  q: z
    .string({ message: "Query parameter 'q' is required." })
    .trim()
    .min(1, "Query parameter 'q' must not be empty.")
    .max(120, "Query parameter 'q' must be 120 characters or fewer."),
  limit: z.coerce
    .number()
    .int("Query parameter 'limit' must be an integer.")
    .min(1, "Query parameter 'limit' must be at least 1.")
    .max(20, "Query parameter 'limit' must be at most 20.")
    .default(8),
});

export const vibeSuggestRequestSchema = z
  .object({
    prompt: optionalTrimmedString(600),
    moods: z.array(nonEmptyTrimmedString(60)).max(8).optional(),
    language: languageOptionSchema.optional(),
    era: optionalTrimmedString(80),
    seedTracks: z.array(seedTrackInputSchema).max(10).optional(),
  })
  .refine(
    (data) =>
      Boolean(data.prompt) ||
      Boolean(data.moods && data.moods.length > 0) ||
      Boolean(data.seedTracks && data.seedTracks.length > 0),
    {
      message: "Provide at least a prompt, one mood, or one seed track.",
      path: ["prompt"],
    }
  );

export const generatePlaylistRequestSchema = z
  .object({
    prompt: optionalTrimmedString(800),
    selectedTitle: optionalTrimmedString(160),
    moods: z.array(nonEmptyTrimmedString(60)).max(8).optional(),
    activity: optionalTrimmedString(120),
    language: languageOptionSchema.optional(),
    era: optionalTrimmedString(80),
    energy: energyInputSchema.optional(),
    seedArtists: z.array(nonEmptyTrimmedString(120)).max(10).optional(),
    seedTracks: z.array(seedTrackInputSchema).max(10).optional(),
    trackCount: z.coerce
      .number()
      .int("trackCount must be an integer.")
      .min(3, "trackCount must be at least 3.")
      .max(25, "trackCount must be at most 25.")
      .default(12),
  })
  .refine(
    (data) =>
      Boolean(data.prompt) ||
      Boolean(data.selectedTitle) ||
      Boolean(data.moods && data.moods.length > 0) ||
      Boolean(data.seedArtists && data.seedArtists.length > 0) ||
      Boolean(data.seedTracks && data.seedTracks.length > 0),
    {
      message:
        "Provide at least a prompt, selectedTitle, mood, seedArtist, or seedTrack.",
      path: ["prompt"],
    }
  );

export const refinePlaylistRequestSchema = z.object({
  currentPlaylist: playlistSchema,
  instruction: z
    .string({ message: "instruction is required." })
    .trim()
    .min(2, "instruction must be at least 2 characters.")
    .max(500, "instruction must be 500 characters or fewer."),
  replaceTrackIds: z.array(nonEmptyTrimmedString(120)).max(25).optional(),
  keepTrackIds: z.array(nonEmptyTrimmedString(120)).max(25).optional(),
});

// --- Structured AI Output Schemas ---

const lenientPhaseSchema = z.preprocess((val): TrackPhase => {
  if (typeof val === "string") {
    const lower = val.trim().toLowerCase();
    if (lower === "opening" || lower === "intro" || lower === "warmup") {
      return "opening";
    }
    if (lower === "cooldown" || lower === "cool-down" || lower === "outro" || lower === "closing") {
      return "cooldown";
    }
    if (lower === "peak" || lower === "climax" || lower === "core" || lower === "main") {
      return "peak";
    }
  }
  return "peak";
}, trackPhaseSchema);

const lenientEnergySchema = z.preprocess((val): EnergyLevel => {
  return normalizeEnergyValue(val as EnergyLevel | number | string | null) ?? "medium";
}, energyLevelSchema);

const lenientLanguageSchema = z.preprocess((val) => {
  if (typeof val === "string") {
    const lower = val.trim().toLowerCase();
    if (lower === "id" || lower === "indonesian" || lower === "indonesia") return "id";
    if (lower === "en" || lower === "english") return "en";
    if (lower === "mixed" || lower === "mix" || lower === "bilingual") return "mixed";
    if (lower === "any") return "any";
  }
  return "any";
}, languageOptionSchema);

const clampedText = (max: number, fallback: string) =>
  z.preprocess(
    (val) => {
      if (typeof val !== "string") return fallback;
      const trimmed = val.trim();
      if (!trimmed) return fallback;
      return trimmed.length > max ? trimmed.slice(0, max).trim() : trimmed;
    },
    z.string().min(1).max(max)
  );

const clampedOptionalNullableText = (max: number) =>
  z.preprocess(
    (val) => {
      if (typeof val !== "string") return null;
      const trimmed = val.trim();
      if (!trimmed) return null;
      return trimmed.length > max ? trimmed.slice(0, max).trim() : trimmed;
    },
    z.string().max(max).nullable()
  );

const clampedStringArray = (itemMax: number, maxItems: number, fallback: string[]) =>
  z.preprocess(
    (val) => {
      if (!Array.isArray(val)) return fallback;
      const cleaned = val
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter((item) => item.length > 0)
        .map((item) => (item.length > itemMax ? item.slice(0, itemMax).trim() : item))
        .slice(0, maxItems);
      return cleaned.length > 0 ? cleaned : fallback;
    },
    z.array(z.string().min(1).max(itemMax)).min(1).max(maxItems)
  );

const aiNormalizedVibeSchema = z.object({
  mood: clampedText(100, "Mixed"),
  moods: clampedStringArray(60, 8, ["Mixed"]),
  activity: clampedOptionalNullableText(120).optional().default(null),
  language: lenientLanguageSchema.default("any"),
  era: clampedOptionalNullableText(80).optional().default(null),
  energy: lenientEnergySchema.default("medium"),
  vibeTags: clampedStringArray(60, 10, ["playlist"]),
  summary: clampedText(400, "Playlist dikurasi sesuai nuansa pilihanmu."),
});

export const aiVibeSuggestOutputSchema = z.object({
  normalizedVibe: aiNormalizedVibeSchema,
  suggestions: z
    .array(
      z.object({
        title: clampedText(120, "Playlist Pilihan"),
        description: clampedText(320, "Racikan lagu sesuai suasana hatimu."),
        vibeTags: clampedStringArray(50, 8, ["playlist"]),
        moods: clampedStringArray(50, 6, ["Mixed"]),
        energy: lenientEnergySchema.default("medium"),
        sampleArtists: z
          .preprocess(
            (val) => {
              if (!Array.isArray(val)) return [];
              return val
                .filter((x): x is string => typeof x === "string")
                .map((x) => x.trim().slice(0, 100))
                .filter(Boolean)
                .slice(0, 6);
            },
            z.array(z.string().min(1).max(100)).max(6)
          )
          .default([]),
      })
    )
    .min(1)
    .transform((items) => items.slice(0, 6)),
});

export const aiTrackCandidateSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1)
    .transform((s) => s.slice(0, 200)),
  artist: z
    .string()
    .trim()
    .min(1)
    .transform((s) => s.slice(0, 200)),
  phase: lenientPhaseSchema.default("peak"),
  reason: clampedText(360, "Cocok dengan nuansa playlist yang diminta."),
});

export const aiGeneratePlaylistOutputSchema = z.object({
  title: clampedText(160, "Playlist Pilihan"),
  description: clampedText(500, "Playlist dikurasi khusus sesuai suasana hatimu."),
  vibeTags: clampedStringArray(60, 10, ["playlist"]),
  vibe: aiNormalizedVibeSchema,
  tracks: z
    .array(aiTrackCandidateSchema)
    .min(3)
    .transform((items) => items.slice(0, 40)),
});

export const aiRefineTrackItemSchema = z.object({
  keepTrackId: clampedOptionalNullableText(120).optional(),
  title: z
    .string()
    .trim()
    .min(1)
    .transform((s) => s.slice(0, 200)),
  artist: z
    .string()
    .trim()
    .min(1)
    .transform((s) => s.slice(0, 200)),
  phase: lenientPhaseSchema.default("peak"),
  reason: clampedText(360, "Sesuai dengan arahan racik ulang playlist."),
});

export const aiRefinePlaylistOutputSchema = z.object({
  title: clampedOptionalNullableText(160)
    .optional()
    .transform((v) => v ?? undefined),
  description: clampedOptionalNullableText(500)
    .optional()
    .transform((v) => v ?? undefined),
  vibeTags: z
    .preprocess(
      (val) => {
        if (!Array.isArray(val)) return undefined;
        const cleaned = val
          .filter((item): item is string => typeof item === "string")
          .map((item) => item.trim().slice(0, 60))
          .filter(Boolean)
          .slice(0, 10);
        return cleaned.length > 0 ? cleaned : undefined;
      },
      z.array(z.string().min(1).max(60)).min(1).max(10).optional()
    )
    .optional(),
  vibe: aiNormalizedVibeSchema.optional(),
  tracks: z
    .array(aiRefineTrackItemSchema)
    .min(1)
    .transform((items) => items.slice(0, 35)),
});

export type AiVibeSuggestOutput = z.infer<typeof aiVibeSuggestOutputSchema>;
export type AiTrackCandidate = z.infer<typeof aiTrackCandidateSchema>;
export type AiGeneratePlaylistOutput = z.infer<typeof aiGeneratePlaylistOutputSchema>;
export type AiRefinePlaylistOutput = z.infer<typeof aiRefinePlaylistOutputSchema>;
