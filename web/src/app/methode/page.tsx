import type { Metadata } from "next";
import AppShell from "@/components/shell/AppShell";
import MethodeContent from "./MethodeContent";

// "Méthode et sources": the text of the page is in MethodeContent.tsx (messages/<lang>/methode.json).

export const metadata: Metadata = {
  title: "Méthode et sources",
  description:
    "Définitions, convention d'année, origine des données, découpage 2025, modèle, limites et reproductibilité de l'atlas du risque de décrochage scolaire.",
};

export default function MethodePage() {
  return (
    <AppShell syncMapUrl={false}>
      <MethodeContent />
    </AppShell>
  );
}
