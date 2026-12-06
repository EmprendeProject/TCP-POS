/* eslint-disable @next/next/no-img-element */
import type { CSSProperties } from "react";
import { cx } from "@/lib/cx";
import styles from "./product-thumb.module.css";

const PALETTE: Array<[string, string]> = [
  ["#eef8d6", "#3d5512"],
  ["#e7ebfd", "#2f44ad"],
  ["#fde9e1", "#b2441d"],
  ["#fcf0d6", "#875805"],
  ["#e1f4e8", "#1c7043"],
  ["#eceef2", "#3b3d47"],
];

function hash(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) >>> 0;
  return h;
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
}

/** Imagen del producto o, si no tiene, un mosaico de color con sus iniciales. */
export function ProductThumb({
  name,
  imageUrl,
  size,
  className,
}: {
  name: string;
  imageUrl?: string | null;
  size?: number;
  className?: string;
}) {
  const style: CSSProperties = size ? { width: size, height: size, fontSize: Math.round(size * 0.34) } : {};

  if (imageUrl) {
    return (
      <span className={cx(styles.thumb, className)} style={style}>
        <img src={imageUrl} alt="" loading="lazy" />
      </span>
    );
  }

  const [bg, fg] = PALETTE[hash(name) % PALETTE.length];
  return (
    <span className={cx(styles.thumb, className)} style={{ ...style, background: bg, color: fg }} aria-hidden>
      {initials(name)}
    </span>
  );
}
