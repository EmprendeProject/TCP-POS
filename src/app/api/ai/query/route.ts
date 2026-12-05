import { NextResponse } from "next/server";
import { z } from "zod";
import { getAppContext } from "@/lib/auth/context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { buildBusinessAiSnapshot } from "@/modules/ai/business-snapshot";
import {
  askTcpBusinessAssistant,
  isGeminiConfigured,
} from "@/lib/ai/gemini";

const querySchema = z.object({
  question: z.string().min(2, "Escribe una pregunta").max(1500),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(4000),
      })
    )
    .max(12)
    .optional(),
});

export async function POST(request: Request) {
  if (!isGeminiConfigured()) {
    return NextResponse.json(
      {
        error:
          "GEMINI_API_KEY no está configurada en el servidor (.env.local).",
      },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Cuerpo JSON inválido" }, { status: 400 });
  }

  const parsed = querySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.errors[0]?.message ?? "Pregunta inválida" },
      { status: 400 }
    );
  }

  try {
    const ctx = await getAppContext();
    const canUseAi =
      ["superadmin", "admin", "manager", "accountant"].includes(ctx.roleCode) ||
      ctx.permissions.includes("ai.use");

    if (!canUseAi) {
      return NextResponse.json(
        { error: "Tu rol no tiene permisos habilitados para consultar TCP AI." },
        { status: 403 }
      );
    }

    const snapshot = await buildBusinessAiSnapshot(ctx);
    const { answer, modelUsed } = await askTcpBusinessAssistant({
      question: parsed.data.question,
      history: parsed.data.history,
      snapshot,
    });

    // Audit AI usage (non-blocking)
    const supabase = await createServerSupabaseClient();
    await supabase.from("audit_logs").insert({
      business_id: ctx.business.id,
      branch_id: ctx.branch.id,
      actor_user_id: ctx.user.id,
      action: "tcp_ai_query",
      entity_table: "ai_queries",
      new_data_json: {
        model: modelUsed,
        question_preview: parsed.data.question.slice(0, 140),
        scope: snapshot.accessScope,
      },
    });

    return NextResponse.json({
      answer,
      model: modelUsed,
      generatedAt: snapshot.generatedAt,
    });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Error interno al procesar la consulta con TCP AI";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
