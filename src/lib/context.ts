import { cache } from "react";
import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type OpenSession = {
  id: string;
  cashRegisterId: string;
  openedAt: string;
  openingUsd: number;
  openingVes: number;
};

export type AppContext = {
  userId: string;
  email: string;
  fullName: string;
  businessId: string;
  businessName: string;
  branchId: string;
  branchName: string;
  warehouseId: string | null;
  rate: number;
  rateUpdatedAt: string | null;
  openSession: OpenSession | null;
};

/**
 * Contexto del usuario autenticado: negocio, sucursal, almacén, tasa y caja abierta.
 * `cache` evita repetir las consultas entre el layout y la página en un mismo request.
 */
export const getAppContext = cache(async (): Promise<AppContext> => {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: profile }, { data: businesses }] = await Promise.all([
    supabase
      .from("users_profile")
      .select("full_name, default_business_id, default_branch_id")
      .eq("id", user.id)
      .maybeSingle(),
    supabase.from("businesses").select("id, name").eq("is_active", true).order("created_at"),
  ]);

  if (!businesses || businesses.length === 0) redirect("/onboarding");

  const business = businesses.find((b) => b.id === profile?.default_business_id) ?? businesses[0];

  const { data: branches } = await supabase
    .from("branches")
    .select("id, name")
    .eq("business_id", business.id)
    .eq("is_active", true)
    .order("is_main", { ascending: false })
    .order("created_at");

  const branch = branches?.find((b) => b.id === profile?.default_branch_id) ?? branches?.[0];
  if (!branch) {
    throw new Error("Tu negocio no tiene sucursales activas.");
  }

  const [{ data: warehouse }, { data: rate }, { data: session }] = await Promise.all([
    supabase
      .from("warehouses")
      .select("id")
      .eq("branch_id", branch.id)
      .eq("is_active", true)
      .order("is_default", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("exchange_rates")
      .select("rate, effective_at")
      .eq("business_id", business.id)
      .eq("is_active", true)
      .order("effective_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("cash_sessions")
      .select("id, cash_register_id, opened_at, opening_usd, opening_ves")
      .eq("business_id", business.id)
      .eq("branch_id", branch.id)
      .eq("status", "open")
      .order("opened_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  return {
    userId: user.id,
    email: user.email ?? "",
    fullName:
      profile?.full_name || (user.user_metadata?.full_name as string | undefined) || user.email?.split("@")[0] || "Usuario",
    businessId: business.id,
    businessName: business.name,
    branchId: branch.id,
    branchName: branch.name,
    warehouseId: warehouse?.id ?? null,
    rate: Number(rate?.rate ?? 0),
    rateUpdatedAt: rate?.effective_at ?? null,
    openSession: session
      ? {
          id: session.id,
          cashRegisterId: session.cash_register_id,
          openedAt: session.opened_at,
          openingUsd: Number(session.opening_usd),
          openingVes: Number(session.opening_ves),
        }
      : null,
  };
});

export function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? fullName;
}
