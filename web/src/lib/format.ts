const nf0 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });

export function fmt(v: number | null | undefined, unit?: string): string {
  if (v == null || Number.isNaN(v)) return "pas de donnée";
  const a = Math.abs(v);
  const s = a >= 1000 ? nf0.format(v) : a >= 100 ? nf1.format(v) : nf2.format(v);
  if (!unit) return s;
  return unit === "%" ? `${s} %` : `${s} ${unit}`;
}

export const LEVEL_LABEL: Record<string, string> = {
  region: "Région",
  province: "Province",
  commune: "Commune",
};

export const LEVEL_LABEL_PLURAL: Record<string, string> = {
  region: "Régions",
  province: "Provinces",
  commune: "Communes",
};
