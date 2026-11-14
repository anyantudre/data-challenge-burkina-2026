import type { Metadata } from "next";
import Fiche from "@/components/fiche/Fiche";

export const metadata: Metadata = {
  title: "Fiche imprimable — Atlas du risque de décrochage scolaire",
};

export default async function FichePage({ params }: { params: Promise<{ pcode: string }> }) {
  const { pcode } = await params;
  let code = pcode;
  try {
    code = decodeURIComponent(pcode);
  } catch {
    // keep the raw segment
  }
  return <Fiche pcode={code} />;
}
