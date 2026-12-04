// Root layout: wraps every page. It is a Server Component; only the interactive parts
// inside it (AuthProvider, Navbar) are Client Components.

import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Manrope, Space_Grotesk } from "next/font/google";
import AuthProvider from "@/components/AuthProvider";
import Footer from "@/components/Footer";
import Navbar from "@/components/Navbar";
import "./globals.css";

// next/font downloads the fonts at build time and serves them from this site.
const sans = Manrope({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const display = Space_Grotesk({ subsets: ["latin"], variable: "--font-display", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });

export const metadata: Metadata = {
  title: { default: "MarsVision AI — Terrain Segmentation", template: "%s · MarsVision AI" },
  description:
    "Upload a Mars rover NavCam photo and get a per-pixel terrain map (soil, bedrock, sand, big rock) " +
    "from deep-learning models trained on NASA JPL's AI4Mars dataset.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#e6e9ef" },
    { media: "(prefers-color-scheme: dark)", color: "#252930" },
  ],
};

// Runs before the first paint: picks the saved theme (or the OS preference).
const themeScript = `(function(){try{var t=localStorage.getItem('mv-theme');
if(!t){t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}
document.documentElement.dataset.theme=t}catch(e){}})()`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${sans.variable} ${display.variable} ${mono.variable}`}
      suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <a href="#main" className="skip-link">Skip to content</a>
        <AuthProvider>
          <Navbar />
          <main id="main" className="container">{children}</main>
          <Footer />
        </AuthProvider>
      </body>
    </html>
  );
}
