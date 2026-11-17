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
  /** Forecast option: its label takes the forecast hue when chosen. */
  forecast?: boolean;
}

export interface SegmentedProps<T extends string> {
  /** Name of the group. */
  label: string;
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  /** Options drawn with an icon only. */
  iconOnly?: boolean;
  /** "raised": a raised chip in a quiet trough (view settings); default: an ink pill (language, theme). */
  variant?: "pill" | "raised";
  className?: string;
}

export default function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  iconOnly = false,
  variant = "pill",
  className,
}: SegmentedProps<T>) {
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
      className={[s.seg, iconOnly ? s.iconOnly : "", variant === "raised" ? s.raised : "", className ?? ""].filter(Boolean).join(" ")}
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
          data-forecast={o.forecast || undefined}
          title={o.title ?? o.ariaLabel}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
