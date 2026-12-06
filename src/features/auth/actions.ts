"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type AuthResult = { error?: string; message?: string };

function translate(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("invalid login credentials")) return "Correo o contraseña incorrectos.";
  if (m.includes("email not confirmed")) return "Confirma tu correo antes de entrar.";
  if (m.includes("already registered")) return "Ya existe una cuenta con ese correo.";
  if (m.includes("password should be at least")) return "La contraseña debe tener al menos 6 caracteres.";
  if (m.includes("rate limit")) return "Demasiados intentos. Espera un momento e inténtalo de nuevo.";
  return message;
}

const credentials = z.object({
  email: z.string().trim().toLowerCase().email("Ingresa un correo válido."),
  password: z.string().min(6, "La contraseña debe tener al menos 6 caracteres."),
});

export async function signInAction(formData: FormData): Promise<AuthResult> {
  const parsed = credentials.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) return { error: parsed.error.errors[0]?.message };

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return { error: translate(error.message) };

  revalidatePath("/", "layout");
  redirect("/");
}

export async function signUpAction(formData: FormData): Promise<AuthResult> {
  const parsed = credentials
    .extend({ fullName: z.string().trim().min(2, "Ingresa tu nombre.") })
    .safeParse({
      email: formData.get("email"),
      password: formData.get("password"),
      fullName: formData.get("fullName"),
    });
  if (!parsed.success) return { error: parsed.error.errors[0]?.message };

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: { data: { full_name: parsed.data.fullName } },
  });
  if (error) return { error: translate(error.message) };

  if (!data.session) {
    return { message: "Te enviamos un correo para confirmar tu cuenta. Después podrás entrar." };
  }

  revalidatePath("/", "layout");
  redirect("/onboarding");
}

export async function signOutAction() {
  const supabase = await createServerSupabaseClient();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect("/login");
}

const businessSchema = z.object({
  businessName: z.string().trim().min(2, "Ingresa el nombre de tu negocio."),
  fullName: z.string().trim().min(2, "Ingresa tu nombre."),
  rate: z.coerce.number().positive("Ingresa la tasa del día (mayor a cero)."),
});

export async function createBusinessAction(input: {
  businessName: string;
  fullName: string;
  rate: number;
}): Promise<AuthResult> {
  const parsed = businessSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message };

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.rpc("bootstrap_business", {
    p_business_name: parsed.data.businessName,
    p_branch_name: "Principal",
    p_tax_id: null,
    p_initial_bcv_rate: parsed.data.rate,
    p_primary_color: "#CDEB7C",
    p_owner_full_name: parsed.data.fullName,
  });
  if (error) return { error: error.message };

  revalidatePath("/", "layout");
  redirect("/");
}
