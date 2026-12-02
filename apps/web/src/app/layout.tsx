import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { Providers } from "../components/providers.js";

export const metadata: Metadata = {
  title: "FlowPilot AI — Support replies, with your team in control",
  description:
    "Upload customer complaints and your FAQ. AI prepares reply drafts and a report for your team to review. Nothing is sent automatically.",
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    title: "FlowPilot AI — Support replies, with your team in control",
    description:
      "AI prepares complaint reply drafts and a report using your FAQ. Your team reviews and approves; nothing is sent automatically.",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#f8f8fa] font-sans text-[#18181f] antialiased selection:bg-[#7659d6]/15 selection:text-[#4c32a8]">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
