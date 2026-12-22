"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChevronDown, RefreshCw } from "lucide-react";
import { AdminAiFab, type AiSheetTab } from "@/features/ai/ai-fab";
import { syncAutoRateAction } from "@/features/settings/actions";
import { ProfileSettingsSheet } from "@/features/settings/profile-sheet";
import { cx } from "@/lib/cx";
import { formatRate } from "@/lib/format";
import { hasPermission } from "@/lib/permissions";
import { useToast } from "@/components/ui/toast";
import { LogoMark } from "./logo";
import { MenuSheet } from "./menu-sheet";
import { RateSheet } from "./rate-sheet";
import { NAV_ITEMS, ShellContext, isActivePath, type ShellInfo } from "./shell-context";
import styles from "./app-shell.module.css";

export function AppShell({ info, children }: { info: ShellInfo; children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const toast = useToast();
  const [menuOpen, setMenuOpen] = useState(false);
  const [rateOpen, setRateOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiTab, setAiTab] = useState<AiSheetTab>("chat");
  const syncInFlight = useRef(false);
  const lastCheckAt = useRef(0);

  const visibleNav = useMemo(
    () => NAV_ITEMS.filter((item) => hasPermission(info.permissions, item.permission)),
    [info.permissions]
  );

  const mobileDockNav = useMemo(
    () => visibleNav.filter((item) => item.inMobileDock !== false),
    [visibleNav]
  );

  const canUpdateRate = hasPermission(info.permissions, "currency.update");
  const homeHref = visibleNav[0]?.href ?? "/";

  const api = useMemo(
    () => ({
      info,
      openMenu: () => setMenuOpen(true),
      openRate: () => setRateOpen(true),
      openProfile: () => setProfileOpen(true),
    }),
    [info]
  );

  // Sincronización periódica automática de tasa (BCV o USDT) mientras la app está abierta.
  useEffect(() => {
    if (!info.autoRate.enabled) return;
    const intervalMs = info.autoRate.intervalMinutes * 60_000;

    async function runSync(force: boolean) {
      if (syncInFlight.current) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      syncInFlight.current = true;
      lastCheckAt.current = Date.now();
      try {
        const res = await syncAutoRateAction({ force });
        if (res.updated) {
          router.refresh();
          const sourceLabel = res.source === "usdt" ? "USDT" : "BCV";
          toast.info(`Tasa ${sourceLabel} actualizada: Bs ${formatRate(res.rate)}`);
        }
      } catch {
        // Silencioso: se volverá a intentar en el siguiente ciclo.
      } finally {
        syncInFlight.current = false;
      }
    }

    // Al abrir la app, verifica si la tasa ya superó el intervalo configurado.
    const updatedMs = info.rateUpdatedAt ? Date.parse(info.rateUpdatedAt) : 0;
    if (!Number.isFinite(updatedMs) || Date.now() - updatedMs >= intervalMs) {
      void runSync(false);
    } else {
      lastCheckAt.current = updatedMs;
    }

    const timer = window.setInterval(() => {
      void runSync(true);
    }, intervalMs);

    function onVisible() {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastCheckAt.current >= intervalMs) {
        void runSync(true);
      }
    }

    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [info.autoRate.enabled, info.autoRate.source, info.autoRate.intervalMinutes, info.rateUpdatedAt, router, toast]);

  // En "Vender" el dock se reemplaza por la barra de cobro del carrito.
  const isPos = isActivePath(pathname, "/vender");

  return (
    <ShellContext.Provider value={api}>
      <div className={styles.topWrap}>
        <header className={styles.topnav}>
          <Link href={homeHref} className={styles.brand}>
            {info.businessLogoUrl ? (
              <span className={styles.brandLogo}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={info.businessLogoUrl} alt="" />
              </span>
            ) : (
              <LogoMark />
            )}
            <span>{info.businessName}</span>
          </Link>

          <nav className={styles.nav} aria-label="Principal">
            {visibleNav.map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                className={cx(styles.navLink, isActivePath(pathname, href) && styles.navActive)}
                aria-current={isActivePath(pathname, href) ? "page" : undefined}
              >
                <Icon aria-hidden />
                {label}
              </Link>
            ))}
          </nav>

          <div className={styles.tools}>
            <button
              type="button"
              className={styles.rateChip}
              onClick={() => setRateOpen(true)}
              title={
                info.autoRate.enabled
                  ? `Auto ${info.autoRate.source.toUpperCase()} cada ${info.autoRate.intervalMinutes} min`
                  : "Tasa fija manual"
              }
            >
              {info.autoRate.enabled && <span className={styles.liveDot} aria-hidden />}
              <span className={styles.rateLabel}>Tasa</span>
              <span className="num">Bs {formatRate(info.rate)}</span>
              <RefreshCw aria-hidden />
            </button>
            <button type="button" className={styles.user} onClick={() => setMenuOpen(true)}>
              <span className={styles.avatar}>
                {info.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={info.avatarUrl} alt="" />
                ) : (
                  info.userName.charAt(0).toUpperCase()
                )}
              </span>
              <span className={styles.userInfo}>
                <span className={styles.userName}>{info.userName}</span>
                <span className={styles.userRole}>{info.roleName}</span>
              </span>
              <ChevronDown aria-hidden />
            </button>
          </div>
        </header>
      </div>

      <main className={cx(styles.main, isPos && styles.mainPos)}>{children}</main>

      {!isPos && mobileDockNav.length > 1 && (
        <nav className={styles.dock} aria-label="Principal">
          {mobileDockNav.map(({ href, label, icon: Icon }) => {
            const active = isActivePath(pathname, href);
            return (
              <Link
                key={href}
                href={href}
                className={cx(styles.dockItem, active && styles.dockActive)}
                aria-current={active ? "page" : undefined}
                aria-label={label}
              >
                <Icon aria-hidden />
                <span className={styles.dockLabel}>{label}</span>
              </Link>
            );
          })}
        </nav>
      )}

      <MenuSheet
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        onOpenRate={() => {
          setMenuOpen(false);
          setRateOpen(true);
        }}
        onOpenProfile={() => {
          setMenuOpen(false);
          setProfileOpen(true);
        }}
        onOpenAiConnect={() => {
          setMenuOpen(false);
          setAiTab("connect");
          setAiOpen(true);
        }}
        pathname={pathname}
        info={info}
      />
      <RateSheet
        open={rateOpen}
        onClose={() => setRateOpen(false)}
        rate={info.rate}
        updatedAt={info.rateUpdatedAt}
        autoRate={info.autoRate}
        canEdit={canUpdateRate}
      />
      <ProfileSettingsSheet open={profileOpen} onClose={() => setProfileOpen(false)} info={info} />
      {info.canManageBusiness && (
        <AdminAiFab
          businessName={info.businessName}
          configured={info.aiConfigured}
          isPos={isPos}
          open={aiOpen}
          onOpenChange={(next) => {
            setAiOpen(next);
            if (!next) setAiTab("chat");
          }}
          initialTab={aiTab}
        />
      )}
    </ShellContext.Provider>
  );
}
