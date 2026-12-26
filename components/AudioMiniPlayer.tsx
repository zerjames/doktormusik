"use client";

import type { Track } from "@/lib/types/playlist";
import { formatAudioTime } from "@/lib/client/storage";

export interface AudioPlayerState {
  activeTrack: Track | null;
  isPlaying: boolean;
  isLoading: boolean;
  currentTime: number;
  duration: number;
  audioError: string | null;
}

interface AudioMiniPlayerProps {
  player: AudioPlayerState;
  playableTracks: Track[];
  onTogglePlayTrack: (track: Track) => void;
  onTogglePlayPause: () => void;
  onSeek: (seconds: number) => void;
  onStop: () => void;
}

export function AudioMiniPlayer({
  player,
  playableTracks,
  onTogglePlayTrack,
  onTogglePlayPause,
  onSeek,
  onStop,
}: AudioMiniPlayerProps) {
  const { activeTrack, isPlaying, isLoading, currentTime, duration, audioError } =
    player;
  const effectiveDuration = duration > 0 ? duration : 30;
  const progressPct = Math.min(
    100,
    Math.max(0, (currentTime / effectiveDuration) * 100)
  );

  const currentIdx = activeTrack
    ? playableTracks.findIndex((t) => t.id === activeTrack.id)
    : -1;

  const handleStep = (delta: -1 | 1) => {
    if (playableTracks.length === 0) return;
    if (currentIdx === -1) {
      onTogglePlayTrack(playableTracks[0]);
      return;
    }
    const nextIdx =
      (currentIdx + delta + playableTracks.length) % playableTracks.length;
    onTogglePlayTrack(playableTracks[nextIdx]);
  };

  const statusText = !activeTrack
    ? "PREVIEW 30 DETIK · SIAP DIPUTAR"
    : isLoading
      ? "PREVIEW 30 DETIK · MEMUAT AUDIO..."
      : isPlaying
        ? "PREVIEW 30 DETIK · SEDANG DIPUTAR"
        : "PREVIEW 30 DETIK · DIJEDA";

  return (
    <div className="rounded-2xl bg-[#165A3A] p-5 text-white shadow-[0_1px_2px_rgba(20,24,21,0.06)]">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold tracking-[0.06em] text-[#B9DAC7]">
          {statusText}
        </p>
        {activeTrack && (
          <button
            type="button"
            onClick={onStop}
            className="rounded-md px-1.5 py-0.5 text-[11px] font-medium text-[#CBE3D5] transition-colors hover:bg-white/10 hover:text-white"
            aria-label="Hentikan pratinjau audio"
          >
            Hentikan
          </button>
        )}
      </div>

      {activeTrack ? (
        <div className="mt-2.5 space-y-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-[16px] font-bold leading-snug text-white">
                {activeTrack.title}
              </p>
              <p className="truncate text-[13px] text-[#D2E8DC]">
                {activeTrack.artist}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {playableTracks.length > 1 && (
                <button
                  type="button"
                  onClick={() => handleStep(-1)}
                  aria-label="Preview lagu sebelumnya"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    className="h-3.5 w-3.5"
                    aria-hidden="true"
                  >
                    <path d="M6 6h2v12H6zm3.5 6 8.5 6V6z" />
                  </svg>
                </button>
              )}

              <button
                type="button"
                onClick={onTogglePlayPause}
                aria-label={isPlaying ? "Jeda pratinjau" : "Putar pratinjau"}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#165A3A] transition-transform hover:scale-[1.03] active:scale-[0.98]"
              >
                {isPlaying ? (
                  <svg
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    className="h-4 w-4"
                    aria-hidden="true"
                  >
                    <rect x="6" y="5" width="4" height="14" rx="1" />
                    <rect x="14" y="5" width="4" height="14" rx="1" />
                  </svg>
                ) : (
                  <svg
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    className="h-4 w-4 translate-x-[1px]"
                    aria-hidden="true"
                  >
                    <path d="M8 5.14v14l11-7-11-7z" />
                  </svg>
                )}
              </button>

              {playableTracks.length > 1 && (
                <button
                  type="button"
                  onClick={() => handleStep(1)}
                  aria-label="Preview lagu berikutnya"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    className="h-3.5 w-3.5"
                    aria-hidden="true"
                  >
                    <path d="M16 6h2v12h-2zM6 18l8.5-6L6 6z" />
                  </svg>
                </button>
              )}
            </div>
          </div>

          {/* Interactive Seekable Progress Bar */}
          <div className="space-y-1.5">
            <div className="relative flex items-center">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/20">
                <div
                  className="h-full rounded-full bg-white transition-[width] duration-150"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <input
                type="range"
                min={0}
                max={effectiveDuration}
                step={0.1}
                value={Math.min(currentTime, effectiveDuration)}
                onChange={(e) => onSeek(Number(e.target.value))}
                aria-label="Geser durasi pratinjau audio"
                className="absolute inset-0 h-4 w-full cursor-pointer opacity-0"
              />
            </div>

            <div className="flex items-center justify-between text-[11px] font-medium tabular-nums text-[#CBE3D5]">
              <span>{formatAudioTime(currentTime)}</span>
              <span>{formatAudioTime(effectiveDuration)}</span>
            </div>
          </div>

          {audioError && (
            <p className="rounded-lg bg-black/20 px-3 py-1.5 text-[12px] text-[#FCE6E0]">
              {audioError}
            </p>
          )}
        </div>
      ) : (
        <div className="mt-2.5 space-y-3">
          <p className="text-[14px] leading-relaxed text-[#E3F1E9]">
            {playableTracks.length > 0
              ? `Klik tombol ▶ 30s pada salah satu dari ${playableTracks.length} lagu untuk mendengarkan cuplikannya.`
              : "Lagu di playlist ini belum menyediakan cuplikan audio 30 detik. Buka langsung di Spotify atau Apple Music."}
          </p>
          {playableTracks.length > 0 && (
            <button
              type="button"
              onClick={() => onTogglePlayTrack(playableTracks[0])}
              className="inline-flex items-center gap-2 rounded-lg bg-white/15 px-3.5 py-2 text-[13px] font-semibold text-white transition-colors hover:bg-white/25"
            >
              <span aria-hidden="true">▶</span>
              <span>Putar lagu pertama</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

interface MobileStickyAudioBarProps {
  player: AudioPlayerState;
  onTogglePlayPause: () => void;
  onStop: () => void;
}

export function MobileStickyAudioBar({
  player,
  onTogglePlayPause,
  onStop,
}: MobileStickyAudioBarProps) {
  const { activeTrack, isPlaying, currentTime, duration } = player;
  if (!activeTrack) return null;

  const effectiveDuration = duration > 0 ? duration : 30;
  const progressPct = Math.min(
    100,
    Math.max(0, (currentTime / effectiveDuration) * 100)
  );

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[#124A30] bg-[#165A3A] text-white shadow-lg lg:hidden">
      <div className="h-1 w-full bg-white/20">
        <div
          className="h-full bg-white transition-[width] duration-150"
          style={{ width: `${progressPct}%` }}
        />
      </div>
      <div className="mx-auto flex max-w-[1320px] items-center justify-between gap-3 px-4 py-2.5">
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold text-white">
            {activeTrack.title}
          </p>
          <p className="truncate text-[11px] text-[#CBE3D5]">
            {activeTrack.artist} · {formatAudioTime(currentTime)} /{" "}
            {formatAudioTime(effectiveDuration)}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onTogglePlayPause}
            aria-label={isPlaying ? "Jeda pratinjau" : "Putar pratinjau"}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#165A3A]"
          >
            {isPlaying ? "❚❚" : "▶"}
          </button>
          <button
            type="button"
            onClick={onStop}
            aria-label="Tutup pemutar"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-[15px] text-white"
          >
            ×
          </button>
        </div>
      </div>
    </div>
  );
}
