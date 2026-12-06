import type { ReactNode } from "react";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  CircleCheck,
  Lock,
  Receipt,
  ShoppingBag,
  Store,
  Wallet,
} from "lucide-react";
import { firstName, type AppContext, type OpenSession } from "@/lib/context";
import { cx } from "@/lib/cx";
import { formatLongDate, formatPct, formatQty, formatTime, formatUSD, formatVES, greeting } from "@/lib/format";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader, CardLink } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Pill, type PillTone } from "@/components/ui/pill";
import { ProductThumb } from "@/components/ui/product-thumb";
import { PageHeader } from "@/components/shell/page-header";
import { RateChip } from "@/components/shell/rate-chip";
import { AdminAiFab } from "@/features/ai/ai-fab";
import { PaymentDonut } from "./payment-donut";
import type { HomeData } from "./queries";
import { WeekChart } from "./week-chart";
import styles from "./home.module.css";

export const SALE_STATUS: Record<string, { label: string; tone: PillTone }> = {
  completed: { label: "Pagada", tone: "green" },
  pending: { label: "Pendiente", tone: "amber" },
  cancelled: { label: "Anulada", tone: "coral" },
  refunded: { label: "Devuelta", tone: "blue" },
};

export function HomeView({ ctx, data, aiConfigured }: { ctx: AppContext; data: HomeData; aiConfigured: boolean }) {
  const change = data.yesterdaySales > 0 ? ((data.todaySales - data.yesterdaySales) / data.yesterdaySales) * 100 : null;
  const average = data.todayCount > 0 ? data.todaySales / data.todayCount : 0;
  const showAdminAi = ctx.isOwner || ctx.roleCode === "superadmin" || ctx.roleCode === "admin";

  return (
    <>
      <PageHeader
        title={`${greeting()}, ${firstName(ctx.fullName)}`}
        pill="Inicio"
        eyebrow={formatLongDate()}
        showTitleOnMobile
        right={<RateChip />}
        actions={
          <ButtonLink href="/vender" icon={<ShoppingBag />}>
            Nueva venta
          </ButtonLink>
        }
      />

      <div className={styles.grid}>
        <CashBanner session={ctx.openSession} />

        <div className={styles.kpis}>
          <Kpi
            label="Ventas de hoy"
            icon={<Activity />}
            value={formatUSD(data.todaySales)}
            badge={
              change === null ? null : (
                <Pill tone={change >= 0 ? "lime" : "coral"} size="md" icon={change >= 0 ? <ArrowUpRight /> : <ArrowDownRight />}>
                  {formatPct(change)}
                </Pill>
              )
            }
            sub={`${formatVES(data.todaySalesVes)} · ${data.todayCount} ${data.todayCount === 1 ? "ticket" : "tickets"}`}
            link={{ href: "/caja", label: "Ver caja del día" }}
          />
          <Kpi
            label="Ticket promedio"
            icon={<Store />}
            value={formatUSD(average)}
            sub={`Ganancia bruta ${formatUSD(data.todayProfit)}`}
            link={{ href: "/vender", label: "Ir a vender" }}
          />
        </div>

        <Card className={styles.chartCard}>
          <WeekChart week={data.week} />
        </Card>

        <Card className={styles.donutCard}>
          <PaymentDonut methods={data.methods} />
        </Card>

        <Card className={styles.recentCard}>
          <CardHeader title="Ventas recientes" description="Los últimos tickets registrados en esta sucursal." />
          {data.recent.length === 0 ? (
            <EmptyState
              compact
              icon={<Receipt />}
              title="Aún no hay ventas"
              description="Cuando cobres tu primer ticket aparecerá aquí."
            />
          ) : (
            <div className={styles.table} role="table">
              <div className={styles.tableHead} role="row">
                <span role="columnheader">Venta</span>
                <span role="columnheader">Hora</span>
                <span role="columnheader">Pago</span>
                <span role="columnheader">Monto</span>
                <span role="columnheader">Estado</span>
              </div>
              {data.recent.map((s) => {
                const status = SALE_STATUS[s.status] ?? { label: s.status, tone: "neutral" as const };
                return (
                  <div key={s.id} className={styles.tableRow} role="row">
                    <span className={styles.cNum} role="cell">
                      {s.number}
                    </span>
                    <span className={cx(styles.cTime, "num")} role="cell">
                      {formatTime(s.createdAt)}
                    </span>
                    <span className={styles.cPay} role="cell">
                      {s.methods.join(" + ") || "—"}
                    </span>
                    <span className={cx(styles.cAmount, "num")} role="cell">
                      {formatUSD(s.totalUsd)}
                    </span>
                    <span className={styles.cStatus} role="cell">
                      <Pill tone={status.tone}>{status.label}</Pill>
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card className={styles.stockCard}>
          <CardHeader title="Stock bajo" description="Productos por reponer." />
          {data.lowStock.length === 0 ? (
            <EmptyState compact icon={<CircleCheck />} title="Todo en orden" description="Ningún producto está por debajo del mínimo." />
          ) : (
            <ul className={styles.stockList}>
              {data.lowStock.map((p) => (
                <li key={p.id}>
                  <ProductThumb name={p.name} imageUrl={p.imageUrl} size={46} />
                  <div className={styles.stockInfo}>
                    <p className={styles.stockName}>{p.name}</p>
                    <p className={styles.stockMeta}>
                      Quedan {formatQty(p.qty)} · mín. {formatQty(p.min)}
                    </p>
                  </div>
                  <Pill tone={p.qty <= 0 ? "coral" : "amber"}>{p.qty <= 0 ? "Agotado" : "Bajo"}</Pill>
                </li>
              ))}
            </ul>
          )}
          <div className={styles.stockLink}>
            <CardLink href="/inventario">Ver inventario</CardLink>
          </div>
        </Card>
      </div>

      {showAdminAi && <AdminAiFab businessName={ctx.businessName} configured={aiConfigured} />}
    </>
  );
}

function Kpi({
  label,
  icon,
  value,
  badge,
  sub,
  link,
}: {
  label: string;
  icon: ReactNode;
  value: string;
  badge?: ReactNode;
  sub: string;
  link: { href: string; label: string };
}) {
  return (
    <Card className={styles.kpi}>
      <div className={styles.kpiTop}>
        <p className={styles.kpiLabel}>{label}</p>
        <span className={styles.kpiIcon}>{icon}</span>
      </div>
      <div className={styles.kpiValueRow}>
        <span className={cx(styles.kpiValue, "num")}>{value}</span>
        {badge}
      </div>
      <p className={styles.kpiSub}>{sub}</p>
      <CardLink href={link.href}>{link.label}</CardLink>
    </Card>
  );
}

function CashBanner({ session }: { session: OpenSession | null }) {
  if (!session) {
    return (
      <Card tone="dark" className={styles.cash}>
        <span className={styles.cashIconLime}>
          <Lock />
        </span>
        <div className={styles.cashText}>
          <p className={styles.cashTitle}>La caja está cerrada</p>
          <p className={styles.cashSubDark}>Ábrela con el fondo inicial para empezar a vender.</p>
        </div>
        <ButtonLink href="/caja" className={styles.cashAction}>
          Abrir caja
        </ButtonLink>
      </Card>
    );
  }

  return (
    <Card className={styles.cash}>
      <span className={styles.cashIcon}>
        <Wallet />
      </span>
      <div className={styles.cashText}>
        <p className={styles.cashTitle}>
          Caja abierta{" "}
          <Pill tone="lime" dot>
            En turno
          </Pill>
        </p>
        <p className={styles.cashSub}>
          Desde las {formatTime(session.openedAt)} · Fondo {formatUSD(session.openingUsd)} + {formatVES(session.openingVes)}
        </p>
      </div>
      <div className={styles.cashActions}>
        <ButtonLink href="/caja" variant="outline">
          Ver caja
        </ButtonLink>
        <ButtonLink href="/vender" icon={<ShoppingBag />}>
          Vender
        </ButtonLink>
      </div>
    </Card>
  );
}
