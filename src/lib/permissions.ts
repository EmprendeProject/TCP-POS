export const APP_PERMISSIONS = [
  "dashboard.view",
  "pos.sell",
  "pos.discount",
  "cash.operate",
  "inventory.view",
  "inventory.adjust",
  "products.manage",
  "currency.update",
  "employees.manage",
] as const;

export type PermissionCode = (typeof APP_PERMISSIONS)[number];

export type PermissionOption = {
  code: PermissionCode;
  label: string;
  description: string;
  group: "Ventas y caja" | "Inventario" | "Administración";
};

export const PERMISSION_OPTIONS: PermissionOption[] = [
  {
    code: "pos.sell",
    label: "Vender en POS",
    description: "Armar carrito, cobrar ventas y ver historial.",
    group: "Ventas y caja",
  },
  {
    code: "pos.discount",
    label: "Aplicar descuentos",
    description: "Escribir descuentos en el carrito al cobrar.",
    group: "Ventas y caja",
  },
  {
    code: "cash.operate",
    label: "Abrir y cerrar caja",
    description: "Ver turno, efectivo esperado y hacer arqueos.",
    group: "Ventas y caja",
  },
  {
    code: "inventory.view",
    label: "Ver inventario",
    description: "Consultar existencias y disponibilidad.",
    group: "Inventario",
  },
  {
    code: "inventory.adjust",
    label: "Mover stock",
    description: "Registrar entradas, salidas, mermas y conteos.",
    group: "Inventario",
  },
  {
    code: "products.manage",
    label: "Gestionar productos",
    description: "Crear, editar, ver costos y archivar productos.",
    group: "Inventario",
  },
  {
    code: "dashboard.view",
    label: "Ver inicio y métricas",
    description: "Ventas del día, ganancia bruta y gráficos.",
    group: "Administración",
  },
  {
    code: "currency.update",
    label: "Cambiar tasa del día",
    description: "Aplicar tasa BCV/USDT, manual o configurar auto-tasa.",
    group: "Administración",
  },
  {
    code: "employees.manage",
    label: "Administrar equipo",
    description: "Agregar empleados, invitar y editar roles.",
    group: "Administración",
  },
];

const APP_PERMISSION_SET = new Set<string>(APP_PERMISSIONS);

export function isAppPermission(code: string): code is PermissionCode {
  return APP_PERMISSION_SET.has(code);
}

/**
 * Calcula los permisos efectivos combinando:
 * - dueño del negocio (acceso total)
 * - permisos base del rol (`role_permissions`)
 * - overrides por empleado en `custom_permissions_json` (`"perm"` agrega, `"-perm"` restringe)
 */
export function resolveEffectivePermissions(
  isOwner: boolean,
  rolePermissions: string[],
  customPermissions: unknown
): PermissionCode[] {
  if (isOwner) return [...APP_PERMISSIONS];

  const effective = new Set<PermissionCode>();
  for (const code of rolePermissions) {
    if (isAppPermission(code)) effective.add(code);
  }

  if (Array.isArray(customPermissions)) {
    for (const raw of customPermissions) {
      if (typeof raw !== "string") continue;
      if (raw.startsWith("-")) {
        const stripped = raw.slice(1);
        if (isAppPermission(stripped)) effective.delete(stripped);
      } else if (isAppPermission(raw)) {
        effective.add(raw);
      }
    }
  }

  return APP_PERMISSIONS.filter((code) => effective.has(code));
}

/**
 * Convierte la lista deseada de permisos en el array `custom_permissions_json`
 * respecto a los permisos base del rol:
 * - `"perm"` si el empleado lo tiene pero el rol no (también reconocido por RLS/RPC en Postgres)
 * - `"-perm"` si el rol lo tiene pero se desactivó para este empleado
 */
export function buildCustomPermissionsDiff(rolePermissions: string[], selected: PermissionCode[]): string[] {
  const base = new Set(rolePermissions.filter(isAppPermission));
  const wanted = new Set(selected);
  const diff: string[] = [];

  for (const code of APP_PERMISSIONS) {
    const inBase = base.has(code);
    const inWanted = wanted.has(code);
    if (!inBase && inWanted) diff.push(code);
    else if (inBase && !inWanted) diff.push(`-${code}`);
  }

  return diff;
}

export function hasPermission(permissions: readonly PermissionCode[], code: PermissionCode): boolean {
  return permissions.includes(code);
}

export const ROUTE_ORDER: Array<{ href: string; permission: PermissionCode }> = [
  { href: "/", permission: "dashboard.view" },
  { href: "/vender", permission: "pos.sell" },
  { href: "/caja", permission: "cash.operate" },
  { href: "/inventario", permission: "inventory.view" },
  { href: "/equipo", permission: "employees.manage" },
];

export function firstAllowedPath(permissions: readonly PermissionCode[]): string | null {
  for (const item of ROUTE_ORDER) {
    if (permissions.includes(item.permission)) return item.href;
  }
  return null;
}

/** Roles principales visibles al crear/editar empleados en el POS simplificado. */
export const PREFERRED_ROLE_ORDER = ["admin", "manager", "cashier", "seller", "inventory_manager"] as const;

export const ROLE_SUMMARY: Record<string, string> = {
  superadmin: "Acceso completo al negocio, equipo y configuración.",
  admin: "Acceso completo al negocio, equipo y configuración.",
  manager: "Supervisión general, ventas, caja, inventario y tasa.",
  cashier: "Ventas POS, historial, caja y consulta de inventario.",
  seller: "Solo ventas en POS y consulta de su historial.",
  inventory_manager: "Gestión completa de productos y movimientos de stock.",
};
