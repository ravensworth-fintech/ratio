import "./globals.css";
import type { Metadata, Viewport } from "next";
import { APP_NAME, APP_TAGLINE } from "@/lib/config";

export const metadata: Metadata = { title: `${APP_NAME} — ${APP_TAGLINE}`, description: APP_TAGLINE };
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#14202B" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
