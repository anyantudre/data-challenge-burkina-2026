import type { Metadata } from "next";
import AppShell from "@/components/shell/AppShell";
import FichesIndex from "./FichesIndex";

export const metadata: Metadata = {
  title: "Fiches des provinces et des régions",
  description: "Index des fiches imprimables de l'atlas du risque de décrochage scolaire, par région et par province.",
};

export default function FichesPage() {
  return (
    <AppShell syncMapUrl={false}>
      <FichesIndex />
    </AppShell>
  );
}
