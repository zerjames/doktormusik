"use client";

import { useMemo, useState } from "react";
import type {
  Playlist,
  PlaylistMeta,
  Track,
  TrackPhase,
} from "@/lib/types/playlist";
import type { ApiClientError } from "@/lib/client/api";
import {
  formatAudioTime,
  formatTotalDuration,
  formatTrackDuration,
} from "@/lib/client/storage";
import {
  AudioMiniPlayer,
  type AudioPlayerState,
} from "@/components/AudioMiniPlayer";
import { ErrorBanner } from "@/components/ErrorBanner";
import { TrackArtwork } from "@/components/TrackArtwork";

export type TrackPreference = "keep" | "replace";

interface PlaylistResultViewProps {
  playlist: Playlist;
  meta: PlaylistMeta;
  player: AudioPlayerState;
  onTogglePlayTrack: (track: Track) => void;
  onTogglePlayPause: () => void;
  onSeek: (seconds: number) => void;
  onStopAudio: () => void;
  onBackToStudio: () => void;
  trackPreferences: Record<string, TrackPreference>;
  onChangeTrackPreferences: (
    updater: (
      prev: Record<string, TrackPreference>
    ) => Record<string, TrackPreference>
  ) => void;
  refineInstruction: string;
  onChangeRefineInstruction: (value: string) => void;
  onRefinePlaylist: (params: {
    instruction: string;
    keepTrackIds: string[];
    replaceTrackIds: string[];
  }) => Promise<boolean>;
  isRefining: boolean;
  refineError: ApiClientError | null;
  onRetryRefine: () => void;
  onDismissRefineError: () => void;
  isSaved: boolean;
  onSavePlaylist: () => void;
  onCopyPlaylist: () => void;
  copySuccess: boolean;
  lastRefineSummary: string | null;
  onDismissRefineSummary: () => void;
}

type PacingFilter = "all" | TrackPhase;

const PHASE_STYLES: Record<
  TrackPhase,
  { label: string; badgeClass: string }
> = {
  opening: {
    label: "Opening",
    badgeClass: "bg-[#E6F0EA] text-[#165A3A]",
  },
  peak: {
    label: "Peak",
    badgeClass: "bg-[#FBF0E4] text-[#9E4F1B]",
  },
  cooldown: {
    label: "Cooldown",
    badgeClass: "bg-[#EDF2F7] text-[#3B536B]",
  },
};

const QUICK_REFINE_CHIPS = [
  "lebih santai dan akustik",
  "tambah lagu Indo 2000-an",
  "naikkan energi di bagian Peak",
  "lebih melankolis untuk malam hari",
];

function buildVerificationLabel(meta: PlaylistMeta): string {
  const { spotify, itunes } = meta.trackSourceBreakdown;
  const sources: string[] = [];
  if (spotify > 0) sources.push("Spotify");
  if (itunes > 0) sources.push("iTunes");
  const sourcePart = sources.length > 0 ? ` · ${sources.join(" & ")}` : "";
  return `${meta.verifiedCount}/${meta.totalCount} terverifikasi${sourcePart}`;
}

export function PlaylistResultView({
  playlist,
  meta,
  player,
  onTogglePlayTrack,
  onTogglePlayPause,
  onSeek,
  onStopAudio,
  onBackToStudio,
  trackPreferences,
  onChangeTrackPreferences,
  refineInstruction,
  onChangeRefineInstruction,
  onRefinePlaylist,
  isRefining,
  refineError,
  onRetryRefine,
  onDismissRefineError,
  isSaved,
  onSavePlaylist,
  onCopyPlaylist,
  copySuccess,
  lastRefineSummary,
  onDismissRefineSummary,
}: PlaylistResultViewProps) {
  const [pacingFilter, setPacingFilter] = useState<PacingFilter>("all");
  const [refineHint, setRefineHint] = useState<string | null>(null);

  const changedIdsSet = useMemo(
    () => new Set(meta.changedTrackIds ?? []),
    [meta.changedTrackIds]
  );

  const phaseCounts = useMemo(() => {
    const counts: Record<TrackPhase, number> = {
      opening: 0,
      peak: 0,
      cooldown: 0,
    };
    for (const track of playlist.tracks) {
      counts[track.phase]++;
    }
    return counts;
  }, [playlist.tracks]);

  const filteredTracks = useMemo(() => {
    if (pacingFilter === "all") return playlist.tracks;
    return playlist.tracks.filter((track) => track.phase === pacingFilter);
  }, [playlist.tracks, pacingFilter]);

  const playableTracks = useMemo(
    () => playlist.tracks.filter((track) => Boolean(track.previewUrl)),
    [playlist.tracks]
  );

  const validTrackIdSet = useMemo(
    () => new Set(playlist.tracks.map((t) => t.id)),
    [playlist.tracks]
  );

  const keepTrackIds = useMemo(
    () =>
      Object.entries(trackPreferences)
        .filter(([id, pref]) => pref === "keep" && validTrackIdSet.has(id))
        .map(([id]) => id),
    [trackPreferences, validTrackIdSet]
  );

  const replaceTrackIds = useMemo(
    () =>
      Object.entries(trackPreferences)
        .filter(([id, pref]) => pref === "replace" && validTrackIdSet.has(id))
        .map(([id]) => id),
    [trackPreferences, validTrackIdSet]
  );

  const toggleTrackPreference = (trackId: string, nextPref: TrackPreference) => {
    setRefineHint(null);
    onChangeTrackPreferences((prev) => {
      const next = { ...prev };
      if (next[trackId] === nextPref) {
        delete next[trackId];
      } else {
        next[trackId] = nextPref;
      }
      return next;
    });
  };

  const handleSubmitRefine = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setRefineHint(null);

    const trimmedInstruction = refineInstruction.trim();
    const hasTrackSelections =
      keepTrackIds.length > 0 || replaceTrackIds.length > 0;

    if (trimmedInstruction.length < 2 && !hasTrackSelections) {
      setRefineHint(
        "Tulis arahan perubahan (minimal 2 karakter) atau tandai lagu yang ingin dipertahankan/diganti."
      );
      return;
    }

    const effectiveInstruction =
      trimmedInstruction.length >= 2
        ? trimmedInstruction
        : replaceTrackIds.length > 0
          ? "Ganti lagu yang ditandai dengan rekomendasi baru yang tetap selaras dengan nuansa playlist ini."
          : "Pertahankan lagu pilihan dan segarkan lagu lainnya agar alurnya makin pas.";

    const ok = await onRefinePlaylist({
      instruction: effectiveInstruction,
      keepTrackIds,
      replaceTrackIds,
    });

    if (ok) {
      onChangeTrackPreferences(() => ({}));
      onChangeRefineInstruction("");
      setPacingFilter("all");
    }
  };

  const totalDurationLabel = formatTotalDuration(playlist.tracks);
  const showVibeSummarySeparately =
    Boolean(playlist.vibe.summary) &&
    playlist.vibe.summary.trim().toLowerCase() !==
      playlist.description.trim().toLowerCase();

  const filterTabs: Array<{ id: PacingFilter; label: string; count: number }> = [
    { id: "all", label: "Semua", count: playlist.tracks.length },
    { id: "opening", label: "Opening", count: phaseCounts.opening },
    { id: "peak", label: "Peak", count: phaseCounts.peak },
    { id: "cooldown", label: "Cooldown", count: phaseCounts.cooldown },
  ];

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 py-8 pb-24 sm:px-8 lg:px-14 lg:py-10 lg:pb-12">
      <div className="grid grid-cols-1 items-start gap-7 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* LEFT COLUMN — HEADER, PACING TABS & TRACK CARDS */}
        <div className="min-w-0 space-y-5">
          {/* Refine Error Banner */}
          {refineError && (
            <ErrorBanner
              error={refineError}
              onRetry={onRetryRefine}
              onDismiss={onDismissRefineError}
              retryLabel="Coba Racik Ulang"
            />
          )}

          {/* Post-Refine Success Notice */}
          {lastRefineSummary && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-[#C6E0D0] bg-[#E6F0EA] px-4 py-3 text-[13px] text-[#165A3A]">
              <p className="font-medium">{lastRefineSummary}</p>
              <button
                type="button"
                onClick={onDismissRefineSummary}
                className="shrink-0 text-[12px] font-semibold hover:underline"
              >
                Tutup
              </button>
            </div>
          )}

          {/* Playlist Header Card (Matching FigCraft Screen 2) */}
          <section className="rounded-2xl border border-[#E5E8E3] bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E6F0EA] px-3 py-1 text-[12px] font-semibold text-[#165A3A]">
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-[#165A3A]"
                    aria-hidden="true"
                  />
                  {buildVerificationLabel(meta)}
                </span>
                <span className="rounded-full bg-[#F3F5F1] px-3 py-1 text-[12px] font-medium text-[#5C655E]">
                  {playlist.tracks.length} lagu · {totalDurationLabel}
                </span>
              </div>

              <button
                type="button"
                onClick={onBackToStudio}
                className="text-[13px] font-medium text-[#5C655E] transition-colors hover:text-[#141815]"
              >
                ← Ubah vibes / prompt
              </button>
            </div>

            <h1 className="mt-4 text-[26px] sm:text-[32px] font-bold leading-[1.18] tracking-[-0.025em] text-[#141815]">
              {playlist.title}
            </h1>

            <p className="mt-2 text-[14px] sm:text-[15px] leading-relaxed text-[#5C655E]">
              {showVibeSummarySeparately ? (
                <>
                  <span className="font-medium text-[#141815]">
                    {playlist.vibe.summary}
                  </span>
                  {" · "}
                  {playlist.description}
                </>
              ) : (
                playlist.description || playlist.vibe.summary
              )}
            </p>

            {/* Vibe Tags */}
            {playlist.vibeTags.length > 0 && (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {playlist.vibeTags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full bg-[#EEF2EC] px-3 py-1 text-[12px] font-medium text-[#4D5850]"
                  >
                    {tag.startsWith("#") ? tag : `#${tag}`}
                  </span>
                ))}
              </div>
            )}
          </section>

          {/* Pacing Filter Tabs */}
          <div
            role="tablist"
            aria-label="Filter fase pacing playlist"
            className="flex flex-wrap items-center gap-2"
          >
            {filterTabs.map((tab) => {
              const active = pacingFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setPacingFilter(tab.id)}
                  className={`rounded-full px-4 py-2 text-[13px] transition-colors ${
                    active
                      ? "bg-[#165A3A] font-semibold text-white"
                      : "border border-[#E5E8E3] bg-white font-medium text-[#141815] hover:border-[#CBD2C8] hover:bg-[#FAFBF9]"
                  }`}
                >
                  {tab.label} ({tab.count})
                </button>
              );
            })}
          </div>

          {/* Track Cards List */}
          <div className="overflow-hidden rounded-2xl border border-[#E5E8E3] bg-white divide-y divide-[#E5E8E3]">
            {filteredTracks.length === 0 ? (
              <div className="px-6 py-10 text-center text-[14px] text-[#5C655E]">
                Tidak ada lagu di fase ini.
              </div>
            ) : (
              filteredTracks.map((track) => {
                const isActiveTrack = player.activeTrack?.id === track.id;
                const isThisPlaying = isActiveTrack && player.isPlaying;
                const phaseSpec = PHASE_STYLES[track.phase];
                const isChanged = changedIdsSet.has(track.id);
                const pref = trackPreferences[track.id];
                const durationText = formatTrackDuration(track.durationMs);

                return (
                  <article
                    key={track.id}
                    className={`p-4 sm:px-5 sm:py-4 transition-colors ${
                      isActiveTrack
                        ? "bg-[#F4F9F6]"
                        : "bg-white hover:bg-[#FAFBF9]"
                    }`}
                  >
                    <div className="flex flex-col gap-3.5 xl:flex-row xl:items-center xl:justify-between">
                      {/* Left: Artwork + Title + Meta + Reason */}
                      <div className="flex min-w-0 items-start gap-3.5">
                        <TrackArtwork
                          artworkUrl={track.artworkUrl}
                          title={track.title}
                          size="md"
                        />

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="text-[15px] font-semibold leading-snug text-[#141815]">
                              {track.title}
                            </h2>
                            <span
                              className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${phaseSpec.badgeClass}`}
                            >
                              {phaseSpec.label}
                            </span>
                            {isChanged && (
                              <span className="inline-flex items-center rounded-full border border-[#BBDAC7] bg-[#E6F0EA] px-2.5 py-0.5 text-[11px] font-semibold text-[#165A3A]">
                                Baru diganti
                              </span>
                            )}
                          </div>

                          <p className="text-[13px] text-[#5C655E]">
                            <span className="font-medium text-[#3C463F]">
                              {track.artist}
                            </span>
                            {track.album ? ` · ${track.album}` : ""}
                            {durationText !== "—" ? ` · ${durationText}` : ""}
                            {!track.verified ? " · Fallback katalog" : ""}
                          </p>

                          {track.reason && (
                            <p className="text-[13px] italic leading-relaxed text-[#5C655E]">
                              “{track.reason}”
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Right: Preview + Pertahankan/Ganti + External Links */}
                      <div className="flex flex-wrap items-center gap-2 pl-[62px] xl:shrink-0 xl:pl-3">
                        {/* 30s Audio Preview Trigger */}
                        {track.previewUrl ? (
                          <button
                            type="button"
                            onClick={() => onTogglePlayTrack(track)}
                            aria-label={
                              isThisPlaying
                                ? `Jeda pratinjau ${track.title}`
                                : `Putar pratinjau 30 detik ${track.title}`
                            }
                            className={`inline-flex h-8 min-w-[74px] items-center justify-center gap-1.5 rounded-lg px-3 text-[12px] font-semibold tabular-nums transition-colors ${
                              isActiveTrack
                                ? "bg-[#165A3A] text-white hover:bg-[#124A30]"
                                : "border border-[#CBD2C8] bg-white text-[#141815] hover:border-[#165A3A]/50 hover:bg-[#F7F8F5]"
                            }`}
                          >
                            <span aria-hidden="true">
                              {isThisPlaying ? "❚❚" : "▶"}
                            </span>
                            <span>
                              {isActiveTrack
                                ? formatAudioTime(player.currentTime)
                                : "30s"}
                            </span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled
                            title="Cuplikan audio 30 detik tidak tersedia untuk lagu ini"
                            className="inline-flex h-8 cursor-not-allowed items-center justify-center rounded-lg bg-[#F1F3EF] px-3 text-[12px] font-medium text-[#8B948D]"
                          >
                            Tanpa preview
                          </button>
                        )}

                        {/* Pertahankan / Ganti Toggles */}
                        <div
                          className="inline-flex items-center gap-1.5"
                          role="group"
                          aria-label={`Aksi kurasi untuk ${track.title}`}
                        >
                          <button
                            type="button"
                            aria-pressed={pref === "keep"}
                            onClick={() =>
                              toggleTrackPreference(track.id, "keep")
                            }
                            className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[12px] font-semibold transition-colors ${
                              pref === "keep"
                                ? "border-[#BBDAC7] bg-[#E6F0EA] text-[#165A3A]"
                                : "border-[#E5E8E3] bg-white text-[#5C655E] hover:border-[#BBDAC7] hover:bg-[#F4F9F6] hover:text-[#165A3A]"
                            }`}
                          >
                            <span aria-hidden="true">✓</span>
                            <span>Pertahankan</span>
                          </button>

                          <button
                            type="button"
                            aria-pressed={pref === "replace"}
                            onClick={() =>
                              toggleTrackPreference(track.id, "replace")
                            }
                            className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[12px] font-semibold transition-colors ${
                              pref === "replace"
                                ? "border-[#EDC8BC] bg-[#FDF0EC] text-[#B54726]"
                                : "border-[#E5E8E3] bg-white text-[#5C655E] hover:border-[#EDC8BC] hover:bg-[#FDF6F4] hover:text-[#B54726]"
                            }`}
                          >
                            <span aria-hidden="true">↻</span>
                            <span>Ganti</span>
                          </button>
                        </div>

                        {/* External Links */}
                        <div className="flex items-center gap-1.5 pl-1 text-[12px] font-medium text-[#5C655E]">
                          <a
                            href={track.externalUrls.spotify}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="transition-colors hover:text-[#165A3A] hover:underline"
                          >
                            Spotify ↗
                          </a>
                          {track.externalUrls.appleMusic && (
                            <>
                              <span className="text-[#CBD2C8]" aria-hidden="true">
                                ·
                              </span>
                              <a
                                href={track.externalUrls.appleMusic}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="transition-colors hover:text-[#165A3A] hover:underline"
                              >
                                Apple ↗
                              </a>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </div>

        {/* RIGHT STICKY COLUMN — AUDIO PLAYER, REFINE PANEL & SAVE/COPY */}
        <aside className="space-y-4 lg:sticky lg:top-[92px]">
          {/* 30s Audio Mini-Player */}
          <AudioMiniPlayer
            player={player}
            playableTracks={playableTracks}
            onTogglePlayTrack={onTogglePlayTrack}
            onTogglePlayPause={onTogglePlayPause}
            onSeek={onSeek}
            onStop={onStopAudio}
          />

          {/* Interactive Refine Card (POST /api/playlists/refine) */}
          <form
            onSubmit={handleSubmitRefine}
            className="rounded-2xl border border-[#E5E8E3] bg-white p-5 space-y-4"
          >
            <div className="space-y-1">
              <h2 className="text-[17px] font-bold tracking-[-0.015em] text-[#141815]">
                Sesuaikan playlist ini
              </h2>
              <p className="text-[13px] leading-relaxed text-[#5C655E]">
                Geser nuansa atau ganti sebagian lagu tanpa mengulang dari nol.
              </p>
            </div>

            <div className="space-y-2">
              <label htmlFor="refine-instruction" className="sr-only">
                Instruksi penyesuaian playlist
              </label>
              <input
                id="refine-instruction"
                type="text"
                maxLength={500}
                value={refineInstruction}
                onChange={(e) => {
                  setRefineHint(null);
                  onChangeRefineInstruction(e.target.value);
                }}
                placeholder="lebih santai dan tambah lagu Indo 2000an"
                className="h-11 w-full rounded-[10px] border border-[#CBD2C8] bg-white px-3.5 text-[13px] text-[#141815] placeholder:text-[#7C857E] transition-colors focus:border-[#165A3A] focus:outline-none focus:ring-2 focus:ring-[#165A3A]/15"
              />

              {/* Quick Refine Instruction Chips */}
              <div className="flex flex-wrap gap-1.5">
                {QUICK_REFINE_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => {
                      setRefineHint(null);
                      onChangeRefineInstruction(chip);
                    }}
                    className="rounded-full border border-[#E5E8E3] bg-[#F7F8F5] px-2.5 py-1 text-[11px] font-medium text-[#5C655E] transition-colors hover:border-[#CBD2C8] hover:bg-white hover:text-[#141815]"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>

            {/* Summary Chips for Keep & Replace */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-[#E6F0EA] px-2.5 py-1 text-[12px] font-semibold text-[#165A3A]">
                  <span aria-hidden="true">✓</span>
                  <span>{keepTrackIds.length} dipertahankan</span>
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#FDF0EC] px-2.5 py-1 text-[12px] font-semibold text-[#B54726]">
                  <span aria-hidden="true">↻</span>
                  <span>{replaceTrackIds.length} akan diganti</span>
                </span>
              </div>

              {(keepTrackIds.length > 0 || replaceTrackIds.length > 0) && (
                <button
                  type="button"
                  onClick={() => onChangeTrackPreferences(() => ({}))}
                  className="text-[12px] font-medium text-[#5C655E] hover:text-[#141815] hover:underline"
                >
                  Reset
                </button>
              )}
            </div>

            {refineHint && (
              <p className="text-[12px] font-medium text-[#A93E22]">
                {refineHint}
              </p>
            )}

            <button
              type="submit"
              disabled={isRefining}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-[#165A3A] text-[14px] font-semibold text-white transition-colors hover:bg-[#124A30] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isRefining ? (
                <>
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                  <span>Meracik ulang...</span>
                </>
              ) : (
                <span>Racik Ulang Playlist</span>
              )}
            </button>
          </form>

          {/* Save & Copy Tracklist Buttons (Matching FigCraft Screen 2) */}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onSavePlaylist}
              className={`h-11 flex-1 rounded-[10px] border text-[14px] font-semibold transition-colors ${
                isSaved
                  ? "border-[#BBDAC7] bg-[#E6F0EA] text-[#165A3A] hover:bg-[#DAE9E0]"
                  : "border-[#CBD2C8] bg-white text-[#141815] hover:border-[#165A3A]/50 hover:bg-[#FAFBF9]"
              }`}
            >
              {isSaved ? "✓ Tersimpan di Koleksi" : "Simpan Playlist"}
            </button>

            <button
              type="button"
              onClick={onCopyPlaylist}
              className="h-11 shrink-0 rounded-[10px] border border-[#CBD2C8] bg-white px-4 text-[14px] font-semibold text-[#141815] transition-colors hover:border-[#165A3A]/50 hover:bg-[#FAFBF9]"
            >
              {copySuccess ? "✓ Tersalin" : "Salin Daftar"}
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
