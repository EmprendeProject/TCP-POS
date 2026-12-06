import { cx } from "@/lib/cx";
import { formatUSD } from "@/lib/format";
import type { DayPoint } from "./queries";
import styles from "./home.module.css";

function compactUSD(value: number): string {
  if (value >= 1000) return `$${(value / 1000).toFixed(value >= 10000 ? 0 : 1)}k`;
  return `$${Math.round(value)}`;
}

/** Barras apiladas: ganancia (negro) y costo (rayado), como en la referencia. */
export function WeekChart({ week }: { week: DayPoint[] }) {
  const max = Math.max(...week.map((d) => d.sales), 1);
  const total = week.reduce((sum, d) => sum + d.sales, 0);

  return (
    <div className={styles.chart}>
      <div className={styles.chartHead}>
        <div>
          <h2 className={styles.cardTitle}>Últimos 7 días</h2>
          <p className={cx(styles.chartTotal, "num")}>{formatUSD(total)}</p>
        </div>
        <div className={styles.legend}>
          <span>
            <i className={styles.legendSolid} /> Ganancia
          </span>
          <span>
            <i className={styles.legendHatch} /> Costo
          </span>
        </div>
      </div>

      <div className={styles.bars} role="img" aria-label={`Ventas de los últimos 7 días: ${formatUSD(total)}`}>
        {week.map((d) => {
          const cost = Math.max(d.sales - d.profit, 0);
          const heightPct = d.sales > 0 ? Math.max((d.sales / max) * 100, 8) : 0;
          return (
            <div key={d.key} className={styles.barCol}>
              <div className={styles.barArea}>
                {d.sales > 0 ? (
                  <>
                    <span className={cx(styles.barValue, "num")}>{compactUSD(d.sales)}</span>
                    <div className={styles.barStack} style={{ height: `${heightPct}%` }}>
                      {cost > 0.005 && <div className={styles.barHatch} style={{ flexGrow: cost }} />}
                      {d.profit > 0.005 && <div className={styles.barSolid} style={{ flexGrow: d.profit }} />}
                    </div>
                  </>
                ) : (
                  <div className={styles.barEmpty} />
                )}
              </div>
              <span className={cx(styles.barDay, d.isToday && styles.barToday)}>{d.label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
