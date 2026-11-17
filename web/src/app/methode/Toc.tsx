"use client";
// Table of contents: sticky beside the text on wide screens, its rail filling up as the reading
// goes (scaleY); folded at the top of the page on narrow screens, with the section being read.
import { useRef, type CSSProperties } from "react";
import { SECTIONS, useActiveSection } from "./sections";
import m from "./methode.module.css";

function Links({ active, onPick }: { active: number; onPick?: () => void }) {
  return SECTIONS.map((s, i) => (
    <li key={s.id}>
      <a
        href={`#${s.id}`}
        data-state={i < active ? "done" : i === active ? "active" : undefined}
        aria-current={i === active ? "location" : undefined}
        onClick={onPick}
      >
        <i className={m.tocDot} aria-hidden="true" />
        <span>{s.label}</span>
      </a>
    </li>
  ));
}

export function Toc() {
  const active = useActiveSection();
  const progress = SECTIONS.length > 1 ? active / (SECTIONS.length - 1) : 1;
  return (
    <nav className={m.toc} aria-label="Sommaire">
      <p className={m.tocHead}>Sur cette page</p>
      <div className={m.tocList} style={{ "--progress": progress } as CSSProperties}>
        <span className={m.railBg} aria-hidden="true" />
        <span className={m.railFill} aria-hidden="true" />
        <ol>
          <Links active={active} />
        </ol>
      </div>
    </nav>
  );
}

export function TocFolded() {
  const active = useActiveSection();
  const ref = useRef<HTMLDetailsElement>(null);
  return (
    <details ref={ref} className={m.tocM}>
      <summary>
        <span className={m.tocMHead}>Sur cette page</span>
        <span className={m.tocMNow}>{SECTIONS[active]?.label}</span>
      </summary>
      <nav aria-label="Sommaire">
        <ol>
          <Links active={active} onPick={() => ref.current?.removeAttribute("open")} />
        </ol>
      </nav>
    </details>
  );
}
