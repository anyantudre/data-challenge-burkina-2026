"use client";
// Development page of the shell (AppShell + RightTabs), to check the layout before Atlas is wrapped.
// Not part of the product: it answers 404 outside `next dev`. Placeholders only, no figure.
import { notFound } from "next/navigation";
import AppShell from "@/components/shell/AppShell";
import RightTabs from "@/components/shell/RightTabs";

const box: React.CSSProperties = {
  height: "100%",
  minHeight: 320,
  display: "grid",
  placeItems: "center",
  background: "var(--hatch)",
  color: "var(--muted)",
};

export default function DemoCoquille() {
  if (process.env.NODE_ENV !== "development") notFound();
  return (
    <AppShell
      mainId="carte"
      skipLabel="Aller à la carte"
      defaultNavOpen
      context={<p style={{ margin: 0 }}>Volet contextuel de la page (réglages de la vue).</p>}
      aside={
        <RightTabs
          tabs={[
            { id: "classement", content: <p style={{ padding: 16 }}>Contenu de l&apos;onglet Classement.</p> },
            { id: "unite", content: <p style={{ padding: 16 }}>Contenu de l&apos;onglet Unité.</p> },
            { id: "selection", content: <p style={{ padding: 16 }}>Contenu de l&apos;onglet Sélection.</p>, badge: 2 },
            { id: "assistant", content: <p style={{ padding: 16 }}>Contenu de l&apos;onglet Assistant.</p> },
          ]}
        />
      }
    >
      <div style={box}>Zone centrale (carte)</div>
    </AppShell>
  );
}
