"use client";

import { useEffect, useRef, useState } from "react";
import type {
  LanguageOption,
  SearchTrack,
  SeedTrackInput,
  VibeSuggestion,
  VibeSuggestResponse,
} from "@/lib/types/playlist";
import { ApiClientError, searchTracksApi } from "@/lib/client/api";
import { formatTrackDuration } from "@/lib/client/storage";
import { ErrorBanner } from "@/components/ErrorBanner";
import { TrackArtwork } from "@/components/TrackArtwork";

export interface StudioFormState {
  prompt: string;
  selectedTitle: string;
  moods: string[];
  language: LanguageOption;
  era: string;
  trackCount: number;
  seedTracks: SeedTrackInput[];
}

interface StudioViewProps {
  form: StudioFormState;
  onChangeForm: (updater: (prev: StudioFormState) => StudioFormState) => void;
  vibeResult: VibeSuggestResponse | null;
  isSuggesting: boolean;
  suggestError: ApiClientError | null;
  onSuggestVibes: () => void;
  onDismissSuggestError: () => void;
  generateError: ApiClientError | null;
  onGeneratePlaylist: (overrideTitle?: string) => void;
  onDismissGenerateError: () => void;
  isGenerating: boolean;
  hasActivePlaylist: boolean;
  activePlaylistTitle?: string;
  onReturnToActivePlaylist: () => void;
}

const EXAMPLE_PROMPTS: Array<{ label: string; prompt: string }> = [
  {
    label: "Galau rindu mantan",
    prompt:
      "buatkan aku playlist untuk galau rindu mantan dan berikan musik musik yang cocok",
  },
  {
    label: "Hujan malam sambil ngoding",
    prompt: "hujan malam sambil ngoding santai",
  },
  {
    label: "Nyetir malam nostalgia 2000-an",
    prompt: "nyetir malam di jalan lengang sambil nostalgia lagu Indonesia 2000-an",
  },
  {
    label: "Kopi pagi akustik hangat",
    prompt: "kopi pagi di rumah dengan gitar akustik hangat dan vokal lembut",
  },
];

const MOOD_OPTIONS = [
  "Galau",
  "Hujan & Tenang",
  "Fokus Kerja",
  "Nyetir Malam",
  "Kopi Pagi",
  "Nostalgia",
  "Hangat",
  "Melankolis",
  "Romantis",
  "Semangat",
];

const LANGUAGE_OPTIONS: Array<{ value: LanguageOption; label: string }> = [
  { value: "any", label: "Semua Bahasa" },
  { value: "id", label: "Indonesia" },
  { value: "en", label: "Inggris" },
  { value: "mixed", label: "Campuran ID + EN" },
];

const ERA_OPTIONS = [
  { value: "", label: "Semua Era" },
  { value: "2020s", label: "2020-an" },
  { value: "2010s", label: "2010-an" },
  { value: "2000s", label: "2000-an" },
  { value: "1990s", label: "90-an" },
  { value: "1980s", label: "80-an" },
];

const TRACK_COUNT_OPTIONS = [6, 8, 10, 12, 15, 20];

const ENERGY_LABELS: Record<VibeSuggestion["energy"], string> = {
  low: "Energi Tenang",
  medium: "Energi Seimbang",
  high: "Energi Tinggi",
};

function makeSeedKey(track: { id?: string; artist: string; title: string }): string {
  return `${track.artist.trim().toLowerCase()}::${track.title.trim().toLowerCase()}`;
}

export function StudioView({
  form,
  onChangeForm,
  vibeResult,
  isSuggesting,
  suggestError,
  onSuggestVibes,
  onDismissSuggestError,
  generateError,
  onGeneratePlaylist,
  onDismissGenerateError,
  isGenerating,
  hasActivePlaylist,
  activePlaylistTitle,
  onReturnToActivePlaylist,
}: StudioViewProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchTrack[]>([]);
  const [searchSource, setSearchSource] = useState<"spotify" | "itunes" | "none" | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<ApiClientError | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const searchAbortRef = useRef<AbortController | null>(null);

  const canSubmit =
    form.prompt.trim().length > 0 ||
    form.selectedTitle.trim().length > 0 ||
    form.moods.length > 0 ||
    form.seedTracks.length > 0;

  const canSuggest =
    form.prompt.trim().length > 0 ||
    form.moods.length > 0 ||
    form.seedTracks.length > 0;

  const runTrackSearch = async (rawQuery: string) => {
    const q = rawQuery.trim();
    if (!q) {
      setSearchResults([]);
      setSearchError(null);
      setHasSearched(false);
      setSearchSource(null);
      return;
    }

    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;

    setIsSearching(true);
    setSearchError(null);

    try {
      const res = await searchTracksApi(q, 6, controller.signal);
      setSearchResults(res.tracks);
      setSearchSource(res.source);
      setHasSearched(true);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (err instanceof ApiClientError) {
        setSearchError(err);
      } else {
        setSearchError(
          new ApiClientError({
            code: "INTERNAL_ERROR",
            status: 500,
            message: "Gagal mencari lagu.",
          })
        );
      }
    } finally {
      if (!controller.signal.aborted) {
        setIsSearching(false);
      }
    }
  };

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
    };
  }, []);

  const toggleMood = (mood: string) => {
    onChangeForm((prev) => {
      const exists = prev.moods.includes(mood);
      const nextMoods = exists
        ? prev.moods.filter((m) => m !== mood)
        : prev.moods.length < 8
          ? [...prev.moods, mood]
          : prev.moods;
      return { ...prev, moods: nextMoods };
    });
  };

  const isTrackInSeeds = (track: SearchTrack) => {
    const key = makeSeedKey(track);
    return form.seedTracks.some(
      (seed) => (seed.id && seed.id === track.id) || makeSeedKey(seed) === key
    );
  };

  const toggleSeedTrack = (track: SearchTrack) => {
    onChangeForm((prev) => {
      const key = makeSeedKey(track);
      const exists = prev.seedTracks.some(
        (seed) => (seed.id && seed.id === track.id) || makeSeedKey(seed) === key
      );
      if (exists) {
        return {
          ...prev,
          seedTracks: prev.seedTracks.filter(
            (seed) =>
              !(seed.id && seed.id === track.id) && makeSeedKey(seed) !== key
          ),
        };
      }
      if (prev.seedTracks.length >= 10) return prev;
      const seedInput: SeedTrackInput = {
        id: track.id,
        title: track.title,
        artist: track.artist,
        album: track.album,
        artworkUrl: track.artworkUrl,
        previewUrl: track.previewUrl,
        durationMs: track.durationMs,
        source: track.source,
      };
      return { ...prev, seedTracks: [...prev.seedTracks, seedInput] };
    });
  };

  const removeSeedTrackAt = (index: number) => {
    onChangeForm((prev) => ({
      ...prev,
      seedTracks: prev.seedTracks.filter((_, i) => i !== index),
    }));
  };

  const activeLanguageLabel =
    LANGUAGE_OPTIONS.find((item) => item.value === form.language)?.label ??
    "Semua Bahasa";

  const activeEraLabel =
    ERA_OPTIONS.find((item) => item.value === form.era)?.label ?? "Semua Era";

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 py-8 sm:px-8 lg:px-14 lg:py-10">
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_368px]">
        {/* LEFT COLUMN — STUDIO INPUT & DISCOVERY */}
        <div className="min-w-0 space-y-7">
          {/* Editorial Hero */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="space-y-1.5">
              <h1 className="text-[28px] sm:text-[34px] font-bold leading-[1.15] tracking-[-0.025em] text-[#141815]">
                Racik playlist sesuai nuansamu
              </h1>
              <p className="max-w-2xl text-[15px] leading-relaxed text-[#5C655E]">
                Ceritakan momen atau vibes yang kamu mau, pilih mood, tambahkan
                lagu awal bila perlu, lalu biarkan doktormusik menyusun alurnya.
              </p>
            </div>

            {hasActivePlaylist && (
              <button
                type="button"
                onClick={onReturnToActivePlaylist}
                className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full border border-[#D4E2D9] bg-[#E6F0EA] px-3.5 py-1.5 text-[13px] font-semibold text-[#165A3A] transition-colors hover:bg-[#DAE9E0]"
              >
                <span className="max-w-[180px] truncate">
                  {activePlaylistTitle || "Lihat hasil terakhir"}
                </span>
                <span aria-hidden="true">→</span>
              </button>
            )}
          </div>

          {/* Errors for Generate or Suggest */}
          {generateError && (
            <ErrorBanner
              error={generateError}
              onRetry={() => onGeneratePlaylist()}
              onDismiss={onDismissGenerateError}
              retryLabel="Coba Racik Lagi"
            />
          )}

          {suggestError && (
            <ErrorBanner
              error={suggestError}
              onRetry={onSuggestVibes}
              onDismiss={onDismissSuggestError}
              retryLabel="Coba Saran Lagi"
            />
          )}

          {/* Main Input Studio Card */}
          <div className="rounded-2xl border border-[#E5E8E3] bg-white p-5 sm:p-6 space-y-6">
            {/* Free-text prompt */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="vibe-prompt"
                  className="text-[14px] font-semibold text-[#141815]"
                >
                  Nuansa atau cerita playlist
                </label>
                {form.prompt.trim().length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onChangeForm((prev) => ({ ...prev, prompt: "" }))
                    }
                    className="text-[12px] font-medium text-[#5C655E] hover:text-[#141815]"
                  >
                    Bersihkan
                  </button>
                )}
              </div>

              <textarea
                id="vibe-prompt"
                rows={3}
                maxLength={800}
                value={form.prompt}
                onChange={(e) =>
                  onChangeForm((prev) => ({ ...prev, prompt: e.target.value }))
                }
                placeholder="Contoh: hujan malam sambil ngoding santai, akustik gitar hangat, vokal lembut, tempo pelan..."
                className="w-full resize-none rounded-xl border border-[#CBD2C8] bg-white px-4 py-3 text-[15px] leading-relaxed text-[#141815] placeholder:text-[#7C857E] transition-colors focus:border-[#165A3A] focus:outline-none focus:ring-2 focus:ring-[#165A3A]/15"
              />

              {/* Bahasa Indonesia Example Chips */}
              <div className="space-y-1.5 pt-0.5">
                <p className="text-[12px] font-medium text-[#5C655E]">
                  Coba contoh prompt:
                </p>
                <div className="flex flex-wrap gap-2">
                  {EXAMPLE_PROMPTS.map((example) => {
                    const isSelected = form.prompt.trim() === example.prompt;
                    return (
                      <button
                        key={example.label}
                        type="button"
                        onClick={() =>
                          onChangeForm((prev) => ({
                            ...prev,
                            prompt: example.prompt,
                          }))
                        }
                        className={`rounded-full border px-3 py-1.5 text-left text-[12px] font-medium transition-colors ${
                          isSelected
                            ? "border-[#165A3A] bg-[#E6F0EA] text-[#165A3A]"
                            : "border-[#E5E8E3] bg-[#F7F8F5] text-[#5C655E] hover:border-[#CBD2C8] hover:bg-white hover:text-[#141815]"
                        }`}
                      >
                        “{example.label}”
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Mood Pills Selector */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[14px] font-semibold text-[#141815]">
                  Pilih mood{" "}
                  <span className="font-normal text-[#5C655E]">(opsional)</span>
                </span>
                {form.moods.length > 0 && (
                  <span className="text-[12px] font-medium text-[#165A3A]">
                    {form.moods.length} dipilih
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {MOOD_OPTIONS.map((mood) => {
                  const active = form.moods.includes(mood);
                  return (
                    <button
                      key={mood}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleMood(mood)}
                      className={`rounded-full px-4 py-1.5 text-[13px] transition-colors ${
                        active
                          ? "bg-[#165A3A] font-semibold text-white"
                          : "border border-[#D8DDD6] bg-white font-medium text-[#141815] hover:border-[#165A3A]/50 hover:bg-[#F7F8F5]"
                      }`}
                    >
                      {mood}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional Controls: Judul, Bahasa, Era, Jumlah Lagu */}
            <div className="grid grid-cols-1 gap-4 border-t border-[#ECEFE9] pt-5 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <label
                  htmlFor="playlist-title"
                  className="text-[13px] font-semibold text-[#141815]"
                >
                  Judul playlist{" "}
                  <span className="font-normal text-[#5C655E]">
                    (opsional — kosongkan agar diracik otomatis)
                  </span>
                </label>
                <input
                  id="playlist-title"
                  type="text"
                  maxLength={160}
                  value={form.selectedTitle}
                  onChange={(e) =>
                    onChangeForm((prev) => ({
                      ...prev,
                      selectedTitle: e.target.value,
                    }))
                  }
                  placeholder="Misal: Hujan Sore di Kemang"
                  className="h-11 w-full rounded-[10px] border border-[#CBD2C8] bg-white px-3.5 text-[14px] text-[#141815] placeholder:text-[#7C857E] transition-colors focus:border-[#165A3A] focus:outline-none focus:ring-2 focus:ring-[#165A3A]/15"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="language-select"
                  className="text-[13px] font-semibold text-[#141815]"
                >
                  Bahasa lagu
                </label>
                <select
                  id="language-select"
                  value={form.language}
                  onChange={(e) =>
                    onChangeForm((prev) => ({
                      ...prev,
                      language: e.target.value as LanguageOption,
                    }))
                  }
                  className="h-11 w-full rounded-[10px] border border-[#CBD2C8] bg-white px-3.5 text-[14px] text-[#141815] transition-colors focus:border-[#165A3A] focus:outline-none focus:ring-2 focus:ring-[#165A3A]/15"
                >
                  {LANGUAGE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="era-select"
                  className="text-[13px] font-semibold text-[#141815]"
                >
                  Era musik
                </label>
                <select
                  id="era-select"
                  value={form.era}
                  onChange={(e) =>
                    onChangeForm((prev) => ({ ...prev, era: e.target.value }))
                  }
                  className="h-11 w-full rounded-[10px] border border-[#CBD2C8] bg-white px-3.5 text-[14px] text-[#141815] transition-colors focus:border-[#165A3A] focus:outline-none focus:ring-2 focus:ring-[#165A3A]/15"
                >
                  {ERA_OPTIONS.map((opt) => (
                    <option key={opt.value || "all"} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2 sm:col-span-2">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-semibold text-[#141815]">
                    Jumlah lagu
                  </span>
                  <span className="text-[12px] font-medium text-[#5C655E]">
                    {form.trackCount} lagu · Opening → Peak → Cooldown
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {TRACK_COUNT_OPTIONS.map((count) => {
                    const active = form.trackCount === count;
                    return (
                      <button
                        key={count}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          onChangeForm((prev) => ({
                            ...prev,
                            trackCount: count,
                          }))
                        }
                        className={`min-w-[52px] rounded-lg px-3 py-1.5 text-[13px] transition-colors ${
                          active
                            ? "bg-[#E6F0EA] font-semibold text-[#165A3A] ring-1 ring-[#165A3A]/40"
                            : "border border-[#E5E8E3] bg-[#F7F8F5] font-medium text-[#5C655E] hover:border-[#CBD2C8] hover:bg-white hover:text-[#141815]"
                        }`}
                      >
                        {count}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Primary & Secondary Action Bar */}
            <div className="flex flex-col gap-2.5 border-t border-[#ECEFE9] pt-5 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                disabled={!canSuggest || isSuggesting || isGenerating}
                onClick={onSuggestVibes}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-[10px] border border-[#CBD2C8] bg-white px-4 text-[14px] font-semibold text-[#141815] transition-colors hover:border-[#165A3A]/50 hover:bg-[#F7F8F5] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSuggesting ? (
                  <>
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#165A3A]/25 border-t-[#165A3A]" />
                    <span>Mencari saran judul...</span>
                  </>
                ) : (
                  <>
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="h-4 w-4 text-[#165A3A]"
                      aria-hidden="true"
                    >
                      <path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z" />
                    </svg>
                    <span>Saran Judul</span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={!canSubmit || isGenerating}
                onClick={() => onGeneratePlaylist()}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-[10px] bg-[#165A3A] px-6 text-[14px] font-semibold text-white transition-colors hover:bg-[#124A30] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span>Racik Playlist</span>
                <span aria-hidden="true">→</span>
              </button>
            </div>
          </div>

          {/* Vibe Suggestions Section (when POST /api/vibes/suggest returns) */}
          {vibeResult && (
            <section className="space-y-3.5" aria-label="Saran judul dan arah vibes">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
                <div>
                  <h2 className="text-[18px] font-bold tracking-[-0.015em] text-[#141815]">
                    Saran judul untuk nuansamu
                  </h2>
                  <p className="text-[13px] text-[#5C655E]">
                    {vibeResult.normalizedVibe.summary}
                  </p>
                </div>
                <span className="text-[12px] font-medium text-[#5C655E]">
                  Pilih salah satu judul
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {vibeResult.suggestions.map((suggestion) => {
                  const selected =
                    form.selectedTitle.trim().toLowerCase() ===
                    suggestion.title.trim().toLowerCase();
                  return (
                    <div
                      key={suggestion.id}
                      className={`flex flex-col justify-between rounded-2xl border p-4 transition-colors ${
                        selected
                          ? "border-[#165A3A] bg-[#F4F9F6]"
                          : "border-[#E5E8E3] bg-white hover:border-[#CBD2C8]"
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-[15px] font-semibold leading-snug text-[#141815]">
                            {suggestion.title}
                          </h3>
                          <span className="shrink-0 rounded-full bg-[#F3F5F1] px-2.5 py-0.5 text-[11px] font-medium text-[#5C655E]">
                            {ENERGY_LABELS[suggestion.energy]}
                          </span>
                        </div>

                        <p className="text-[13px] leading-relaxed text-[#5C655E]">
                          {suggestion.description}
                        </p>

                        {suggestion.sampleArtists.length > 0 && (
                          <p className="text-[12px] text-[#5C655E]">
                            <span className="font-medium text-[#141815]">
                              Nuansa artis:{" "}
                            </span>
                            {suggestion.sampleArtists.slice(0, 4).join(", ")}
                          </p>
                        )}

                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {suggestion.vibeTags.slice(0, 4).map((tag) => (
                            <span
                              key={tag}
                              className="rounded-full bg-[#EEF2EC] px-2.5 py-0.5 text-[11px] font-medium text-[#5C655E]"
                            >
                              {tag.startsWith("#") ? tag : `#${tag}`}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="mt-4 flex items-center gap-2 pt-3 border-t border-[#ECEFE9]">
                        <button
                          type="button"
                          onClick={() =>
                            onChangeForm((prev) => ({
                              ...prev,
                              selectedTitle: suggestion.title,
                            }))
                          }
                          className={`flex-1 rounded-lg px-3 py-1.5 text-[12px] font-semibold transition-colors ${
                            selected
                              ? "bg-[#E6F0EA] text-[#165A3A]"
                              : "border border-[#CBD2C8] bg-white text-[#141815] hover:bg-[#F7F8F5]"
                          }`}
                        >
                          {selected ? "✓ Judul dipilih" : "Pakai Judul"}
                        </button>
                        <button
                          type="button"
                          disabled={isGenerating}
                          onClick={() => {
                            onChangeForm((prev) => ({
                              ...prev,
                              selectedTitle: suggestion.title,
                            }));
                            onGeneratePlaylist(suggestion.title);
                          }}
                          className="rounded-lg bg-[#165A3A] px-3 py-1.5 text-[12px] font-semibold text-white transition-colors hover:bg-[#124A30] disabled:opacity-50"
                        >
                          Racik →
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Optional Seed Track Search (GET /api/tracks/search?q=...&limit=6) */}
          <section className="space-y-3" aria-label="Tambah lagu awal">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-[18px] font-bold tracking-[-0.015em] text-[#141815]">
                  Tambah lagu awal{" "}
                  <span className="text-[14px] font-normal text-[#5C655E]">
                    (opsional)
                  </span>
                </h2>
                <p className="text-[13px] text-[#5C655E]">
                  Cari lagu referensi sebagai patokan rasa musik playlist-mu.
                </p>
              </div>
              {searchResults.length > 0 && (
                <span className="text-[13px] font-medium text-[#5C655E]">
                  {searchResults.length} lagu ditemukan
                  {searchSource && searchSource !== "none"
                    ? ` · ${searchSource === "itunes" ? "iTunes" : "Spotify"}`
                    : ""}
                </span>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runTrackSearch(searchQuery);
              }}
              className="flex flex-col gap-2.5 sm:flex-row"
            >
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari judul lagu atau artis... mis. Sal Priadi, Nadin Amizah, Hindia"
                className="h-11 flex-1 rounded-[10px] border border-[#E5E8E3] bg-white px-4 text-[14px] text-[#141815] placeholder:text-[#7C857E] transition-colors focus:border-[#165A3A] focus:outline-none focus:ring-2 focus:ring-[#165A3A]/15"
              />
              <button
                type="submit"
                disabled={isSearching || searchQuery.trim().length === 0}
                className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-[10px] bg-[#165A3A] px-5 text-[14px] font-semibold text-white transition-colors hover:bg-[#124A30] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSearching ? (
                  <>
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                    <span>Mencari...</span>
                  </>
                ) : (
                  <span>Cari Lagu</span>
                )}
              </button>
            </form>

            {searchError && (
              <ErrorBanner
                error={searchError}
                onRetry={() => void runTrackSearch(searchQuery)}
                onDismiss={() => setSearchError(null)}
              />
            )}

            {hasSearched && !isSearching && searchResults.length === 0 && !searchError && (
              <div className="rounded-2xl border border-[#E5E8E3] bg-white px-5 py-6 text-center text-[13px] text-[#5C655E]">
                Tidak ada lagu yang cocok untuk “{searchQuery.trim()}”. Coba
                judul atau nama artis lain.
              </div>
            )}

            {searchResults.length > 0 && (
              <div className="overflow-hidden rounded-2xl border border-[#E5E8E3] bg-white divide-y divide-[#E5E8E3]">
                {searchResults.map((track) => {
                  const added = isTrackInSeeds(track);
                  return (
                    <div
                      key={track.id}
                      className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[#FAFBF9]"
                    >
                      <div className="flex min-w-0 items-center gap-3.5">
                        <TrackArtwork
                          artworkUrl={track.artworkUrl}
                          title={track.title}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-[14px] font-semibold text-[#141815]">
                            {track.title}
                          </p>
                          <p className="truncate text-[13px] text-[#5C655E]">
                            {track.artist}
                            {track.album ? ` · ${track.album}` : ""}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-3">
                        <span className="hidden sm:inline text-[13px] font-medium tabular-nums text-[#5C655E]">
                          {formatTrackDuration(track.durationMs)}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleSeedTrack(track)}
                          className={`h-8 rounded-lg px-3 text-[13px] font-semibold transition-colors ${
                            added
                              ? "bg-[#E6F0EA] text-[#165A3A] hover:bg-[#D8E9DF]"
                              : "border border-[#CBD2C8] bg-white text-[#141815] hover:border-[#165A3A]/50 hover:bg-[#F7F8F5]"
                          }`}
                        >
                          {added ? "Ditambahkan" : "+ Tambah"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* RIGHT COLUMN — STUDIO SUMMARY CARD (Matching FigCraft Screen 1) */}
        <aside className="lg:sticky lg:top-[92px]">
          <div className="rounded-2xl border border-[#E5E8E3] bg-white p-5 space-y-5">
            {/* Deep Forest Green Live Summary Card */}
            <div className="rounded-xl bg-[#165A3A] p-5 text-white">
              <p className="text-[12px] font-medium text-[#CBE3D5]">
                {form.moods.length > 0
                  ? form.moods.slice(0, 3).join(" · ")
                  : "Ringkasan Racikan"}
              </p>
              <h2 className="mt-2 text-[22px] font-bold leading-snug tracking-[-0.02em] text-white">
                {form.selectedTitle.trim() || "Playlist Barumu"}
              </h2>
              <p className="mt-2 text-[13px] text-[#D7EAE0]">
                {form.trackCount} lagu · {activeLanguageLabel}
                {form.era ? ` · ${activeEraLabel}` : ""}
              </p>
            </div>

            {/* Selected Seed Tracks */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-[14px] font-semibold text-[#141815]">
                  Lagu awal referensi
                </h3>
                <span className="text-[12px] font-medium text-[#5C655E]">
                  {form.seedTracks.length}/10
                </span>
              </div>

              {form.seedTracks.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#D6DCD3] bg-[#F9FAF8] px-4 py-4 text-center text-[13px] leading-relaxed text-[#5C655E]">
                  Opsional: cari & tambahkan lagu awal di sebelah kiri untuk
                  mengarahkan rasa musiknya.
                </div>
              ) : (
                <ul className="space-y-2">
                  {form.seedTracks.map((seed, idx) => (
                    <li
                      key={`${seed.id ?? seed.title}-${idx}`}
                      className="flex items-center justify-between gap-2.5 rounded-xl bg-[#F7F8F5] px-3 py-2.5"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="w-5 shrink-0 text-[12px] font-semibold tabular-nums text-[#5C655E]">
                          {String(idx + 1).padStart(2, "0")}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-semibold text-[#141815]">
                            {seed.title}
                          </p>
                          <p className="truncate text-[12px] text-[#5C655E]">
                            {seed.artist}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeSeedTrackAt(idx)}
                        aria-label={`Hapus ${seed.title} dari lagu awal`}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#5C655E] transition-colors hover:bg-[#E5E8E3] hover:text-[#141815]"
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Quick CTA inside sidebar */}
            <div className="space-y-2 pt-1">
              <button
                type="button"
                disabled={!canSubmit || isGenerating}
                onClick={() => onGeneratePlaylist()}
                className="w-full h-11 rounded-[10px] bg-[#165A3A] text-[14px] font-semibold text-white transition-colors hover:bg-[#124A30] disabled:cursor-not-allowed disabled:opacity-50"
              >
                Racik Playlist
              </button>
              {!canSubmit && (
                <p className="text-center text-[12px] text-[#5C655E]">
                  Tulis nuansa, pilih mood, atau tambahkan minimal 1 lagu awal.
                </p>
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
