import type { Metadata, Viewport } from "next";
import { Source_Sans_3, Source_Serif_4 } from "next/font/google";
import "leaflet/dist/leaflet.css";
import "./globals.css";
import { LangProvider } from "@/lib/i18n";

const serif = Source_Serif_4({ subsets: ["latin"], variable: "--font-serif", display: "swap" });
const sans = Source_Sans_3({ subsets: ["latin"], variable: "--font-sans", display: "swap" });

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
    <html lang="fr" className={`${serif.variable} ${sans.variable}`}>
      <body>
        {/* Language of the interface (URL `lang`, then stored choice); pages add AppShell themselves,
            so the printable fiche stays without any shell. */}
        <LangProvider>{children}</LangProvider>
      </body>
    </html>
  );
}
