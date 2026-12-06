import type { ReactNode } from "react";
import { Search, X } from "lucide-react";
import { cx } from "@/lib/cx";
import styles from "./chips.module.css";

export type ChipOption<T extends string> = { value: T; label: ReactNode; count?: number };

/** Fila de chips con scroll horizontal (categorías, filtros). */
export function Chips<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: ChipOption<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div className={styles.row} role="tablist" aria-label={label}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={active}
            className={cx(styles.chip, active && styles.active)}
            onClick={() => onChange(o.value)}
          >
            {o.label}
            {typeof o.count === "number" && <span className={styles.count}>{o.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function SearchField({
  value,
  onChange,
  onEnter,
  placeholder = "Buscar…",
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  onEnter?: () => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <label className={cx(styles.search, className)}>
      <Search aria-hidden />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        enterKeyHint="search"
        onKeyDown={(e) => {
          if (e.key === "Enter" && onEnter) {
            e.preventDefault();
            onEnter();
          }
        }}
      />
      {value && (
        <button type="button" className={styles.clear} onClick={() => onChange("")} aria-label="Limpiar búsqueda">
          <X />
        </button>
      )}
    </label>
  );
}
