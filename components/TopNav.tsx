"use client";

export type AppTab = "buat" | "koleksi";

interface TopNavProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  savedCount: number;
  hasActivePlaylist: boolean;
  onResetToStudio?: () => void;
}

export function TopNav({
  activeTab,
  onSelectTab,
  savedCount,
  hasActivePlaylist,
  onResetToStudio,
}: TopNavProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-[#E5E8E3] bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex h-[68px] max-w-[1320px] items-center justify-between gap-4 px-4 sm:px-8 lg:px-14">
        <button
          type="button"
          onClick={() => {
            onSelectTab("buat");
            onResetToStudio?.();
          }}
          className="group flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#165A3A] focus-visible:ring-offset-2 rounded-lg"
          aria-label="doktormusik beranda"
        >
          <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#165A3A] ring-1 ring-[#141815]/80 transition-transform duration-200 group-hover:scale-[1.03]">
            <span className="h-2 w-2 rounded-full bg-[#E6F0EA]" />
          </span>
          <span className="text-[18px] font-bold tracking-[-0.02em] text-[#141815]">
            doktormusik
          </span>
        </button>

        <nav aria-label="Navigasi utama" className="flex items-center gap-1 sm:gap-2">
          <button
            type="button"
            onClick={() => onSelectTab("buat")}
            aria-current={activeTab === "buat" ? "page" : undefined}
            className={`rounded-full px-3.5 py-2 text-[14px] transition-colors ${
              activeTab === "buat"
                ? "bg-[#E6F0EA] font-semibold text-[#165A3A]"
                : "font-medium text-[#5C655E] hover:bg-[#F3F5F1] hover:text-[#141815]"
            }`}
          >
            Buat Playlist
          </button>

          <button
            type="button"
            onClick={() => onSelectTab("koleksi")}
            aria-current={activeTab === "koleksi" ? "page" : undefined}
            className={`flex items-center gap-2 rounded-full px-3.5 py-2 text-[14px] transition-colors ${
              activeTab === "koleksi"
                ? "bg-[#E6F0EA] font-semibold text-[#165A3A]"
                : "font-medium text-[#5C655E] hover:bg-[#F3F5F1] hover:text-[#141815]"
            }`}
          >
            <span>Koleksi Saya</span>
            {savedCount > 0 && (
              <span
                className={`inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none ${
                  activeTab === "koleksi"
                    ? "bg-[#165A3A] text-white"
                    : "bg-[#E5E8E3] text-[#141815]"
                }`}
              >
                {savedCount}
              </span>
            )}
          </button>
        </nav>

        <div className="hidden sm:flex items-center gap-2.5">
          {hasActivePlaylist && activeTab === "koleksi" && (
            <button
              type="button"
              onClick={() => onSelectTab("buat")}
              className="rounded-lg border border-[#E5E8E3] bg-white px-3 py-1.5 text-[12px] font-medium text-[#141815] transition-colors hover:border-[#165A3A]/40 hover:bg-[#F7F8F5]"
            >
              Kembali ke hasil
            </button>
          )}
          <div
            className="flex h-[34px] w-[34px] items-center justify-center rounded-full bg-[#E6F0EA] text-[12px] font-bold tracking-tight text-[#165A3A]"
            title="Studio Kurasi doktormusik"
            aria-hidden="true"
          >
            DM
          </div>
        </div>
      </div>
    </header>
  );
}
