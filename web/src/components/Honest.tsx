"use client";

// An honesty mention (machine translation, synthetic voice, the assistant can be wrong). The
// French reference is always there; on a Mooré page a Mooré gloss comes first (itself a machine
// translation, hence the French kept next to it). Keys: `mention.<k>` (French only) and
// `glose.<k>` (French and Mooré) in the same namespace.
import { translate, useLang, type Namespace } from "@/lib/i18n";

export default function Honest({ ns, k }: { ns: Namespace; k: string }) {
  const { lang } = useLang();
  const fr = translate("fr", ns, `mention.${k}`).text;
  if (lang !== "mos") return <>{fr}</>;
  const gloss = translate("mos", ns, `glose.${k}`);
  if (gloss.lang !== "mos") return <span lang="fr">{fr}</span>;
  return (
    <>
      <span lang="mos">{gloss.text}</span> <span lang="fr">({fr})</span>
    </>
  );
}
