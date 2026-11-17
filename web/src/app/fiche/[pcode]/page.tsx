import type { Metadata } from "next";
import Fiche from "@/components/fiche/Fiche";
import FALLBACK from "./pcodes.json";

export const metadata: Metadata = {
  title: "Fiche province, atlas du risque de décrochage scolaire",
};

// Static export: one page per region and province. The list of pcodes is read from the API
// (/geo, names and codes only, no value) and falls back on the official COD-AB codes kept next to
// this file when the API cannot be reached during the build.
const PCODE = /^BF\d{2,6}$/;

async function pcodesFromApi(): Promise<string[] | null> {
  const base = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/+$/, "");
  if (!/^https?:\/\//.test(base)) return null;
  try {
    const levels = await Promise.all(
      ["region", "province"].map(async (level) => {
        const res = await fetch(`${base}/geo/${level}`, { signal: AbortSignal.timeout(20_000) });
        if (!res.ok) throw new Error(String(res.status));
        const geo = (await res.json()) as { features: { properties: { pcode: string } }[] };
        return geo.features.map((f) => f.properties.pcode);
      }),
    );
    const all = levels.flat().filter((p) => PCODE.test(p));
    return all.length ? all : null;
  } catch {
    return null;
  }
}

export async function generateStaticParams(): Promise<{ pcode: string }[]> {
  const list = (await pcodesFromApi()) ?? [...FALLBACK.region, ...FALLBACK.province];
  return [...new Set(list)].map((pcode) => ({ pcode }));
}

export default async function FichePage({ params }: { params: Promise<{ pcode: string }> }) {
  const { pcode } = await params;
  let code = pcode;
  try {
    code = decodeURIComponent(pcode);
  } catch {
    // keep the raw segment
  }
  // The printable fiche stays in French and has no shell (A4 print).
  return (
    <div lang="fr">
      <Fiche pcode={code} />
    </div>
  );
}
