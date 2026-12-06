"use client";

import { useState } from "react";
import { Check, ChevronDown, ShieldCheck } from "lucide-react";
import { cx } from "@/lib/cx";
import { PERMISSION_OPTIONS, type PermissionCode } from "@/lib/permissions";
import type { RoleOption } from "./queries";
import styles from "./employees.module.css";

const GROUPS = ["Ventas y caja", "Inventario", "Administración"] as const;

export function RolePicker({
  roles,
  roleId,
  permissions,
  disabled,
  onSelectRole,
  onChangePermissions,
}: {
  roles: RoleOption[];
  roleId: string;
  permissions: PermissionCode[];
  disabled?: boolean;
  onSelectRole: (role: RoleOption) => void;
  onChangePermissions: (next: PermissionCode[]) => void;
}) {
  const [showCustom, setShowCustom] = useState(false);

  function togglePerm(code: PermissionCode) {
    if (disabled) return;
    const exists = permissions.includes(code);
    const next = exists ? permissions.filter((p) => p !== code) : [...permissions, code];
    onChangePermissions(next);
  }

  return (
    <div className={styles.rolePicker}>
      <p className={styles.fieldTitle}>Rol y nivel de acceso</p>
      <div className={styles.roleGrid} role="radiogroup" aria-label="Rol del empleado">
        {roles.map((r) => {
          const active = r.id === roleId;
          return (
            <button
              key={r.id}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={disabled}
              className={cx(styles.roleCard, active && styles.roleCardActive)}
              onClick={() => onSelectRole(r)}
            >
              <div className={styles.roleCardHead}>
                <span className={styles.roleName}>{r.name}</span>
                {active && (
                  <span className={styles.roleCheck}>
                    <Check aria-hidden />
                  </span>
                )}
              </div>
              <p className={styles.roleDesc}>{r.description}</p>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        className={styles.customToggle}
        onClick={() => setShowCustom((v) => !v)}
        aria-expanded={showCustom}
      >
        <span className={styles.customToggleLeft}>
          <ShieldCheck aria-hidden />
          Personalizar permisos ({permissions.length} de {PERMISSION_OPTIONS.length})
        </span>
        <ChevronDown className={cx(styles.customArrow, showCustom && styles.customArrowOpen)} aria-hidden />
      </button>

      {showCustom && (
        <div className={styles.permGroups}>
          {GROUPS.map((group) => (
            <div key={group} className={styles.permGroup}>
              <p className={styles.permGroupTitle}>{group}</p>
              <div className={styles.permList}>
                {PERMISSION_OPTIONS.filter((p) => p.group === group).map((opt) => {
                  const checked = permissions.includes(opt.code);
                  return (
                    <button
                      key={opt.code}
                      type="button"
                      role="switch"
                      aria-checked={checked}
                      disabled={disabled}
                      className={styles.permRow}
                      onClick={() => togglePerm(opt.code)}
                    >
                      <span className={styles.permText}>
                        <strong>{opt.label}</strong>
                        <small>{opt.description}</small>
                      </span>
                      <span className={cx(styles.miniSwitch, checked && styles.miniSwitchOn)} aria-hidden>
                        <span />
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
