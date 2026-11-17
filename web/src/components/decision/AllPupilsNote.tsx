"use client";
// The decision tools compute on the dropout of all pupils (the only series with a rank interval
// and the one of the printable list). When the map shows the girls or the boys, a warning box
// says so at the top of each tool and offers to put the map back on all pupils, so that the map
// and the tool show the same figure. The view is read from the URL, owned by the atlas.
import { useSearchParams } from "next/navigation";
import { useT } from "@/lib/i18n";
import { mapBus } from "@/lib/mapBus";
import { Icon } from "@/components/shell/icons";
import { buttonClass } from "@/components/ui/Button";
import s from "./decision.module.css";

/** Indicator and level shown by the atlas (URL), null when absent. */
export function useShownView(): { ind: string | null; level: string | null; year: number | null } {
  const sp = useSearchParams();
  const y = Number(sp?.get("year"));
  return { ind: sp?.get("ind") ?? null, level: sp?.get("level") ?? null, year: Number.isInteger(y) && y > 0 ? y : null };
}

export default function AllPupilsNote() {
  const t = useT("decision");
  const { ind, year } = useShownView();
  const m = ind ? /_(filles|garcons)$/.exec(ind) : null;
  if (!m) return null;
  return (
    <div className={s.warnBox} role="note">
      <Icon name="methode.limites" size="sm" className={s.verifyIcon} />
      <p>{t(m[1] === "filles" ? "commun.tous_eleves_filles" : "commun.tous_eleves_garcons")}</p>
      <button type="button" className={buttonClass({ size: "sm" })} onClick={() => mapBus.apply({ type: "set_view", ind: "abandon_primaire", ...(year ? { year } : {}) })}>
        {t("commun.voir_tous_eleves")}
      </button>
    </div>
  );
}
