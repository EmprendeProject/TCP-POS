"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const authSchema = z.object({
  email: z.string().email("Correo electrónico inválido"),
  password: z.string().min(6, "La contraseña debe tener al menos 6 caracteres"),
  fullName: z.string().min(2).optional(),
});

export async function signInAction(formData: {
  email: string;
  password: string;
}) {
  const parsed = authSchema.safeParse(formData);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message ?? "Datos inválidos" };
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase.auth.signInWithPassword({
      email: parsed.data.email.trim().toLowerCase(),
      password: parsed.data.password,
    });
    if (error) {
      return { error: error.message };
    }
    revalidatePath("/", "layout");
    return { success: true };
  } catch (err) {
    return {
      error:
        err instanceof Error ? err.message : "Error de conexión con Supabase",
    };
  }
}

export async function signUpAction(formData: {
  email: string;
  password: string;
  fullName: string;
}) {
  const parsed = authSchema.safeParse(formData);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message ?? "Datos inválidos" };
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase.auth.signUp({
      email: parsed.data.email.trim().toLowerCase(),
      password: parsed.data.password,
      options: {
        data: {
          full_name: formData.fullName.trim(),
        },
      },
    });
    if (error) {
      return { error: error.message };
    }
    return {
      success: true,
      needsEmailConfirmation: !data.session,
    };
  } catch (err) {
    return {
      error:
        err instanceof Error ? err.message : "Error de conexión con Supabase",
    };
  }
}

export async function signOutAction() {
  const supabase = await createServerSupabaseClient();
  await supabase.auth.signOut();
  const cookieStore = await cookies();
  cookieStore.delete("tcp_business_id");
  cookieStore.delete("tcp_branch_id");
  redirect("/login");
}

export async function switchBranchAction(branchId: string) {
  const cookieStore = await cookies();
  cookieStore.set("tcp_branch_id", branchId, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  revalidatePath("/", "layout");
}

const onboardingSchema = z.object({
  businessName: z.string().min(2, "Ingresa el nombre del negocio"),
  branchName: z.string().min(2, "Ingresa el nombre de la sucursal"),
  taxId: z.string().optional(),
  ownerFullName: z.string().min(2, "Ingresa tu nombre completo"),
  initialBcvRate: z.coerce.number().positive("La tasa BCV debe ser mayor a 0"),
  primaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  loadDemoData: z.boolean().default(false),
});

export async function bootstrapBusinessAction(
  input: z.infer<typeof onboardingSchema>
) {
  const parsed = onboardingSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message ?? "Datos inválidos" };
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("bootstrap_business", {
    p_business_name: parsed.data.businessName,
    p_branch_name: parsed.data.branchName,
    p_tax_id: parsed.data.taxId || null,
    p_initial_bcv_rate: parsed.data.initialBcvRate,
    p_primary_color: parsed.data.primaryColor,
    p_owner_full_name: parsed.data.ownerFullName,
  });

  if (error) {
    return { error: error.message };
  }

  const result = data as {
    business_id: string;
    branch_id: string;
    warehouse_id: string;
  };

  if (parsed.data.loadDemoData && result?.business_id) {
    const { error: demoError } = await supabase.rpc("load_tcp_demo_data", {
      p_business_id: result.business_id,
      p_branch_id: result.branch_id,
      p_warehouse_id: result.warehouse_id,
    });
    if (demoError) {
      return { error: `Negocio creado, pero falló carga demo: ${demoError.message}` };
    }
  }

  const cookieStore = await cookies();
  cookieStore.set("tcp_business_id", result.business_id, { path: "/", sameSite: "lax" });
  cookieStore.set("tcp_branch_id", result.branch_id, { path: "/", sameSite: "lax" });
  revalidatePath("/", "layout");

  return { success: true, businessId: result.business_id };
}
