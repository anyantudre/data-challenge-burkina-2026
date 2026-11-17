"use client";
// A figure that plays its entrance once, when it comes into view (IntersectionObserver through
// motion's useInView, no scroll listener). It only sets data-in; the CSS module holds the motion
// and shows the final state when scripts are off or motion is reduced.
import { createElement, useRef, type ReactNode } from "react";
import { useInView } from "motion/react";

export default function Reveal({
  as = "div",
  className,
  id,
  children,
}: {
  as?: "div" | "figure" | "ul" | "ol";
  className?: string;
  id?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.2 });
  return createElement(as, { ref, id, className, "data-reveal": "", "data-in": inView ? "" : undefined }, children);
}
