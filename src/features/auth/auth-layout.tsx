import type { ReactNode } from "react";
import { LogoMark } from "@/components/shell/logo";
import styles from "./auth.module.css";

/** Pantallas de acceso: formulario + (en escritorio) un panel oscuro con un ticket de muestra. */
export function AuthLayout({ title, subtitle, children, footer }: {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className={styles.page}>
      <aside className={styles.showcase} aria-hidden>
        <div className={styles.brand}>
          <LogoMark size={40} />
          <span>TCP POS</span>
        </div>
        <div className={styles.mock}>
          <span className={styles.mockPill}>
            Ticket <span>3</span>
          </span>
          {[
            ["Café con leche", "$2.50"],
            ["Pan de jamón", "$6.00"],
            ["Jugo natural", "$3.00"],
          ].map(([name, price]) => (
            <div key={name} className={styles.mockItem}>
              <span className={styles.mockThumb} />
              <span className={styles.mockName}>{name}</span>
              <span className={styles.mockPrice}>{price}</span>
            </div>
          ))}
          <div className={styles.mockBar}>
            <span>Guardar</span>
            <span className={styles.mockCharge}>Cobrar $11.50</span>
          </div>
        </div>
        <p className={styles.tagline}>Vende, cobra y cuadra tu caja desde el teléfono.</p>
      </aside>

      <main className={styles.formSide}>
        <div className={styles.formInner}>
          <div className={styles.mobileBrand}>
            <LogoMark size={44} />
          </div>
          <h1 className={styles.title}>{title}</h1>
          <p className={styles.subtitle}>{subtitle}</p>
          <div className={styles.card}>{children}</div>
          {footer && <div className={styles.footer}>{footer}</div>}
        </div>
      </main>
    </div>
  );
}
