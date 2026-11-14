import { PALETTE, type Classes } from "@/lib/classify";
import { fmt } from "@/lib/format";
import type { Indicator } from "@/lib/types";
import s from "./atlas.module.css";

interface Props {
  indicator: Indicator | null;
  classes: Classes | null;
  hasEstimated: boolean;
}

export default function Legend({ indicator, classes, hasEstimated }: Props) {
  const unit = indicator?.unit;
  const items: { key: string; swatch: React.ReactNode; label: string }[] = [];
  if (classes) {
    const edges = [classes.min, ...classes.breaks, classes.max];
    PALETTE.forEach((color, i) => {
      const lo = edges[i];
      const hi = edges[i + 1];
      items.push({
        key: color,
        swatch: <span className={s.swatch} style={{ background: color }} />,
        label: i === 0 ? `≤ ${fmt(hi)}` : i === PALETTE.length - 1 ? `> ${fmt(lo)}` : `${fmt(lo)} – ${fmt(hi)}`,
      });
    });
  }
  items.push({ key: "nd", swatch: <span className={`${s.swatch} ${s.hatch}`} />, label: "pas de donnée" });
  if (hasEstimated) {
    items.push({ key: "est", swatch: <span className={s.estMark} />, label: "valeur estimée (contour pointillé)" });
  }

  return (
    <div>
      <p className={s.legendTitle}>
        {indicator ? indicator.label : "Indicateur"}
        {unit ? <span className={s.note}> ({unit})</span> : null}
      </p>
      <ul className={s.legendList}>
        {items.map((it) => (
          <li key={it.key}>
            {it.swatch}
            <span>{it.label}</span>
          </li>
        ))}
      </ul>
      {classes && (
        <p className={s.note}>
          Classes par quantiles, fixes sur toutes les années, pour comparer les cartes d&apos;une année à
          l&apos;autre.
        </p>
      )}
    </div>
  );
}
