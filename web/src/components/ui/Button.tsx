"use client";
// Buttons of the interface. Loading: a ring turns inside the button in place of its icon, the
// button stays the same size and is disabled (aria-busy), its label stays readable.
import type { ButtonHTMLAttributes, Ref } from "react";
import { Icon, type ShellIcon } from "@/components/shell/icons";
import s from "./ui.module.css";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md";

/** Class names of a button, for a link that looks like one. */
export function buttonClass({ variant = "secondary", size = "md", className }: { variant?: ButtonVariant; size?: ButtonSize; className?: string } = {}) {
  return [s.btn, s[variant], size === "sm" ? s.sm : "", className ?? ""].filter(Boolean).join(" ");
}

interface CommonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  loading?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

export interface ButtonProps extends CommonProps {
  size?: ButtonSize;
  icon?: ShellIcon;
}

export function Button({ variant, size, icon, loading = false, className, disabled, children, type = "button", ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClass({ variant, size, className })}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <span className={s.spinner} aria-hidden="true" /> : icon ? <Icon name={icon} size="md" /> : null}
      {children}
    </button>
  );
}

export interface IconButtonProps extends CommonProps {
  icon: ShellIcon;
  /** Accessible name (the button shows only its icon). */
  label: string;
}

/**
 * Square button of 44 px holding one icon; its name is `label`. Loading: a ring turns around the
 * icon and the button stays usable (a Stop button while an answer streams).
 */
export function IconButton({ icon, label, variant, loading = false, className, disabled, children, type = "button", ...rest }: IconButtonProps) {
  const cls = [s.iconBtn, variant === "primary" ? s.primary : "", className ?? ""].filter(Boolean).join(" ");
  return (
    <button type={type} className={cls} aria-label={label} disabled={disabled} aria-busy={loading || undefined} {...rest}>
      {loading && <span className={`${s.spinner} ${s.ring}`} aria-hidden="true" />}
      <Icon name={icon} size={loading ? "sm" : "md"} />
      {children}
    </button>
  );
}
