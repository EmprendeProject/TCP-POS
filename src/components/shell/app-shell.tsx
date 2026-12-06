"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, RefreshCw } from "lucide-react";
import { cx } from "@/lib/cx";
import { formatRate } from "@/lib/format";
import { LogoMark } from "./logo";
import { MenuSheet } from "./menu-sheet";
import { RateSheet } from "./rate-sheet";
import { NAV_ITEMS, ShellContext, isActivePath, type ShellInfo } from "./shell-context";
import styles from "./app-shell.module.css";

export function AppShell({ info, children }: { info: ShellInfo; children: ReactNode }) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [rateOpen, setRateOpen] = useState(false);

  const api = useMemo(
    () => ({ info, openMenu: () => setMenuOpen(true), openRate: () => setRateOpen(true) }),
    [info]
  );

  // En "Vender" el dock se reemplaza por la barra de cobro del ticket.
  const isPos = isActivePath(pathname, "/vender");

  return (
    <ShellContext.Provider value={api}>
      <div className={styles.topWrap}>
        <header className={styles.topnav}>
          <Link href="/" className={styles.brand}>
            <LogoMark />
            <span>{info.businessName}</span>
          </Link>

          <nav className={styles.nav} aria-label="Principal">
            {NAV_ITEMS.map(({ href, label, icon: Icon }) => (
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
            <button type="button" className={styles.rateChip} onClick={() => setRateOpen(true)}>
              <span className={styles.rateLabel}>Tasa</span>
              <span className="num">Bs {formatRate(info.rate)}</span>
              <RefreshCw aria-hidden />
            </button>
            <button type="button" className={styles.user} onClick={() => setMenuOpen(true)}>
              <span className={styles.avatar}>{info.userName.charAt(0).toUpperCase()}</span>
              <span className={styles.userName}>{info.userName}</span>
              <ChevronDown aria-hidden />
            </button>
          </div>
        </header>
      </div>

      <main className={cx(styles.main, isPos && styles.mainPos)}>{children}</main>

      {!isPos && (
        <nav className={styles.dock} aria-label="Principal">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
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
        pathname={pathname}
        info={info}
      />
      <RateSheet open={rateOpen} onClose={() => setRateOpen(false)} rate={info.rate} updatedAt={info.rateUpdatedAt} />
    </ShellContext.Provider>
  );
}
