import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { cx } from "@/lib/cx";
import styles from "./card.module.css";

type Tone = "white" | "soft" | "dark";

export function Card({
  tone = "white",
  pad = "md",
  as: Tag = "section",
  className,
  children,
}: {
  tone?: Tone;
  pad?: "none" | "sm" | "md" | "lg";
  as?: "section" | "div" | "article" | "aside";
  className?: string;
  children: ReactNode;
}) {
  return <Tag className={cx(styles.card, styles[tone], styles[`pad-${pad}`], className)}>{children}</Tag>;
}

export function CardHeader({
  title,
  description,
  action,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx(styles.header, className)}>
      <div className={styles.titles}>
        <h2 className={styles.title}>{title}</h2>
        {description && <p className={styles.description}>{description}</p>}
      </div>
      {action}
    </div>
  );
}

/** Enlace subrayado con flecha: "Ver detalle →" */
export function CardLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className={styles.link}>
      <span>{children}</span>
      <ArrowRight aria-hidden />
    </Link>
  );
}
