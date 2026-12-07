import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cx } from "@/lib/cx";
import styles from "./button.module.css";

export type ButtonVariant = "lime" | "dark" | "light" | "soft" | "outline" | "ghost" | "danger";
type ButtonSize = "sm" | "md" | "lg";

type CommonProps = {
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
  icon?: ReactNode;
  iconRight?: ReactNode;
  className?: string;
  children?: ReactNode;
};

function classes({ variant = "lime", size = "md", block, className }: CommonProps) {
  return cx(styles.btn, styles[variant], styles[size], block && styles.block, className);
}

export function Button({
  variant,
  size,
  block,
  icon,
  iconRight,
  loading,
  className,
  children,
  disabled,
  type = "button",
  ...rest
}: CommonProps & ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean }) {
  return (
    <button
      type={type}
      className={classes({ variant, size, block, className })}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <span className={styles.spinner} aria-hidden /> : icon}
      {children}
      {!loading && iconRight}
    </button>
  );
}

export function ButtonLink({
  href,
  variant,
  size,
  block,
  icon,
  iconRight,
  className,
  onClick,
  children,
}: CommonProps & { href: string; onClick?: () => void }) {
  return (
    <Link href={href} className={classes({ variant, size, block, className })} onClick={onClick}>
      {icon}
      {children}
      {iconRight}
    </Link>
  );
}
