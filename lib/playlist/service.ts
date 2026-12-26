import crypto from "node:crypto";
import {
  buildGeneratePlaylistMessages,
  buildRefinePlaylistMessages,
  buildVibeSuggestMessages,
} from "@/lib/playlist/prompts";
import {
  createFallbackTrack,
  lookupItunesTrack,
  searchItunesTracks,
} from "@/lib/providers/itunes";
import { callOpenRouterStructured } from "@/lib/providers/openrouter";
import {
  isSpotifyConfigured,
  lookupSpotifyTrack,
  searchSpotifyTracks,
} from "@/lib/providers/spotify";
import type {
  GeneratePlaylistRequest,
  GeneratePlaylistResponse,
  Playlist,
  PlaylistMeta,
  RefinePlaylistRequest,
  RefinePlaylistResponse,
  SearchTrack,
  Track,
  TrackPhase,
  TrackSearchResponse,
  VibeSuggestRequest,
  VibeSuggestResponse,
} from "@/lib/types/playlist";
import {
  aiGeneratePlaylistOutputSchema,
  aiRefinePlaylistOutputSchema,
  aiVibeSuggestOutputSchema,
  normalizeEnergyValue,
} from "@/lib/validation/playlist";

const PHASE_ORDER: Record<TrackPhase, number> = {
  opening: 0,
  peak: 1,
  cooldown: 2,
};

export function normalizeTrackKey(artist: string, title: string): string {
  const clean = (value: string) =>
    value
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(
        /\((?:feat|ft|with|remaster|live|official|audio|video|version|edit|acoustic)[^)]*\)/gi,
        " "
      )
      .replace(/\[[^\]]*\]/g, " ")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

  return `${clean(artist)}::${clean(title)}`;
}

export function deduplicateTrackCandidates<
  T extends { artist: string; title: string },
>(candidates: T[], excludeKeys: ReadonlySet<string> = new Set()): T[] {
  const seen = new Set<string>(excludeKeys);
  const result: T[] = [];

  for (const item of candidates) {
    const key = normalizeTrackKey(item.artist, item.title);
    if (!key || key === "::" || seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(item);
  }

  return result;
}

export function assignBalancedPhases<T extends { phase: TrackPhase }>(
  tracks: T[]
): T[] {
  const total = tracks.length;
  if (total === 0) return [];
  if (total === 1) return [{ ...tracks[0], phase: "opening" }];
  if (total === 2) {
    return [
      { ...tracks[0], phase: "opening" },
      { ...tracks[1], phase: "cooldown" },
    ];
  }

  // Stable sort by phase order so existing opening -> peak -> cooldown grouping is respected
  const ordered = tracks
    .map((track, idx) => ({ track, idx }))
    .sort((a, b) => {
      const diff = PHASE_ORDER[a.track.phase] - PHASE_ORDER[b.track.phase];
      return diff !== 0 ? diff : a.idx - b.idx;
    })
    .map((entry) => entry.track);

  const counts: Record<TrackPhase, number> = {
    opening: 0,
    peak: 0,
    cooldown: 0,
  };
  for (const track of ordered) {
    counts[track.phase]++;
  }

  const maxShare = Math.max(counts.opening, counts.peak, counts.cooldown) / total;
  const alreadyBalanced =
    counts.opening >= 1 &&
    counts.peak >= 1 &&
    counts.cooldown >= 1 &&
    (total <= 4 || maxShare <= 0.72);

  if (alreadyBalanced) {
    return ordered.map((track) => ({ ...track }));
  }

  let openingCount = Math.max(1, Math.round(total * 0.25));
  let cooldownCount = Math.max(1, Math.round(total * 0.25));
  if (openingCount + cooldownCount >= total) {
    openingCount = 1;
    cooldownCount = 1;
  }
  const peakEnd = total - cooldownCount;

  return ordered.map((track, index) => {
    let phase: TrackPhase;
    if (index < openingCount) {
      phase = "opening";
    } else if (index < peakEnd) {
      phase = "peak";
    } else {
      phase = "cooldown";
    }
    return { ...track, phase };
  });
}

async function resolveVerifiedTrack(
  title: string,
  artist: string
): Promise<SearchTrack | null> {
  if (isSpotifyConfigured()) {
    const spotifyMatch = await lookupSpotifyTrack(title, artist);
    if (spotifyMatch) return spotifyMatch;
  }

  return lookupItunesTrack(title, artist);
}

export async function enrichCandidateTrack(candidate: {
  title: string;
  artist: string;
  phase: TrackPhase;
  reason: string;
}): Promise<Track> {
  const verified = await resolveVerifiedTrack(candidate.title, candidate.artist);
  if (verified) {
    return {
      ...verified,
      phase: candidate.phase,
      reason: candidate.reason.trim() || "Selected to match your playlist vibe.",
    };
  }

  return createFallbackTrack(candidate);
}

function buildPlaylistMeta(
  tracks: Track[],
  model: string,
  changedTrackIds?: string[]
): PlaylistMeta {
  let spotify = 0;
  let itunes = 0;
  let fallback = 0;

  for (const track of tracks) {
    if (track.source === "spotify") spotify++;
    else if (track.source === "itunes") itunes++;
    else fallback++;
  }

  return {
    model,
    provider: "openrouter",
    trackSourceBreakdown: {
      spotify,
      itunes,
      fallback,
    },
    verifiedCount: spotify + itunes,
    totalCount: tracks.length,
    generatedAt: new Date().toISOString(),
    ...(changedTrackIds !== undefined ? { changedTrackIds } : {}),
  };
}

function ensureUniqueTrackIds(tracks: Track[]): Track[] {
  const seenIds = new Set<string>();
  return tracks.map((track, idx) => {
    if (!seenIds.has(track.id)) {
      seenIds.add(track.id);
      return track;
    }
    let suffix = idx + 1;
    while (seenIds.has(`${track.id}-${suffix}`)) {
      suffix++;
    }
    const uniqueId = `${track.id}-${suffix}`;
    seenIds.add(uniqueId);
    return { ...track, id: uniqueId };
  });
}

// 1. Track Search
export async function searchTracks(
  query: string,
  limit = 8
): Promise<TrackSearchResponse> {
  const trimmed = query.trim();
  const safeLimit = Math.min(20, Math.max(1, Math.floor(limit)));

  if (isSpotifyConfigured()) {
    const spotifyTracks = await searchSpotifyTracks(trimmed, safeLimit);
    if (spotifyTracks.length > 0) {
      return {
        query: trimmed,
        tracks: spotifyTracks,
        total: spotifyTracks.length,
        source: "spotify",
      };
    }
  }

  const itunesTracks = await searchItunesTracks(trimmed, safeLimit);
  return {
    query: trimmed,
    tracks: itunesTracks,
    total: itunesTracks.length,
    source: itunesTracks.length > 0 ? "itunes" : "none",
  };
}

// 2. Vibe Suggestions
export async function suggestVibes(
  input: VibeSuggestRequest
): Promise<VibeSuggestResponse> {
  const messages = buildVibeSuggestMessages(input);
  const { data, model } = await callOpenRouterStructured({
    messages,
    schema: aiVibeSuggestOutputSchema,
    temperature: 0.75,
    maxTokens: 1600,
    hedgeAfterMs: 9_000,
  });

  const normalizedVibe = {
    ...data.normalizedVibe,
    language: input.language ?? data.normalizedVibe.language,
    era: input.era ?? data.normalizedVibe.era,
  };

  return {
    normalizedVibe,
    suggestions: data.suggestions.map((item, idx) => ({
      id: `vibe-${idx + 1}-${crypto.randomUUID().slice(0, 8)}`,
      ...item,
    })),
    meta: {
      model,
      provider: "openrouter",
      generatedAt: new Date().toISOString(),
    },
  };
}

// 3. Generate Playlist
export async function generatePlaylist(
  input: GeneratePlaylistRequest
): Promise<GeneratePlaylistResponse> {
  const trackCount = Math.min(25, Math.max(3, input.trackCount ?? 12));
  const extraBuffer = Math.min(3, Math.max(2, Math.ceil(trackCount * 0.15)));
  const candidateCount = Math.min(30, trackCount + extraBuffer);

  const seedKeys = new Set<string>(
    (input.seedTracks ?? []).map((seed) =>
      normalizeTrackKey(seed.artist, seed.title)
    )
  );

  const messages = buildGeneratePlaylistMessages(input, candidateCount);
  const { data, model } = await callOpenRouterStructured({
    messages,
    schema: aiGeneratePlaylistOutputSchema,
    temperature: 0.75,
    maxTokens: 2400,
    hedgeAfterMs: 10_000,
  });

  const dedupedCandidates = deduplicateTrackCandidates(data.tracks, seedKeys);
  const enrichmentPool = dedupedCandidates.slice(
    0,
    Math.min(dedupedCandidates.length, trackCount + 2)
  );

  const enriched = await Promise.all(
    enrichmentPool.map((candidate) => enrichCandidateTrack(candidate))
  );

  // Deduplicate again after external resolution (in case two candidate titles resolved to the same verified track)
  const seenResolvedIds = new Set<string>();
  const seenResolvedKeys = new Set<string>(seedKeys);
  const uniqueEnriched: Track[] = [];

  for (const track of enriched) {
    const resolvedKey = normalizeTrackKey(track.artist, track.title);
    if (seenResolvedKeys.has(resolvedKey)) continue;
    if (track.verified && seenResolvedIds.has(track.id)) continue;

    seenResolvedKeys.add(resolvedKey);
    if (track.verified) seenResolvedIds.add(track.id);
    uniqueEnriched.push(track);
  }

  // If we have more than requested, prefer verified tracks while preserving original order
  let selectedTracks = uniqueEnriched;
  if (uniqueEnriched.length > trackCount) {
    const verifiedIndices = new Set<number>();
    const fallbackIndices: number[] = [];

    uniqueEnriched.forEach((track, idx) => {
      if (track.verified) verifiedIndices.add(idx);
      else fallbackIndices.push(idx);
    });

    const keepIndices = new Set<number>();
    for (const idx of verifiedIndices) {
      if (keepIndices.size >= trackCount) break;
      keepIndices.add(idx);
    }
    for (const idx of fallbackIndices) {
      if (keepIndices.size >= trackCount) break;
      keepIndices.add(idx);
    }

    selectedTracks = uniqueEnriched.filter((_, idx) => keepIndices.has(idx));
  }

  const pacedTracks = ensureUniqueTrackIds(
    assignBalancedPhases(selectedTracks.slice(0, trackCount))
  );

  const normalizedEnergy = normalizeEnergyValue(input.energy);
  const nowIso = new Date().toISOString();

  const playlist: Playlist = {
    id: `pl-${crypto.randomUUID().slice(0, 12)}`,
    title: input.selectedTitle?.trim() || data.title,
    description: data.description,
    vibeTags: data.vibeTags,
    vibe: {
      ...data.vibe,
      language: input.language ?? data.vibe.language,
      era: input.era ?? data.vibe.era,
      activity: input.activity ?? data.vibe.activity,
      energy: normalizedEnergy ?? data.vibe.energy,
    },
    tracks: pacedTracks,
    createdAt: nowIso,
  };

  return {
    playlist,
    meta: buildPlaylistMeta(pacedTracks, model),
  };
}

// 4. Refine Playlist
export async function refinePlaylist(
  input: RefinePlaylistRequest
): Promise<RefinePlaylistResponse> {
  const { currentPlaylist } = input;
  const keepSet = new Set(input.keepTrackIds ?? []);
  const replaceSet = new Set(
    (input.replaceTrackIds ?? []).filter((id) => !keepSet.has(id))
  );

  const existingById = new Map<string, Track>();
  for (const track of currentPlaylist.tracks) {
    existingById.set(track.id, track);
  }

  const messages = buildRefinePlaylistMessages(input);
  const { data, model } = await callOpenRouterStructured({
    messages,
    schema: aiRefinePlaylistOutputSchema,
    temperature: 0.7,
    maxTokens: 2400,
    hedgeAfterMs: 10_000,
  });

  const usedKeys = new Set<string>();
  const usedKeptIds = new Set<string>();
  const resolvedEntries: Array<{ track: Track; isChanged: boolean }> = [];

  // Pre-register replaced tracks' keys so we don't accidentally re-introduce the exact same replaced track
  const replacedKeys = new Set<string>();
  for (const id of replaceSet) {
    const oldTrack = existingById.get(id);
    if (oldTrack) {
      replacedKeys.add(normalizeTrackKey(oldTrack.artist, oldTrack.title));
    }
  }

  const pendingEnrichments: Array<{
    index: number;
    candidate: {
      title: string;
      artist: string;
      phase: TrackPhase;
      reason: string;
    };
  }> = [];

  for (const item of data.tracks) {
    const requestedKeepId = item.keepTrackId?.trim() || null;

    if (
      requestedKeepId &&
      existingById.has(requestedKeepId) &&
      !replaceSet.has(requestedKeepId) &&
      !usedKeptIds.has(requestedKeepId)
    ) {
      const original = existingById.get(requestedKeepId)!;
      const key = normalizeTrackKey(original.artist, original.title);
      if (!usedKeys.has(key)) {
        usedKeys.add(key);
        usedKeptIds.add(requestedKeepId);
        resolvedEntries.push({
          track: {
            ...original,
            phase: item.phase ?? original.phase,
            reason: item.reason || original.reason,
          },
          isChanged: false,
        });
      }
      continue;
    }

    const candidateKey = normalizeTrackKey(item.artist, item.title);
    if (
      !candidateKey ||
      candidateKey === "::" ||
      usedKeys.has(candidateKey) ||
      replacedKeys.has(candidateKey)
    ) {
      continue;
    }

    // Check if the AI matched an existing non-replaced track by artist+title without setting keepTrackId
    const matchedExisting = currentPlaylist.tracks.find(
      (t) =>
        !replaceSet.has(t.id) &&
        !usedKeptIds.has(t.id) &&
        normalizeTrackKey(t.artist, t.title) === candidateKey
    );

    if (matchedExisting) {
      usedKeys.add(candidateKey);
      usedKeptIds.add(matchedExisting.id);
      resolvedEntries.push({
        track: {
          ...matchedExisting,
          phase: item.phase ?? matchedExisting.phase,
          reason: item.reason || matchedExisting.reason,
        },
        isChanged: false,
      });
      continue;
    }

    usedKeys.add(candidateKey);
    const placeholderIndex = resolvedEntries.length;
    resolvedEntries.push({
      track: createFallbackTrack(item),
      isChanged: true,
    });
    pendingEnrichments.push({
      index: placeholderIndex,
      candidate: item,
    });
  }

  // Guarantee every explicitly kept track remains in the playlist
  for (const keepId of keepSet) {
    const original = existingById.get(keepId);
    if (!original || usedKeptIds.has(keepId)) continue;
    usedKeptIds.add(keepId);
    usedKeys.add(normalizeTrackKey(original.artist, original.title));
    resolvedEntries.push({
      track: { ...original },
      isChanged: false,
    });
  }

  // Enrich newly added / replacement tracks in parallel (throttled inside providers)
  if (pendingEnrichments.length > 0) {
    const enrichedResults = await Promise.all(
      pendingEnrichments.map(({ candidate }) => enrichCandidateTrack(candidate))
    );
    pendingEnrichments.forEach(({ index }, i) => {
      resolvedEntries[index] = {
        track: enrichedResults[i],
        isChanged: true,
      };
    });
  }

  const maxTracks = Math.min(25, Math.max(currentPlaylist.tracks.length, 3));
  const trimmedEntries = resolvedEntries.slice(0, maxTracks);

  // Assign balanced phases while tracking which entries were changed
  const taggedTracks = trimmedEntries.map((entry) => ({
    ...entry.track,
    _changed: entry.isChanged,
  }));
  const balancedTagged = assignBalancedPhases(taggedTracks);

  const finalTracks = ensureUniqueTrackIds(
    balancedTagged.map(({ _changed: _ignored, ...track }) => {
      void _ignored;
      return track;
    })
  );

  const changedTrackIds: string[] = [];
  finalTracks.forEach((track, idx) => {
    if (balancedTagged[idx]?._changed) {
      changedTrackIds.push(track.id);
    }
  });

  const updatedPlaylist: Playlist = {
    id: currentPlaylist.id,
    title: data.title?.trim() || currentPlaylist.title,
    description: data.description?.trim() || currentPlaylist.description,
    vibeTags: data.vibeTags ?? currentPlaylist.vibeTags,
    vibe: data.vibe ?? currentPlaylist.vibe,
    tracks: finalTracks,
    createdAt: currentPlaylist.createdAt,
  };

  const baseMeta = buildPlaylistMeta(finalTracks, model, changedTrackIds);

  return {
    playlist: updatedPlaylist,
    meta: {
      ...baseMeta,
      changedTrackIds,
    },
  };
}
