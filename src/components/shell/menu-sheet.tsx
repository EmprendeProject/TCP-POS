"use client";

import Link from "next/link";
import { useTransition } from "react";
import { BookOpen, LogOut, Plug, RefreshCw, SlidersHorizontal, Users } from "lucide-react";
import { signOutAction } from "@/features/auth/actions";
import { cx } from "@/lib/cx";
import { formatRate } from "@/lib/format";
import { hasPermission } from "@/lib/permissions";
import { Button, ButtonLink } from "@/components/ui/button";
import { Pill } from "@/components/ui/pill";
import { Sheet } from "@/components/ui/sheet";
import { NAV_ITEMS, isActivePath, type ShellInfo } from "./shell-context";
import styles from "./menu-sheet.module.css";

export function MenuSheet({
  open,
  onClose,
  onOpenRate,
  onOpenProfile,
  onOpenAiConnect,
  pathname,
  info,
}: {
  open: boolean;
  onClose: () => void;
  onOpenRate: () => void;
  onOpenProfile: () => void;
  onOpenAiConnect: () => void;
  pathname: string;
  info: ShellInfo;
}) {
  const [leaving, startLeaving] = useTransition();
  const primaryNav = NAV_ITEMS.filter(
    (item) => item.inMobileDock !== false && hasPermission(info.permissions, item.permission)
  );
  const canUpdateRate = hasPermission(info.permissions, "currency.update");
  const canOperateCash = hasPermission(info.permissions, "cash.operate");
  const canViewCatalog = hasPermission(info.permissions, "inventory.view");
  const canManageTeam = hasPermission(info.permissions, "employees.manage");
  const onCatalogPage = isActivePath(pathname, "/catalogo");
  const onTeamPage = isActivePath(pathname, "/equipo");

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
        {primaryNav.map(({ href, label, icon: Icon }) => {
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

      {canViewCatalog && (
        <div className={styles.row}>
          <div>
            <p className={styles.rowLabel}>Catálogo y lista de precios</p>
            <p className={styles.rowValue}>Enlace online, PDF y pedidos</p>
          </div>
          <ButtonLink
            href="/catalogo"
            variant={onCatalogPage ? "dark" : "soft"}
            size="sm"
            icon={<BookOpen />}
            onClick={onClose}
          >
            {onCatalogPage ? "Abierto" : "Abrir"}
          </ButtonLink>
        </div>
      )}

      {canManageTeam && (
        <div className={styles.row}>
          <div>
            <p className={styles.rowLabel}>Equipo y roles</p>
            <p className={styles.rowValue}>Empleados y accesos</p>
          </div>
          <ButtonLink
            href="/equipo"
            variant={onTeamPage ? "dark" : "soft"}
            size="sm"
            icon={<Users />}
            onClick={onClose}
          >
            {onTeamPage ? "Abierto" : "Gestionar"}
          </ButtonLink>
        </div>
      )}

      {info.canManageBusiness && (
        <div className={styles.row}>
          <div>
            <p className={styles.rowLabel}>Agentes IA (ChatGPT / MCP)</p>
            <p className={styles.rowValue}>API Keys y conexión remota</p>
          </div>
          <Button variant="soft" size="sm" icon={<Plug />} onClick={onOpenAiConnect}>
            Conectar
          </Button>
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
