// Quality of the forecast model for the limits of the printable reports, read from GET /model.
import { API_URL } from "@/lib/api";
import { numberFormat, schoolYear } from "@/lib/format";
import type { Translator } from "@/lib/i18n";

export interface ModelQuality {
  mae: number | null;
  /** Mean error over the backtest years (2020/21 to 2022/23, years of shocks). */
  maeBacktest: number | null;
  backtestYears: number[];
  /** Median width of the 80 % forecast interval, in points. */
  width: number | null;
  spearman: number | null;
  recallTop10: number | null;
  testYear: number | null;
  forecastYear: number | null;
  /** Level of the interval (0.8) and share of the test year values inside it. */
  level: number | null;
  coverage: number | null;
}

export async function loadModelQuality(signal: AbortSignal): Promise<ModelQuality | null> {
  try {
    const res = await fetch(`${API_URL}/model`, { signal, headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    const m = (await res.json()) as {
      annee_test?: number;
      annee_prevision?: number;
      annees_backtest?: number[];
      intervalle?: { niveau?: number | null; largeur_mediane?: number | null };
      intervalle_test?: { couverture?: number | null };
      candidats?: { retenu?: boolean; mae_backtest?: number | null; test?: { mae?: number; spearman?: number; rappel_top10?: number } }[];
    };
    const best = m.candidats?.find((c) => c.retenu);
    const kept = best?.test;
    if (!kept) return null;
    return {
      mae: kept.mae ?? null,
      maeBacktest: best?.mae_backtest ?? null,
      backtestYears: m.annees_backtest ?? [],
      width: m.intervalle?.largeur_mediane ?? null,
      spearman: kept.spearman ?? null,
      recallTop10: kept.rappel_top10 ?? null,
      testYear: m.annee_test ?? null,
      forecastYear: m.annee_prevision ?? null,
      level: m.intervalle?.niveau ?? null,
      coverage: m.intervalle_test?.couverture ?? null,
    };
  } catch {
    return null;
  }
}

const nfRate = numberFormat({ minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nfInt = numberFormat({ maximumFractionDigits: 0 });

/** The sentence « La prévision est un ordre de grandeur... » (assistant:page.limite_modele). */
export function modelLimit(t: Translator, model: ModelQuality | null): string {
  if (model?.mae == null) return t("page.limite_modele_sans");
  return t("page.limite_modele", {
    mae: nfRate.format(model.mae),
    mae_backtest: model.maeBacktest != null ? nfRate.format(model.maeBacktest) : t("page.nd"),
    annees_backtest:
      model.backtestYears.length > 1
        ? `${schoolYear(model.backtestYears[0])} à ${schoolYear(model.backtestYears[model.backtestYears.length - 1])}`
        : t("page.nd"),
    largeur: model.width != null ? nfInt.format(Math.round(model.width)) : t("page.nd"),
    annee: schoolYear(model.testYear),
    rappel: model.recallTop10 != null ? nfInt.format(model.recallTop10 * 10) : t("page.nd"),
  });
}
