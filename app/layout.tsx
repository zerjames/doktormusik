import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "doktormusik — Racik Playlist Sesuai Nuansamu",
  description:
    "Studio kurasi playlist berbasis vibes dengan metadata musik terverifikasi, pacing otomatis, dan pratinjau audio 30 detik.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="id" className={`${inter.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-[#F7F8F5] text-[#141815] font-sans selection:bg-[#E6F0EA] selection:text-[#165A3A]">
        {children}
      </body>
    </html>
  );
}
