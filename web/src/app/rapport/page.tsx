import type { Metadata } from "next";
import { Suspense } from "react";
import { FR } from "@/messages/catalog";
import Rapport from "./Rapport";

export const metadata: Metadata = {
  title: "Rapport imprimable, atlas du risque de décrochage scolaire",
};

// /rapport?u=<pcodes>&i=<indicators>[&t=<title>]: link built by the assistant (make_report).
// /rapport[?critere=vigilance|priorite][&liste=<pcodes>]: printable list of provinces (one A4 page).
// The page reads only identifiers from the URL and fetches every value from the API again.
export default function RapportPage() {
  return (
    <Suspense fallback={<p className="boot">{FR.common["etat.chargement"]}</p>}>
      <Rapport />
    </Suspense>
  );
}
