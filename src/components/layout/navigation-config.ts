import {
  LayoutDashboard,
  ShoppingCart,
  ClipboardList,
  PackageCheck,
  Package,
  Boxes,
  BookOpen,
  ShoppingBag,
  Truck,
  PieChart,
  ArrowLeftRight,
  Landmark,
  ArrowDownLeft,
  ArrowUpRight,
  Users,
  UserCog,
  Building2,
  Megaphone,
  BarChart3,
  Sparkles,
  Zap,
  Plug,
  Settings,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  phase?: number;
}

export interface NavGroup {
  title: string;
  items: NavItem[];
}

export const NAVIGATION_GROUPS: NavGroup[] = [
  {
    title: "GENERAL",
    items: [
      { label: "Inicio", href: "/", icon: LayoutDashboard },
      { label: "Punto de venta", href: "/pos", icon: ShoppingCart },
      { label: "Pedidos", href: "/orders", icon: ClipboardList },
      { label: "Despacho", href: "/kitchen", icon: PackageCheck },
    ],
  },
  {
    title: "ADMINISTRACIÓN",
    items: [
      { label: "Productos y combos", href: "/products", icon: Package },
      { label: "Inventario", href: "/inventory", icon: Boxes },
      { label: "Kits y costos", href: "/recipes", icon: BookOpen },
      { label: "Compras", href: "/purchases", icon: ShoppingBag },
      { label: "Proveedores", href: "/suppliers", icon: Truck },
    ],
  },
  {
    title: "FINANZAS",
    items: [
      { label: "Resumen financiero", href: "/finance", icon: PieChart },
      { label: "Ingresos y gastos", href: "/finance/movements", icon: ArrowLeftRight },
      { label: "Caja y bancos", href: "/finance/accounts", icon: Landmark },
      { label: "Cuentas por cobrar", href: "/finance/receivables", icon: ArrowDownLeft },
      { label: "Cuentas por pagar", href: "/finance/payables", icon: ArrowUpRight },
    ],
  },
  {
    title: "NEGOCIO",
    items: [
      { label: "Clientes", href: "/customers", icon: Users },
      { label: "Trabajadores", href: "/employees", icon: UserCog },
      { label: "Sucursales", href: "/branches", icon: Building2 },
      { label: "Marketing", href: "/marketing", icon: Megaphone },
      { label: "Reportes", href: "/reports", icon: BarChart3 },
    ],
  },
  {
    title: "HERRAMIENTAS",
    items: [
      { label: "TCP AI", href: "/ai", icon: Sparkles },
      { label: "Automatizaciones", href: "/automations", icon: Zap },
      { label: "Integraciones", href: "/integrations", icon: Plug },
      { label: "Configuración", href: "/settings", icon: Settings },
    ],
  },
];

export const MOBILE_NAV_ITEMS: NavItem[] = [
  { label: "Inicio", href: "/", icon: LayoutDashboard },
  { label: "Balance", href: "/finance/movements", icon: ArrowLeftRight },
  { label: "TCP AI", href: "/ai", icon: Sparkles },
  { label: "Deudas", href: "/finance/receivables", icon: ArrowDownLeft },
  { label: "Inventario", href: "/inventory", icon: Boxes },
];
