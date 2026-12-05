import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type {
  AppContext,
  Branch,
  Business,
  CashSession,
  ExchangeRate,
  Warehouse,
} from "@/types/domain";

export async function getAppContext(): Promise<AppContext> {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const cookieStore = await cookies();
  const selectedBusinessId = cookieStore.get("tcp_business_id")?.value;
  const selectedBranchId = cookieStore.get("tcp_branch_id")?.value;

  const { data: profile } = await supabase
    .from("users_profile")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  const { data: businessesRaw } = await supabase
    .from("businesses")
    .select("*")
    .eq("is_active", true)
    .order("created_at", { ascending: true });

  const businesses = (businessesRaw ?? []) as Business[];
  if (businesses.length === 0) {
    redirect("/onboarding");
  }

  const business =
    businesses.find((b) => b.id === selectedBusinessId) ??
    businesses.find((b) => b.id === profile?.default_business_id) ??
    businesses[0];

  const { data: branchesRaw } = await supabase
    .from("branches")
    .select("*")
    .eq("business_id", business.id)
    .eq("is_active", true)
    .order("is_main", { ascending: false })
    .order("created_at", { ascending: true });

  const branches = (branchesRaw ?? []) as Branch[];
  const branch =
    branches.find((b) => b.id === selectedBranchId) ??
    branches.find((b) => b.id === profile?.default_branch_id) ??
    branches[0];

  if (!branch) {
    redirect("/onboarding");
  }

  const [
    warehouseRes,
    rateRes,
    sessionRes,
    employeeRes,
    notifRes,
    configRes,
  ] = await Promise.all([
    supabase
      .from("warehouses")
      .select("*")
      .eq("branch_id", branch.id)
      .order("is_default", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("exchange_rates")
      .select("*")
      .eq("business_id", business.id)
      .eq("is_active", true)
      .order("effective_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("cash_sessions")
      .select("*")
      .eq("business_id", business.id)
      .eq("branch_id", branch.id)
      .eq("status", "open")
      .order("opened_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("employees")
      .select("id, full_name, role_id, custom_permissions_json, roles(code, name, role_permissions(permissions(code)))")
      .eq("business_id", business.id)
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle(),
    supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("business_id", business.id)
      .eq("is_read", false),
    supabase
      .from("configurations")
      .select("value_json")
      .eq("business_id", business.id)
      .eq("key", "receipt")
      .maybeSingle(),
  ]);

  const warehouse = (warehouseRes.data as Warehouse | null) ?? {
    id: "",
    business_id: business.id,
    branch_id: branch.id,
    name: "Almacén Principal",
    is_default: true,
  };

  const exchangeRate = (rateRes.data as ExchangeRate | null) ?? {
    id: "",
    business_id: business.id,
    base_currency: "USD",
    quote_currency: "VES",
    source: "bcv_official",
    rate: 50,
    effective_at: new Date().toISOString(),
    is_active: true,
    notes: null,
  };

  const isOwner = business.owner_user_id === user.id;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const empData = employeeRes.data as any;
  const roleObj = empData?.roles;
  const roleCode = isOwner ? "superadmin" : (roleObj?.code ?? "cashier");
  const roleName = isOwner ? "Superadministrador" : (roleObj?.name ?? "Operador");

  const rolePerms: string[] = Array.isArray(roleObj?.role_permissions)
    ? roleObj.role_permissions
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .map((rp: any) => rp?.permissions?.code)
        .filter(Boolean)
    : [];

  const customPerms: string[] = Array.isArray(empData?.custom_permissions_json)
    ? empData.custom_permissions_json
    : [];

  const permissions = Array.from(new Set([...rolePerms, ...customPerms]));
  const receiptConfig = (configRes.data?.value_json ?? {}) as {
    fiscalDisclaimer?: string;
  };

  return {
    user: {
      id: user.id,
      email: user.email ?? "",
      fullName:
        profile?.full_name ||
        empData?.full_name ||
        user.user_metadata?.full_name ||
        user.email?.split("@")[0] ||
        "Usuario",
    },
    business: {
      ...business,
      branding_json: business.branding_json ?? { primaryColor: "#EA580C" },
    },
    businesses,
    branch,
    branches,
    warehouse,
    exchangeRate: {
      ...exchangeRate,
      rate: Number(exchangeRate.rate),
    },
    openCashSession: (sessionRes.data as CashSession | null) ?? null,
    roleCode,
    roleName,
    permissions,
    unreadNotifications: notifRes.count ?? 0,
    receiptDisclaimer:
      receiptConfig.fiscalDisclaimer ||
      "COMPROBANTE DE CONTROL INTERNO — NO VÁLIDO COMO FACTURA FISCAL",
  };
}
