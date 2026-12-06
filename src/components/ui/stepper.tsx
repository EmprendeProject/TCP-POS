import { Minus, Plus } from "lucide-react";
import { formatQty } from "@/lib/format";
import styles from "./stepper.module.css";

export function Stepper({
  value,
  onDecrement,
  onIncrement,
  incrementDisabled,
  label = "cantidad",
}: {
  value: number;
  onDecrement: () => void;
  onIncrement: () => void;
  incrementDisabled?: boolean;
  label?: string;
}) {
  return (
    <div className={styles.stepper} role="group" aria-label={label}>
      <button type="button" className={styles.minus} onClick={onDecrement} aria-label={`Restar ${label}`}>
        <Minus />
      </button>
      <span className={styles.value} aria-live="polite">
        {formatQty(value)}
      </span>
      <button
        type="button"
        className={styles.plus}
        onClick={onIncrement}
        disabled={incrementDisabled}
        aria-label={`Sumar ${label}`}
      >
        <Plus />
      </button>
    </div>
  );
}
