import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cx } from "@/lib/cx";
import styles from "./icon-button.module.css";

type Variant = "light" | "soft" | "dark" | "lime" | "ghost" | "coral";
type Size = "sm" | "md" | "lg";

type Props = {
  label: string;
  variant?: Variant;
  size?: Size;
  className?: string;
  children: ReactNode;
};

export function IconButton({
  label,
  variant = "light",
  size = "md",
  className,
  children,
  type = "button",
  ...rest
}: Props & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children">) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cx(styles.btn, styles[variant], styles[size], className)}
      {...rest}
    >
      {children}
    </button>
  );
}

export function IconLink({
  href,
  label,
  variant = "light",
  size = "md",
  className,
  children,
}: Props & { href: string }) {
  return (
    <Link href={href} aria-label={label} title={label} className={cx(styles.btn, styles[variant], styles[size], className)}>
      {children}
    </Link>
  );
}
