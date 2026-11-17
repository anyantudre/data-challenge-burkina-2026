import type { Metadata, Viewport } from "next";
import { Onest, Unbounded } from "next/font/google";
import "leaflet/dist/leaflet.css";
import "./globals.css";
import { LangProvider } from "@/lib/i18n";
import { THEME_SCRIPT } from "@/lib/theme";
import Providers from "./providers";

// F2 pair. Subsets carry the Mooré letters: ɛ ɩ ʋ Ɛ Ʋ in latin-ext, ẽ ĩ in vietnamese (Unbounded);
// Onest has no vietnamese subset (checked in the browser, see the foundation notes).
const display = Unbounded({ subsets: ["latin", "latin-ext", "vietnamese"], variable: "--font-unbounded", display: "swap" });
const text = Onest({ subsets: ["latin", "latin-ext"], variable: "--font-onest", display: "swap" });

export const metadata: Metadata = {
  title: "Atlas du risque de décrochage scolaire, Burkina Faso",
  description:
    "Cartographie infranationale d'indicateurs liés au décrochage scolaire au Burkina Faso, observés et projetés.",
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // data-theme is set before paint by THEME_SCRIPT, hence the hydration warning left aside.
    <html lang="fr" className={`${display.variable} ${text.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        {/* Language of the interface (URL `lang`, then stored choice); pages add AppShell themselves,
            so the printable fiche stays without any shell. */}
        <Providers>
          <LangProvider>{children}</LangProvider>
        </Providers>
      </body>
    </html>
  );
}
