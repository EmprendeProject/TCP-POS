"use server";

import { z } from "zod";
import { getAppContext } from "@/lib/context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { askBusinessAi, isGeminiConfigured, type AiChatTurn } from "./gemini";
import { buildBusinessAiSnapshot } from "./snapshot";

const askSchema = z.object({
  question: z.string().trim().min(2, "Escribe una pregunta.").max(1200),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(4000),
      })
    )
    .max(10)
    .optional(),
});

export async function askAiAction(input: {
  question: string;
  history?: AiChatTurn[];
}): Promise<{ answer?: string; error?: string }> {
  const parsed = askSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message ?? "Pregunta inválida." };

  if (!isGeminiConfigured()) {
    return { error: "Falta configurar GEMINI_API_KEY en el servidor (.env.local o Vercel)." };
  }

  const ctx = await getAppContext();
  const isAdmin = ctx.isOwner || ctx.roleCode === "superadmin" || ctx.roleCode === "admin";
  if (!isAdmin) {
    return { error: "TCP AI solo está disponible para administradores del negocio." };
  }

  try {
    const snapshot = await buildBusinessAiSnapshot(ctx);
    const { answer, modelUsed } = await askBusinessAi({
      question: parsed.data.question,
      history: parsed.data.history,
      snapshot,
    });

    const supabase = await createServerSupabaseClient();
    await supabase.from("audit_logs").insert({
      business_id: ctx.businessId,
      branch_id: ctx.branchId,
      actor_user_id: ctx.userId,
      action: "tcp_ai_query",
      entity_table: "ai_queries",
      new_data_json: { model: modelUsed, question_preview: parsed.data.question.slice(0, 140) },
    });

    return { answer };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "No se pudo consultar TCP AI." };
  }
}
