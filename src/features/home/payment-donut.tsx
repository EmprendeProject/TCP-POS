import { cx } from "@/lib/cx";
import { formatUSD } from "@/lib/format";
import type { MethodSlice } from "./queries";
import styles from "./home.module.css";

const COLORS = ["#0f0f17", "#cdeb7c", "#b4b6bf", "#d8dade", "#eceef1"];
const SIZE = 168;
const STROKE = 24;
const R = (SIZE - STROKE) / 2;
const C = 2 * Math.PI * R;

/** Dona de cobros por método de pago (top 4 + "Otros"). */
export function PaymentDonut({ methods }: { methods: MethodSlice[] }) {
  const slices = methods.slice(0, 4);
  const rest = methods.slice(4).reduce((s, m) => s + m.amountUsd, 0);
  if (rest > 0) slices.push({ name: "Otros", amountUsd: rest });
  const total = slices.reduce((s, m) => s + m.amountUsd, 0);

  let offset = 0;
  const arcs = slices.map((m, i) => {
    const len = (m.amountUsd / total) * C;
    const arc = { color: COLORS[i], len, offset };
    offset += len;
    return arc;
  });
  // Los extremos redondeados invaden STROKE/2 por lado; dejamos además 5px de aire.
  const gap = slices.length > 1 ? STROKE + 5 : 0;

  return (
    <div className={styles.donutWrap}>
      <h2 className={styles.cardTitle}>Cobros de hoy</h2>

      <div className={styles.donut}>
        <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden>
          <circle cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none" stroke="var(--surface-2)" strokeWidth={STROKE} />
          {total > 0 &&
            arcs.map((a, i) => (
              <circle
                key={i}
                cx={SIZE / 2}
                cy={SIZE / 2}
                r={R}
                fill="none"
                stroke={a.color}
                strokeWidth={STROKE}
                strokeLinecap={gap ? "round" : "butt"}
                strokeDasharray={`${Math.max(a.len - gap, 0.01)} ${C}`}
                strokeDashoffset={-(a.offset + gap / 2)}
                transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
              />
            ))}
        </svg>
        <div className={styles.donutCenter}>
          <span className={cx(styles.donutValue, "num")}>{formatUSD(total)}</span>
          <span className={styles.donutCaption}>{total > 0 ? "cobrado" : "sin cobros aún"}</span>
        </div>
      </div>

      {slices.length > 0 && (
        <ul className={styles.donutLegend}>
          {slices.map((m, i) => (
            <li key={m.name}>
              <i style={{ background: COLORS[i] }} />
              <span className={styles.donutName}>{m.name}</span>
              <span className="num">{formatUSD(m.amountUsd)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
