"use client";

import { useState } from "react";
import type { SavedPlaylistEntry } from "@/lib/client/storage";
import {
  formatSavedDate,
  formatTotalDuration,
} from "@/lib/client/storage";
import { TrackArtwork } from "@/components/TrackArtwork";

interface KoleksiViewProps {
  entries: SavedPlaylistEntry[];
  activePlaylistId?: string;
  onLoadPlaylist: (entry: SavedPlaylistEntry) => void;
  onDeletePlaylist: (playlistId: string) => void;
  onCopyPlaylist: (entry: SavedPlaylistEntry) => void;
  copiedPlaylistId: string | null;
  onGoToStudio: () => void;
}

export function KoleksiView({
  entries,
  activePlaylistId,
  onLoadPlaylist,
  onDeletePlaylist,
  onCopyPlaylist,
  copiedPlaylistId,
  onGoToStudio,
}: KoleksiViewProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 py-8 sm:px-8 lg:px-14 lg:py-10">
      <div className="mb-7 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1.5">
          <h1 className="text-[28px] sm:text-[34px] font-bold leading-[1.15] tracking-[-0.025em] text-[#141815]">
            Koleksi Saya
          </h1>
          <p className="text-[15px] text-[#5C655E]">
            Semua playlist yang kamu simpan tersimpan lokal di browser ini dan
            siap dibuka atau diracik ulang kapan saja.
          </p>
        </div>

        <button
          type="button"
          onClick={onGoToStudio}
          className="inline-flex h-10 shrink-0 items-center justify-center rounded-[10px] bg-[#165A3A] px-4 text-[14px] font-semibold text-white transition-colors hover:bg-[#124A30] self-start sm:self-auto"
        >
          + Buat Playlist Baru
        </button>
      </div>

      {entries.length === 0 ? (
        <div className="rounded-2xl border border-[#E5E8E3] bg-white px-6 py-14 text-center">
          <div
            className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#E6F0EA] text-[#165A3A]"
            aria-hidden="true"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-5 w-5"
            >
              <path d="M9 18V5l12-2v13" />
              <circle cx="6" cy="18" r="3" />
              <circle cx="18" cy="16" r="3" />
            </svg>
          </div>
          <h2 className="mt-4 text-[18px] font-bold text-[#141815]">
            Belum ada playlist tersimpan
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-[14px] leading-relaxed text-[#5C655E]">
            Racik playlist pertamamu di tab Buat Playlist, lalu tekan Simpan
            Playlist agar muncul di sini.
          </p>
          <button
            type="button"
            onClick={onGoToStudio}
            className="mt-5 inline-flex h-10 items-center justify-center rounded-[10px] bg-[#165A3A] px-5 text-[14px] font-semibold text-white transition-colors hover:bg-[#124A30]"
          >
            Mulai Meracik Playlist
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {entries.map((entry) => {
            const { playlist, meta, savedAt } = entry;
            const isCurrent = activePlaylistId === playlist.id;
            const isCopied = copiedPlaylistId === playlist.id;
            const isConfirmingDelete = confirmDeleteId === playlist.id;

            return (
              <article
                key={playlist.id}
                className={`flex flex-col justify-between rounded-2xl border bg-white p-5 transition-colors ${
                  isCurrent
                    ? "border-[#165A3A] ring-1 ring-[#165A3A]/15"
                    : "border-[#E5E8E3] hover:border-[#CBD2C8]"
                }`}
              >
                <div className="space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-[#E6F0EA] px-2.5 py-0.5 text-[11px] font-semibold text-[#165A3A]">
                        {meta.verifiedCount}/{meta.totalCount} terverifikasi
                      </span>
                      <span className="text-[12px] font-medium text-[#5C655E]">
                        {playlist.tracks.length} lagu ·{" "}
                        {formatTotalDuration(playlist.tracks)}
                      </span>
                    </div>
                    {savedAt && (
                      <span className="text-[12px] text-[#7C857E]">
                        Disimpan {formatSavedDate(savedAt)}
                      </span>
                    )}
                  </div>

                  <div>
                    <h2 className="text-[19px] font-bold leading-snug tracking-[-0.015em] text-[#141815]">
                      {playlist.title}
                    </h2>
                    <p className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-[#5C655E]">
                      {playlist.description || playlist.vibe.summary}
                    </p>
                  </div>

                  {playlist.vibeTags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {playlist.vibeTags.slice(0, 5).map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full bg-[#EEF2EC] px-2.5 py-0.5 text-[11px] font-medium text-[#5C655E]"
                        >
                          {tag.startsWith("#") ? tag : `#${tag}`}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Top 3 Track Preview */}
                  <div className="rounded-xl border border-[#ECEFE9] bg-[#FAFBF9] divide-y divide-[#ECEFE9]">
                    {playlist.tracks.slice(0, 3).map((track) => (
                      <div
                        key={track.id}
                        className="flex items-center gap-3 px-3 py-2"
                      >
                        <TrackArtwork
                          artworkUrl={track.artworkUrl}
                          title={track.title}
                          size="sm"
                          className="h-8 w-8 rounded-md"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13px] font-semibold text-[#141815]">
                            {track.title}
                          </p>
                          <p className="truncate text-[12px] text-[#5C655E]">
                            {track.artist}
                          </p>
                        </div>
                      </div>
                    ))}
                    {playlist.tracks.length > 3 && (
                      <div className="px-3 py-1.5 text-[12px] font-medium text-[#5C655E]">
                        +{playlist.tracks.length - 3} lagu lainnya
                      </div>
                    )}
                  </div>
                </div>

                {/* Card Actions */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#ECEFE9] pt-4">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onLoadPlaylist(entry)}
                      className="h-9 rounded-lg bg-[#165A3A] px-3.5 text-[13px] font-semibold text-white transition-colors hover:bg-[#124A30]"
                    >
                      Buka Playlist
                    </button>

                    <button
                      type="button"
                      onClick={() => onCopyPlaylist(entry)}
                      className="h-9 rounded-lg border border-[#CBD2C8] bg-white px-3 text-[13px] font-semibold text-[#141815] transition-colors hover:bg-[#F7F8F5]"
                    >
                      {isCopied ? "✓ Tersalin" : "Salin Daftar"}
                    </button>
                  </div>

                  {isConfirmingDelete ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onDeletePlaylist(playlist.id);
                          setConfirmDeleteId(null);
                        }}
                        className="h-8 rounded-lg bg-[#B54726] px-2.5 text-[12px] font-semibold text-white hover:bg-[#993A1D]"
                      >
                        Yakin hapus
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="h-8 rounded-lg border border-[#E5E8E3] bg-white px-2.5 text-[12px] font-medium text-[#5C655E] hover:text-[#141815]"
                      >
                        Batal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(playlist.id)}
                      className="h-9 rounded-lg px-2.5 text-[13px] font-medium text-[#7C857E] transition-colors hover:bg-[#FDF0EC] hover:text-[#B54726]"
                    >
                      Hapus
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
