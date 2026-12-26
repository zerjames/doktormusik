import type { Playlist, PlaylistMeta, Track } from "@/lib/types/playlist";

export const STORAGE_KEY = "doktormusik:saved-playlists:v1";

export interface SavedPlaylistEntry {
  playlist: Playlist;
  meta: PlaylistMeta;
  savedAt: string;
}

const EMPTY_SAVED_PLAYLISTS: SavedPlaylistEntry[] = [];
const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined = undefined;
let cachedEntries: SavedPlaylistEntry[] = EMPTY_SAVED_PLAYLISTS;

function emitChange() {
  cachedRaw = undefined;
  for (const listener of listeners) {
    listener();
  }
}

function isValidSavedEntry(value: unknown): value is SavedPlaylistEntry {
  if (!value || typeof value !== "object") return false;
  const rec = value as Record<string, unknown>;
  if (typeof rec.savedAt !== "string") return false;
  if (!rec.playlist || typeof rec.playlist !== "object") return false;
  if (!rec.meta || typeof rec.meta !== "object") return false;
  const pl = rec.playlist as Record<string, unknown>;
  return (
    typeof pl.id === "string" &&
    typeof pl.title === "string" &&
    Array.isArray(pl.tracks)
  );
}

export function loadSavedPlaylists(): SavedPlaylistEntry[] {
  if (typeof window === "undefined") return EMPTY_SAVED_PLAYLISTS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === cachedRaw) return cachedEntries;
    cachedRaw = raw;
    if (!raw) {
      cachedEntries = EMPTY_SAVED_PLAYLISTS;
      return cachedEntries;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      cachedEntries = EMPTY_SAVED_PLAYLISTS;
      return cachedEntries;
    }
    cachedEntries = parsed.filter(isValidSavedEntry);
    return cachedEntries;
  } catch {
    cachedEntries = EMPTY_SAVED_PLAYLISTS;
    return cachedEntries;
  }
}

export function getServerSavedPlaylistsSnapshot(): SavedPlaylistEntry[] {
  return EMPTY_SAVED_PLAYLISTS;
}

export function subscribeSavedPlaylists(listener: () => void): () => void {
  listeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      listeners.delete(listener);
    };
  }
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === STORAGE_KEY) {
      cachedRaw = undefined;
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function persistSavedPlaylists(entries: SavedPlaylistEntry[]): boolean {
  if (typeof window === "undefined") return false;
  try {
    const serialized = JSON.stringify(entries);
    window.localStorage.setItem(STORAGE_KEY, serialized);
    cachedRaw = serialized;
    cachedEntries = entries;
    emitChange();
    return true;
  } catch {
    return false;
  }
}

export function upsertSavedPlaylist(
  existing: SavedPlaylistEntry[],
  playlist: Playlist,
  meta: PlaylistMeta
): SavedPlaylistEntry[] {
  const entry: SavedPlaylistEntry = {
    playlist,
    meta,
    savedAt: new Date().toISOString(),
  };
  const filtered = existing.filter((item) => item.playlist.id !== playlist.id);
  const next = [entry, ...filtered];
  persistSavedPlaylists(next);
  return next;
}

export function removeSavedPlaylist(
  existing: SavedPlaylistEntry[],
  playlistId: string
): SavedPlaylistEntry[] {
  const next = existing.filter((item) => item.playlist.id !== playlistId);
  persistSavedPlaylists(next);
  return next;
}

export function formatTrackDuration(durationMs: number | null | undefined): string {
  if (
    typeof durationMs !== "number" ||
    !Number.isFinite(durationMs) ||
    durationMs <= 0
  ) {
    return "—";
  }
  const totalSeconds = Math.round(durationMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function formatTotalDuration(tracks: Pick<Track, "durationMs">[]): string {
  const totalMs = tracks.reduce((sum, track) => {
    if (
      typeof track.durationMs === "number" &&
      Number.isFinite(track.durationMs) &&
      track.durationMs > 0
    ) {
      return sum + track.durationMs;
    }
    return sum;
  }, 0);

  if (totalMs <= 0) return "Durasi bervariasi";

  const totalSeconds = Math.round(totalMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours} jam ${minutes} menit`;
  }
  if (minutes > 0 && seconds > 0) {
    return `${minutes} menit ${seconds} detik`;
  }
  if (minutes > 0) {
    return `${minutes} menit`;
  }
  return `${seconds} detik`;
}

export function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const clamped = Math.floor(seconds);
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function formatSavedDate(isoDate: string): string {
  try {
    const date = new Date(isoDate);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(date);
  } catch {
    return "";
  }
}

export function formatPlaylistAsText(playlist: Playlist): string {
  const lines: string[] = [
    playlist.title,
    playlist.description,
    "",
    `Vibe: ${playlist.vibe.summary}`,
    `Tag: ${playlist.vibeTags.map((tag) => (tag.startsWith("#") ? tag : `#${tag}`)).join(" ")}`,
    `Total: ${playlist.tracks.length} lagu · ${formatTotalDuration(playlist.tracks)}`,
    "",
    "Daftar Lagu:",
  ];

  const phaseLabels: Record<Track["phase"], string> = {
    opening: "Opening",
    peak: "Peak",
    cooldown: "Cooldown",
  };

  playlist.tracks.forEach((track, idx) => {
    const num = String(idx + 1).padStart(2, "0");
    const dur = formatTrackDuration(track.durationMs);
    const durPart = dur !== "—" ? ` (${dur})` : "";
    lines.push(
      `${num}. ${track.title} — ${track.artist}${durPart} [${phaseLabels[track.phase]}]`
    );
    if (track.reason) {
      lines.push(`    “${track.reason}”`);
    }
  });

  lines.push("", "Diracik di doktormusik");
  return lines.join("\n");
}
