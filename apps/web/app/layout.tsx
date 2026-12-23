import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Suspense } from "react";
import Shell from "../components/Shell";
import "./style.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.SITE_URL ?? "http://localhost:3000"),
  title: { default: "Last Drop Lab — Everyday experiments", template: "%s · Last Drop Lab" },
  description:
    "Small problems. Big experiments. Pick an everyday annoyance, try a fix, measure the difference and see if someone else can repeat it.",
  openGraph: { siteName: "Last Drop Lab", type: "website" },
  twitter: { card: "summary_large_image" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body>
        <Suspense>
          <Shell>{children}</Shell>
        </Suspense>
      </body>
    </html>
  );
}
