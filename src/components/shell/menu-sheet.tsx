"use client";

import Link from "next/link";
import { useTransition } from "react";
import { LogOut, RefreshCw, SlidersHorizontal } from "lucide-react";
import { signOutAction } from "@/features/auth/actions";
import { cx } from "@/lib/cx";
import { formatRate } from "@/lib/format";
import { hasPermission } from "@/lib/permissions";
import { Button } from "@/components/ui/button";
import { Pill } from "@/components/ui/pill";
import { Sheet } from "@/components/ui/sheet";
import { NAV_ITEMS, isActivePath, type ShellInfo } from "./shell-context";
import styles from "./menu-sheet.module.css";

export function MenuSheet({
  open,
  onClose,
  onOpenRate,
  onOpenProfile,
  pathname,
  info,
}: {
  open: boolean;
  onClose: () => void;
  onOpenRate: () => void;
  onOpenProfile: () => void;
  pathname: string;
  info: ShellInfo;
}) {
  const [leaving, startLeaving] = useTransition();
  const visibleNav = NAV_ITEMS.filter((item) => hasPermission(info.permissions, item.permission));
  const canUpdateRate = hasPermission(info.permissions, "currency.update");
  const canOperateCash = hasPermission(info.permissions, "cash.operate");

  return (
    <Sheet
      open={open}
      onClose={onClose}
      headerStart={
        <span className={cx(styles.avatar, info.businessLogoUrl && styles.avatarLogo)}>
          {info.businessLogoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={info.businessLogoUrl} alt="" />
          ) : (
            info.businessName.charAt(0).toUpperCase()
          )}
        </span>
      }
      title={info.businessName}
      description={`${info.userName} · ${info.roleName}`}
    >
      <nav className={styles.tiles} aria-label="Ir a">
        {visibleNav.map(({ href, label, icon: Icon }) => {
          const active = isActivePath(pathname, href);
          return (
            <Link key={href} href={href} className={cx(styles.tile, active && styles.tileActive)} onClick={onClose}>
              <span className={styles.tileIcon}>
                <Icon aria-hidden />
              </span>
              <span className={styles.tileLabel}>{label}</span>
            </Link>
          );
        })}
      </nav>

      <div className={styles.row}>
        <div>
          <p className={styles.rowLabel}>
            Tasa del día{info.autoRate.enabled ? ` · Auto ${info.autoRate.source.toUpperCase()}` : ""}
          </p>
          <p className={cx(styles.rowValue, "num")}>Bs {formatRate(info.rate)}</p>
        </div>
        <Button variant="soft" size="sm" icon={<RefreshCw />} onClick={onOpenRate}>
          {canUpdateRate ? "Actualizar" : "Ver"}
        </Button>
      </div>

      {canOperateCash && (
        <div className={styles.row}>
          <div>
            <p className={styles.rowLabel}>Caja</p>
            <p className={styles.rowValue}>{info.cashOpen ? "Abierta" : "Cerrada"}</p>
          </div>
          <Pill tone={info.cashOpen ? "lime" : "neutral"} dot>
            {info.cashOpen ? "En turno" : "Sin turno"}
          </Pill>
        </div>
      )}

      <div className={styles.row}>
        <div>
          <p className={styles.rowLabel}>{info.canManageBusiness ? "Negocio y perfil" : "Mi perfil"}</p>
          <p className={styles.rowValue}>{info.canManageBusiness ? "Logo, marca y datos" : info.userName}</p>
        </div>
        <Button variant="soft" size="sm" icon={<SlidersHorizontal />} onClick={onOpenProfile}>
          Personalizar
        </Button>
      </div>

      <div className={styles.account}>
        <p className={styles.email}>{info.email}</p>
        <Button
          variant="danger"
          block
          icon={<LogOut />}
          loading={leaving}
          onClick={() => startLeaving(() => signOutAction())}
        >
          Cerrar sesión
        </Button>
      </div>
    </Sheet>
  );
}
