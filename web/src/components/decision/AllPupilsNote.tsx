"use client";
// The decision tools compute on the dropout of all pupils (the only forecast series). When the map
// shows the girls or the boys, one line says so, once per tool, so that a list is not read as a
// list for girls. The view is read from the URL, owned by the atlas.
import { useSearchParams } from "next/navigation";
import { useT } from "@/lib/i18n";
import s from "./decision.module.css";

/** Indicator and level shown by the atlas (URL), null when absent. */
export function useShownView(): { ind: string | null; level: string | null } {
  const sp = useSearchParams();
  return { ind: sp?.get("ind") ?? null, level: sp?.get("level") ?? null };
}

export default function AllPupilsNote() {
  const t = useT("decision");
  const { ind } = useShownView();
  if (!ind || !/_(filles|garcons)$/.test(ind)) return null;
  return <p className={s.notice}>{t("commun.tous_eleves")}</p>;
}
