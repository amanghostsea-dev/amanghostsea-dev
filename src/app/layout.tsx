import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import "katex/dist/katex.min.css";
import Chatbot from "@/components/Chatbot";
import { NotificationProvider } from "@/components/NotificationProvider";
import { GlobalLoadingProvider } from "@/components/GlobalLoadingProvider";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
  themeColor: "#0f172a",
};

export const metadata: Metadata = {
  title: "SMK Garuda Mahadhika - Pusat Keunggulan Vokasi Digital",
  description: "Portal Resmi dan Penerimaan Peserta Didik Baru (PPDB) SMK Garuda Mahadhika",
  icons: {
    icon: [
      { url: "/api/favicon", type: "image/png" },
      { url: "/favicon.ico" },
    ],
    shortcut: "/api/favicon",
    apple: "/api/favicon",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col relative">
        <NotificationProvider>
          <GlobalLoadingProvider>
            <div className="flex-grow flex flex-col">
              {children}
            </div>
            <Chatbot />
          </GlobalLoadingProvider>
        </NotificationProvider>
      </body>
    </html>
  );
}
