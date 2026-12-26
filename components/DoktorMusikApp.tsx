"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type {
  Playlist,
  PlaylistMeta,
  Track,
  VibeSuggestResponse,
} from "@/lib/types/playlist";
import {
  ApiClientError,
  generatePlaylistApi,
  refinePlaylistApi,
  suggestVibesApi,
} from "@/lib/client/api";
import {
  formatPlaylistAsText,
  getServerSavedPlaylistsSnapshot,
  loadSavedPlaylists,
  removeSavedPlaylist,
  subscribeSavedPlaylists,
  upsertSavedPlaylist,
  type SavedPlaylistEntry,
} from "@/lib/client/storage";
import { TopNav, type AppTab } from "@/components/TopNav";
import { StudioView, type StudioFormState } from "@/components/StudioView";
import { LoadingPlaylistState } from "@/components/LoadingPlaylistState";
import {
  PlaylistResultView,
  type TrackPreference,
} from "@/components/PlaylistResultView";
import {
  MobileStickyAudioBar,
  type AudioPlayerState,
} from "@/components/AudioMiniPlayer";
import { KoleksiView } from "@/components/KoleksiView";

const INITIAL_STUDIO_FORM: StudioFormState = {
  prompt: "",
  selectedTitle: "",
  moods: [],
  language: "any",
  era: "",
  trackCount: 12,
  seedTracks: [],
};

const INITIAL_AUDIO_STATE: AudioPlayerState = {
  activeTrack: null,
  isPlaying: false,
  isLoading: false,
  currentTime: 0,
  duration: 30,
  audioError: null,
};

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy fallback
    }
  }
  if (typeof document === "undefined") return false;
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function DoktorMusikApp() {
  const [activeTab, setActiveTab] = useState<AppTab>("buat");
  const [studioMode, setStudioMode] = useState<"input" | "result">("input");
  const [form, setForm] = useState<StudioFormState>(INITIAL_STUDIO_FORM);

  // Vibes Suggest state
  const [vibeResult, setVibeResult] = useState<VibeSuggestResponse | null>(null);
  const [isSuggesting, setIsSuggesting] = useState(false);
  const [suggestError, setSuggestError] = useState<ApiClientError | null>(null);

  // Playlist Generate & Result state
  const [activePlaylist, setActivePlaylist] = useState<Playlist | null>(null);
  const [activeMeta, setActiveMeta] = useState<PlaylistMeta | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<ApiClientError | null>(null);

  // Refine state
  const [isRefining, setIsRefining] = useState(false);
  const [refineError, setRefineError] = useState<ApiClientError | null>(null);
  const [lastRefineSummary, setLastRefineSummary] = useState<string | null>(null);
  const [trackPreferences, setTrackPreferences] = useState<
    Record<string, TrackPreference>
  >({});
  const [refineInstruction, setRefineInstruction] = useState("");
  const lastRefineParamsRef = useRef<{
    instruction: string;
    keepTrackIds: string[];
    replaceTrackIds: string[];
  } | null>(null);

  // Copy feedback state
  const [resultCopySuccess, setResultCopySuccess] = useState(false);
  const [koleksiCopiedId, setKoleksiCopiedId] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  // Saved playlists synced cleanly with localStorage (SSR-safe)
  const savedPlaylists = useSyncExternalStore(
    subscribeSavedPlaylists,
    loadSavedPlaylists,
    getServerSavedPlaylistsSnapshot
  );

  // Single HTML5 Audio preview player state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [audioPlayer, setAudioPlayer] =
    useState<AudioPlayerState>(INITIAL_AUDIO_STATE);

  const stopAudio = useCallback(() => {
    const el = audioRef.current;
    if (el) {
      el.pause();
      el.removeAttribute("src");
      el.load();
    }
    setAudioPlayer(INITIAL_AUDIO_STATE);
  }, []);

  const handleTogglePlayTrack = useCallback((track: Track) => {
    if (!track.previewUrl) return;
    const el = audioRef.current;
    if (!el) return;

    setAudioPlayer((prev) => {
      if (prev.activeTrack?.id === track.id) {
        if (prev.isPlaying) {
          el.pause();
          return { ...prev, isPlaying: false, audioError: null };
        }
        void el.play().catch(() => {
          setAudioPlayer((curr) => ({
            ...curr,
            isPlaying: false,
            isLoading: false,
            audioError: "Cuplikan audio tidak dapat diputar di browser ini.",
          }));
        });
        return { ...prev, isPlaying: true, audioError: null };
      }

      el.pause();
      el.src = track.previewUrl!;
      el.currentTime = 0;
      void el.play().catch(() => {
        setAudioPlayer((curr) => ({
          ...curr,
          isPlaying: false,
          isLoading: false,
          audioError: "Cuplikan audio tidak dapat diputar di browser ini.",
        }));
      });

      return {
        activeTrack: track,
        isPlaying: true,
        isLoading: true,
        currentTime: 0,
        duration: 30,
        audioError: null,
      };
    });
  }, []);

  const handleTogglePlayPause = useCallback(() => {
    const el = audioRef.current;
    if (!el || !audioPlayer.activeTrack) return;

    if (audioPlayer.isPlaying) {
      el.pause();
      setAudioPlayer((prev) => ({ ...prev, isPlaying: false }));
    } else {
      void el.play().catch(() => {
        setAudioPlayer((prev) => ({
          ...prev,
          isPlaying: false,
          audioError: "Cuplikan audio tidak dapat diputar di browser ini.",
        }));
      });
      setAudioPlayer((prev) => ({ ...prev, isPlaying: true, audioError: null }));
    }
  }, [audioPlayer.activeTrack, audioPlayer.isPlaying]);

  const handleSeekAudio = useCallback((seconds: number) => {
    const el = audioRef.current;
    if (!el) return;
    const clamped = Math.max(0, seconds);
    el.currentTime = clamped;
    setAudioPlayer((prev) => ({ ...prev, currentTime: clamped }));
  }, []);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  // API: POST /api/vibes/suggest
  const handleSuggestVibes = async () => {
    setSuggestError(null);
    setIsSuggesting(true);
    try {
      const result = await suggestVibesApi({
        prompt: form.prompt.trim() || undefined,
        moods: form.moods.length > 0 ? form.moods : undefined,
        language: form.language,
        era: form.era || undefined,
        seedTracks: form.seedTracks.length > 0 ? form.seedTracks : undefined,
      });
      setVibeResult(result);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setSuggestError(err);
      } else {
        setSuggestError(
          new ApiClientError({
            code: "INTERNAL_ERROR",
            status: 500,
            message: "Gagal memuat saran judul.",
          })
        );
      }
    } finally {
      setIsSuggesting(false);
    }
  };

  // API: POST /api/playlists/generate
  const handleGeneratePlaylist = async (overrideTitle?: string) => {
    stopAudio();
    setGenerateError(null);
    setRefineError(null);
    setLastRefineSummary(null);
    setIsGenerating(true);

    const chosenTitle =
      overrideTitle !== undefined ? overrideTitle : form.selectedTitle;

    try {
      const response = await generatePlaylistApi({
        prompt: form.prompt.trim() || undefined,
        selectedTitle: chosenTitle.trim() || undefined,
        moods: form.moods.length > 0 ? form.moods : undefined,
        language: form.language,
        era: form.era || undefined,
        seedTracks: form.seedTracks.length > 0 ? form.seedTracks : undefined,
        trackCount: form.trackCount,
      });
      setActivePlaylist(response.playlist);
      setActiveMeta(response.meta);
      setTrackPreferences({});
      setRefineInstruction("");
      lastRefineParamsRef.current = null;
      setStudioMode("result");
      setActiveTab("buat");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setGenerateError(err);
      } else {
        setGenerateError(
          new ApiClientError({
            code: "INTERNAL_ERROR",
            status: 500,
            message: "Gagal meracik playlist.",
          })
        );
      }
    } finally {
      setIsGenerating(false);
    }
  };

  // API: POST /api/playlists/refine
  const handleRefinePlaylist = async (params: {
    instruction: string;
    keepTrackIds: string[];
    replaceTrackIds: string[];
  }): Promise<boolean> => {
    if (!activePlaylist) return false;
    lastRefineParamsRef.current = params;
    stopAudio();
    setRefineError(null);
    setLastRefineSummary(null);
    setIsRefining(true);

    try {
      const response = await refinePlaylistApi({
        currentPlaylist: activePlaylist,
        instruction: params.instruction,
        keepTrackIds:
          params.keepTrackIds.length > 0 ? params.keepTrackIds : undefined,
        replaceTrackIds:
          params.replaceTrackIds.length > 0 ? params.replaceTrackIds : undefined,
      });

      setActivePlaylist(response.playlist);
      setActiveMeta(response.meta);

      const changedCount = response.meta.changedTrackIds.length;
      setLastRefineSummary(
        changedCount > 0
          ? `Playlist diperbarui — ${changedCount} lagu baru diracik dan ditandai dengan lencana “Baru diganti”.`
          : "Playlist berhasil disesuaikan sesuai arahanmu."
      );
      window.scrollTo({ top: 0, behavior: "smooth" });
      return true;
    } catch (err) {
      if (err instanceof ApiClientError) {
        setRefineError(err);
      } else {
        setRefineError(
          new ApiClientError({
            code: "INTERNAL_ERROR",
            status: 500,
            message: "Gagal meracik ulang playlist.",
          })
        );
      }
      return false;
    } finally {
      setIsRefining(false);
    }
  };

  const handleRetryRefine = () => {
    const lastParams = lastRefineParamsRef.current;
    if (lastParams) {
      void handleRefinePlaylist(lastParams);
    }
  };

  // Save / Load / Delete / Copy for Koleksi Saya
  const isCurrentPlaylistSaved = Boolean(
    activePlaylist &&
      savedPlaylists.some(
        (entry) =>
          entry.playlist.id === activePlaylist.id &&
          entry.playlist.title === activePlaylist.title &&
          entry.playlist.tracks.map((t) => t.id).join(",") ===
            activePlaylist.tracks.map((t) => t.id).join(",")
      )
  );

  const handleSaveCurrentPlaylist = () => {
    if (!activePlaylist || !activeMeta) return;
    upsertSavedPlaylist(savedPlaylists, activePlaylist, activeMeta);
  };

  const handleCopyCurrentPlaylist = async () => {
    if (!activePlaylist) return;
    const text = formatPlaylistAsText(activePlaylist);
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setResultCopySuccess(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setResultCopySuccess(false);
      }, 2200);
    }
  };

  const handleCopySavedEntry = async (entry: SavedPlaylistEntry) => {
    const text = formatPlaylistAsText(entry.playlist);
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setKoleksiCopiedId(entry.playlist.id);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setKoleksiCopiedId(null);
      }, 2200);
    }
  };

  const handleLoadSavedEntry = (entry: SavedPlaylistEntry) => {
    stopAudio();
    setActivePlaylist(entry.playlist);
    setActiveMeta(entry.meta);
    setTrackPreferences({});
    setRefineInstruction("");
    lastRefineParamsRef.current = null;
    setRefineError(null);
    setLastRefineSummary(null);
    setStudioMode("result");
    setActiveTab("buat");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleDeleteSavedEntry = (playlistId: string) => {
    removeSavedPlaylist(savedPlaylists, playlistId);
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F7F8F5] text-[#141815]">
      <TopNav
        activeTab={activeTab}
        onSelectTab={(tab) => setActiveTab(tab)}
        savedCount={savedPlaylists.length}
        hasActivePlaylist={Boolean(activePlaylist)}
        onResetToStudio={() => setStudioMode("input")}
      />

      {/* Shared Hidden HTML5 Audio Element for 30s Previews */}
      <audio
        ref={audioRef}
        preload="none"
        onLoadedMetadata={(e) => {
          const dur = e.currentTarget.duration;
          setAudioPlayer((prev) => ({
            ...prev,
            duration: Number.isFinite(dur) && dur > 0 ? dur : 30,
            isLoading: false,
          }));
        }}
        onCanPlay={() => {
          setAudioPlayer((prev) => ({ ...prev, isLoading: false }));
        }}
        onTimeUpdate={(e) => {
          setAudioPlayer((prev) => ({
            ...prev,
            currentTime: e.currentTarget.currentTime,
          }));
        }}
        onEnded={() => {
          setAudioPlayer((prev) => ({
            ...prev,
            isPlaying: false,
            currentTime: 0,
          }));
        }}
        onError={() => {
          setAudioPlayer((prev) => ({
            ...prev,
            isPlaying: false,
            isLoading: false,
            audioError: "Cuplikan audio 30 detik tidak tersedia atau gagal dimuat.",
          }));
        }}
      />

      <main className="flex-1">
        {activeTab === "koleksi" ? (
          <KoleksiView
            entries={savedPlaylists}
            activePlaylistId={activePlaylist?.id}
            onLoadPlaylist={handleLoadSavedEntry}
            onDeletePlaylist={handleDeleteSavedEntry}
            onCopyPlaylist={handleCopySavedEntry}
            copiedPlaylistId={koleksiCopiedId}
            onGoToStudio={() => {
              setActiveTab("buat");
              setStudioMode("input");
            }}
          />
        ) : isGenerating ? (
          <LoadingPlaylistState mode="generate" />
        ) : isRefining ? (
          <LoadingPlaylistState mode="refine" />
        ) : studioMode === "result" && activePlaylist && activeMeta ? (
          <PlaylistResultView
            key={activePlaylist.id}
            playlist={activePlaylist}
            meta={activeMeta}
            player={audioPlayer}
            onTogglePlayTrack={handleTogglePlayTrack}
            onTogglePlayPause={handleTogglePlayPause}
            onSeek={handleSeekAudio}
            onStopAudio={stopAudio}
            onBackToStudio={() => {
              setStudioMode("input");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            trackPreferences={trackPreferences}
            onChangeTrackPreferences={setTrackPreferences}
            refineInstruction={refineInstruction}
            onChangeRefineInstruction={setRefineInstruction}
            onRefinePlaylist={handleRefinePlaylist}
            isRefining={isRefining}
            refineError={refineError}
            onRetryRefine={handleRetryRefine}
            onDismissRefineError={() => setRefineError(null)}
            isSaved={isCurrentPlaylistSaved}
            onSavePlaylist={handleSaveCurrentPlaylist}
            onCopyPlaylist={handleCopyCurrentPlaylist}
            copySuccess={resultCopySuccess}
            lastRefineSummary={lastRefineSummary}
            onDismissRefineSummary={() => setLastRefineSummary(null)}
          />
        ) : (
          <StudioView
            form={form}
            onChangeForm={setForm}
            vibeResult={vibeResult}
            isSuggesting={isSuggesting}
            suggestError={suggestError}
            onSuggestVibes={() => void handleSuggestVibes()}
            onDismissSuggestError={() => setSuggestError(null)}
            generateError={generateError}
            onGeneratePlaylist={(overrideTitle) =>
              void handleGeneratePlaylist(overrideTitle)
            }
            onDismissGenerateError={() => setGenerateError(null)}
            isGenerating={isGenerating}
            hasActivePlaylist={Boolean(activePlaylist)}
            activePlaylistTitle={activePlaylist?.title}
            onReturnToActivePlaylist={() => setStudioMode("result")}
          />
        )}
      </main>

      {/* Mobile Sticky Audio Bar when playing/paused */}
      {activeTab === "buat" && studioMode === "result" && !isRefining && (
        <MobileStickyAudioBar
          player={audioPlayer}
          onTogglePlayPause={handleTogglePlayPause}
          onStop={stopAudio}
        />
      )}
    </div>
  );
}
