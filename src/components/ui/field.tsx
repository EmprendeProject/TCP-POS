import { useId, type InputHTMLAttributes, type ReactNode, type Ref } from "react";
import { cx } from "@/lib/cx";
import styles from "./field.module.css";

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "size" | "prefix"> & {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  prefix?: ReactNode;
  suffix?: ReactNode;
  inputSize?: "md" | "lg";
  tone?: "soft" | "white";
  className?: string;
  ref?: Ref<HTMLInputElement>;
};

export function TextField({
  label,
  hint,
  error,
  prefix,
  suffix,
  inputSize = "md",
  tone = "soft",
  className,
  id,
  ref,
  ...rest
}: InputProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <div className={cx(styles.field, className)}>
      {label && (
        <label htmlFor={inputId} className={styles.label}>
          {label}
        </label>
      )}
      <div className={cx(styles.wrap, styles[inputSize], styles[tone], error ? styles.invalid : undefined)}>
        {prefix && <span className={styles.affix}>{prefix}</span>}
        <input
          ref={ref}
          id={inputId}
          className={styles.input}
          aria-invalid={error ? true : undefined}
          {...rest}
        />
        {suffix && <span className={styles.affix}>{suffix}</span>}
      </div>
      {error ? <p className={styles.error}>{error}</p> : hint ? <p className={styles.hint}>{hint}</p> : null}
    </div>
  );
}

/** Campo numérico para dinero/cantidades: teclado decimal en móvil. */
export function NumberField(props: Omit<InputProps, "type" | "inputMode">) {
  return <TextField type="text" inputMode="decimal" autoComplete="off" {...props} />;
}

/**
 * Convierte "1.234,5" / "1,234.5" / "1.234.567" / "12,5" / "12.5" en número.
 * Un único separador se interpreta como decimal. Devuelve NaN si no es válido.
 */
export function parseNumber(raw: string): number {
  const value = raw.trim().replace(/\s/g, "").replace(/^\$|^bs\.?/i, "");
  if (!value) return NaN;
  const lastComma = value.lastIndexOf(",");
  const lastDot = value.lastIndexOf(".");
  let normalized = value;
  if (lastComma > lastDot) {
    normalized = value.replace(/\./g, "").replace(",", ".");
  } else if (lastDot > lastComma) {
    if (lastComma !== -1) normalized = value.replace(/,/g, "");
    else if (value.indexOf(".") !== lastDot) normalized = value.replace(/\./g, "");
  }
  return /^-?\d*\.?\d+$/.test(normalized) ? Number(normalized) : NaN;
}
