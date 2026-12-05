import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getSupabaseConfig } from "@/lib/supabase/config";

interface BcvFetchResult {
  rate: number;
  provider: string;
  fetchedAt: string;
}

async function fetchOfficialBcvFromProviders(): Promise<BcvFetchResult | null> {
  // Provider 1: DolarAPI Venezuela (oficial BCV)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch("https://ve.dolarapi.com/v1/dolares/oficial", {
      signal: controller.signal,
      cache: "no-store",
    });
    clearTimeout(timer);
    if (res.ok) {
      const json = (await res.json()) as {
        promedio?: number;
        precio?: number;
        fechaActualizacion?: string;
      };
      const rate = Number(json.promedio ?? json.precio);
      if (Number.isFinite(rate) && rate > 0) {
        return {
          rate,
          provider: "DolarAPI (BCV Oficial)",
          fetchedAt: json.fechaActualizacion ?? new Date().toISOString(),
        };
      }
    }
  } catch {
    // Fallback to next provider
  }

  // Provider 2: PyDolarVE
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch("https://pydolarve.org/api/v2/dollar?page=bcv", {
      signal: controller.signal,
      cache: "no-store",
    });
    clearTimeout(timer);
    if (res.ok) {
      const json = (await res.json()) as {
        monitors?: { usd?: { price?: number } };
      };
      const rate = Number(json.monitors?.usd?.price);
      if (Number.isFinite(rate) && rate > 0) {
        return {
          rate,
          provider: "PyDolarVE (BCV Oficial)",
          fetchedAt: new Date().toISOString(),
        };
      }
    }
  } catch {
    // No provider reachable
  }

  return null;
}

export async function GET() {
  const result = await fetchOfficialBcvFromProviders();
  if (!result) {
    return NextResponse.json(
      {
        error:
          "No se pudo consultar una fuente automática del BCV en este momento. Puedes ingresar la tasa oficial manualmente.",
      },
      { status: 502 }
    );
  }
  return NextResponse.json(result);
}

export async function POST(request: Request) {
  const { isConfigured } = getSupabaseConfig();
  if (!isConfigured) {
    return NextResponse.json(
      { error: "Supabase no está configurado" },
      { status: 500 }
    );
  }

  const body = (await request.json().catch(() => ({}))) as {
    businessId?: string;
  };
  if (!body.businessId) {
    return NextResponse.json(
      { error: "businessId es requerido" },
      { status: 400 }
    );
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const bcv = await fetchOfficialBcvFromProviders();
  if (!bcv) {
    return NextResponse.json(
      {
        error:
          "No se pudo consultar la tasa BCV automáticamente. Ingresa la tasa manualmente.",
      },
      { status: 502 }
    );
  }

  await supabase
    .from("exchange_rates")
    .update({ is_active: false })
    .eq("business_id", body.businessId)
    .eq("is_active", true);

  const { data: inserted, error } = await supabase
    .from("exchange_rates")
    .insert({
      business_id: body.businessId,
      source: "bcv_auto",
      rate: bcv.rate,
      is_active: true,
      notes: `Sincronización automática vía ${bcv.provider}`,
      created_by: user.id,
    })
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({
    rate: Number(inserted.rate),
    provider: bcv.provider,
    record: inserted,
  });
}
