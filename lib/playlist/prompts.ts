import type { OpenRouterMessage } from "@/lib/providers/openrouter";
import type {
  GeneratePlaylistRequest,
  RefinePlaylistRequest,
  VibeSuggestRequest,
} from "@/lib/types/playlist";
import { normalizeEnergyValue } from "@/lib/validation/playlist";

const BASE_CURATOR_SYSTEM_PROMPT = `You are doktormusik, an expert music curator fluent in Indonesian and English music culture (from Indonesian pop/indie/galau classics like Tulus, Bernadya, Nadin Amizah, Hindia, Mahalini, Juicy Luicy, Sheila On 7, Dewa 19, Yura Yunita, Feby Putri, Pamungkas, Rizky Febian, to global pop, R&B, indie, rock, lo-fi, and classics).

Rules you MUST follow strictly:
1. Respond with ONLY valid JSON. No markdown fences, no commentary before or after the JSON.
2. Recommend ONLY real, well-known, verifiable songs with accurate official song titles and primary artist names. Never invent fake songs or mash up artist names.
3. Match the user's language naturally: if the prompt is in Indonesian (e.g. "buatkan aku playlist untuk galau rindu mantan..."), write playlist titles, descriptions, vibe summary, and per-track reasons in natural, evocative Indonesian. If the prompt is in English, write them in natural English.
4. Respect language preference ("id" = Indonesian tracks, "en" = English/international tracks, "mixed" = balanced Indonesian + English tracks, "any" = best cultural fit for the prompt).
5. Build an intentional emotional arc using track phases: "opening" (sets the mood), "peak" (emotional/energy core), and "cooldown" (gentle landing/reflection).`;

export function buildVibeSuggestMessages(
  input: VibeSuggestRequest
): OpenRouterMessage[] {
  const payload = {
    prompt: input.prompt ?? null,
    moods: input.moods ?? [],
    language: input.language ?? "any",
    era: input.era ?? null,
    seedTracks: (input.seedTracks ?? []).map((t) => ({
      title: t.title,
      artist: t.artist,
    })),
  };

  const userContent = `Analyze this user's music vibe request and propose 3 to 4 distinct creative playlist directions.

User input:
${JSON.stringify(payload, null, 2)}

Return ONLY a JSON object matching this exact structure:
{
  "normalizedVibe": {
    "mood": "primary mood phrase",
    "moods": ["mood1", "mood2"],
    "activity": "activity or null",
    "language": "id" | "en" | "mixed" | "any",
    "era": "era or null",
    "energy": "low" | "medium" | "high",
    "vibeTags": ["tag1", "tag2", "tag3"],
    "summary": "1-2 sentence summary of the vibe"
  },
  "suggestions": [
    {
      "title": "Creative playlist title",
      "description": "Concise 1-2 sentence vibe description",
      "vibeTags": ["tag1", "tag2", "tag3"],
      "moods": ["mood1", "mood2"],
      "energy": "low" | "medium" | "high",
      "sampleArtists": ["Artist 1", "Artist 2", "Artist 3"]
    }
  ]
}`;

  return [
    { role: "system", content: BASE_CURATOR_SYSTEM_PROMPT },
    { role: "user", content: userContent },
  ];
}

export function buildGeneratePlaylistMessages(
  input: GeneratePlaylistRequest,
  candidateCount: number
): OpenRouterMessage[] {
  const normalizedEnergy = normalizeEnergyValue(input.energy);
  const payload = {
    prompt: input.prompt ?? null,
    selectedTitle: input.selectedTitle ?? null,
    moods: input.moods ?? [],
    activity: input.activity ?? null,
    language: input.language ?? "any",
    era: input.era ?? null,
    energy: normalizedEnergy ?? null,
    seedArtists: input.seedArtists ?? [],
    seedTracks: (input.seedTracks ?? []).map((t) => ({
      title: t.title,
      artist: t.artist,
    })),
    requestedCandidateCount: candidateCount,
  };

  const seedExclusionNote =
    input.seedTracks && input.seedTracks.length > 0
      ? `Do NOT include any of the seedTracks in your output tracks list — use them purely as musical/emotional inspiration and recommend fresh complementary songs.`
      : "";

  const userContent = `Curate a cohesive playlist based on the following request.
Generate exactly ${candidateCount} unique, real, well-known songs ordered with a balanced pacing arc (~25% "opening", ~50% "peak", ~25% "cooldown").
${seedExclusionNote}
If selectedTitle is provided, respect it closely or polish it lightly. Keep each track "reason" concise (1 natural sentence explaining why it fits the vibe).

User request:
${JSON.stringify(payload, null, 2)}

Return ONLY a JSON object matching this exact structure:
{
  "title": "Playlist Title",
  "description": "Evocative 1-2 sentence playlist description",
  "vibeTags": ["tag1", "tag2", "tag3", "tag4"],
  "vibe": {
    "mood": "primary mood",
    "moods": ["mood1", "mood2"],
    "activity": "activity or null",
    "language": "id" | "en" | "mixed" | "any",
    "era": "era or null",
    "energy": "low" | "medium" | "high",
    "vibeTags": ["tag1", "tag2", "tag3"],
    "summary": "Short summary of the playlist vibe"
  },
  "tracks": [
    {
      "title": "Exact Song Title",
      "artist": "Primary Artist Name",
      "phase": "opening" | "peak" | "cooldown",
      "reason": "Natural 1-sentence reason why this song belongs here"
    }
  ]
}`;

  return [
    { role: "system", content: BASE_CURATOR_SYSTEM_PROMPT },
    { role: "user", content: userContent },
  ];
}

export function buildRefinePlaylistMessages(
  input: RefinePlaylistRequest
): OpenRouterMessage[] {
  const keepSet = new Set(input.keepTrackIds ?? []);
  const replaceSet = new Set(
    (input.replaceTrackIds ?? []).filter((id) => !keepSet.has(id))
  );

  const currentTracksSummary = input.currentPlaylist.tracks.map((track) => ({
    id: track.id,
    title: track.title,
    artist: track.artist,
    phase: track.phase,
    status: keepSet.has(track.id)
      ? "MUST_KEEP"
      : replaceSet.has(track.id)
        ? "MUST_REPLACE"
        : "FLEXIBLE",
  }));

  const payload = {
    currentTitle: input.currentPlaylist.title,
    currentDescription: input.currentPlaylist.description,
    currentVibeTags: input.currentPlaylist.vibeTags,
    currentVibe: input.currentPlaylist.vibe,
    currentTrackCount: input.currentPlaylist.tracks.length,
    tracks: currentTracksSummary,
    instruction: input.instruction,
  };

  const userContent = `Refine this existing playlist according to the user's instruction.

Rules for refinement:
1. Every track marked "MUST_KEEP" MUST appear in the returned "tracks" array with its exact "keepTrackId" set to its original "id".
2. Every track marked "MUST_REPLACE" MUST be replaced by a different real, well-known song (set "keepTrackId": null for replacement/new tracks).
3. For "FLEXIBLE" tracks that you decide to keep, include their original "id" in "keepTrackId". For any new or replacement songs, set "keepTrackId": null and do not repeat existing artists/titles excessively.
4. Preserve the target playlist length (${input.currentPlaylist.tracks.length} tracks) unless the user's instruction explicitly asks to add or remove songs.
5. Maintain a smooth "opening" -> "peak" -> "cooldown" arc.

Refinement input:
${JSON.stringify(payload, null, 2)}

Return ONLY a JSON object matching this exact structure:
{
  "title": "Updated or kept playlist title",
  "description": "Updated or kept description",
  "vibeTags": ["tag1", "tag2", "tag3"],
  "vibe": {
    "mood": "primary mood",
    "moods": ["mood1", "mood2"],
    "activity": "activity or null",
    "language": "id" | "en" | "mixed" | "any",
    "era": "era or null",
    "energy": "low" | "medium" | "high",
    "vibeTags": ["tag1", "tag2", "tag3"],
    "summary": "Updated vibe summary"
  },
  "tracks": [
    {
      "keepTrackId": "existing-track-id-or-null",
      "title": "Song Title",
      "artist": "Primary Artist Name",
      "phase": "opening" | "peak" | "cooldown",
      "reason": "Why this song fits the refined playlist"
    }
  ]
}`;

  return [
    { role: "system", content: BASE_CURATOR_SYSTEM_PROMPT },
    { role: "user", content: userContent },
  ];
}
