import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import styles from "./pill.module.css";

export type PillTone = "lime" | "coral" | "blue" | "green" | "amber" | "neutral" | "dark" | "white";

export function Pill({
  tone = "neutral",
  size = "sm",
  icon,
  dot,
  className,
  children,
}: {
  tone?: PillTone;
  size?: "sm" | "md";
  icon?: ReactNode;
  dot?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span className={cx(styles.pill, styles[tone], styles[size], className)}>
      {dot && <span className={styles.dot} aria-hidden />}
      {children}
      {icon}
    </span>
  );
}
