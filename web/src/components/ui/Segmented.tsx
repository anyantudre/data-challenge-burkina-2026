"use client";
// Segmented control: a radio group drawn as a pill whose thumb slides to the chosen option
// (transform only). Arrow keys move the choice, one tab stop for the group.
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import s from "./ui.module.css";

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  /** Accessible name when the label is an icon or an abbreviation. */
  ariaLabel?: string;
  lang?: string;
  title?: string;
}

export interface SegmentedProps<T extends string> {
  /** Name of the group. */
  label: string;
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  /** Options drawn with an icon only. */
  iconOnly?: boolean;
  className?: string;
}

export default function Segmented<T extends string>({ label, value, options, onChange, iconOnly = false, className }: SegmentedProps<T>) {
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  // The thumb slides only after the first paint: the choice read on the client (stored language or
  // theme) puts it in place without a move.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (index + step + options.length) % options.length;
    onChange(options[next].value);
    refs.current[next]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={[s.seg, iconOnly ? s.iconOnly : "", className ?? ""].filter(Boolean).join(" ")}
      style={{ "--n": options.length, "--i": index } as CSSProperties}
      data-ready={ready || undefined}
      onKeyDown={onKeyDown}
    >
      <span className={s.thumb} aria-hidden="true" />
      {options.map((o, i) => (
        <button
          key={o.value}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={i === index}
          aria-label={o.ariaLabel}
          tabIndex={i === index ? 0 : -1}
          lang={o.lang}
          title={o.title ?? o.ariaLabel}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
