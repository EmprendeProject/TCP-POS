"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { AgentExecutionContext } from "@/features/agent/keys";
import type { UiAction } from "@/features/agent/tools";
import { getAppContext } from "@/lib/context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  isGeminiConfigured,
  runBusinessAiAgent,
  type AiChatTurn,
  type ExecutedAiAction,
} from "./gemini";
import { buildBusinessAiSnapshot } from "./snapshot";

const askSchema = z.object({
  question: z.string().trim().min(2, "Escribe una instrucción o pregunta.").max(1200),
  currentPath: z.string().max(120).optional(),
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

export type AskAiResult = {
  answer?: string;
  actions?: ExecutedAiAction[];
  uiActions?: UiAction[];
  mutated?: boolean;
  error?: string;
};

export async function askAiAction(input: {
  question: string;
  currentPath?: string;
  history?: AiChatTurn[];
}): Promise<AskAiResult> {
  const parsed = askSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message ?? "Solicitud inválida." };

  if (!isGeminiConfigured()) {
    return { error: "Falta configurar GEMINI_API_KEY en el servidor (.env.local o Vercel)." };
  }

  const ctx = await getAppContext();
  const isAdmin = ctx.isOwner || ctx.roleCode === "superadmin" || ctx.roleCode === "admin";
  if (!isAdmin) {
    return { error: "TCP AI solo está disponible para administradores del negocio." };
  }

  try {
    const supabase = await createServerSupabaseClient();
    const snapshot = await buildBusinessAiSnapshot(ctx);

    const agentCtx: AgentExecutionContext = {
      mode: "session",
      sourceLabel: "TCP AI",
      db: supabase,
      userId: ctx.userId,
      businessId: ctx.businessId,
      businessName: ctx.businessName,
      businessSlug: ctx.businessSlug,
      businessPhone: ctx.businessPhone,
      branchId: ctx.branchId,
      branchName: ctx.branchName,
      warehouseId: ctx.warehouseId,
      rate: ctx.rate,
      openSession: ctx.openSession,
    };

    const { answer, modelUsed, actions, uiActions, mutated } = await runBusinessAiAgent({
      question: parsed.data.question,
      history: parsed.data.history,
      currentPath: parsed.data.currentPath,
      snapshot,
      agentCtx,
    });

    await supabase.from("audit_logs").insert({
      business_id: ctx.businessId,
      branch_id: ctx.branchId,
      actor_user_id: ctx.userId,
      action: "tcp_ai_query",
      entity_table: "ai_queries",
      new_data_json: {
        model: modelUsed,
        question_preview: parsed.data.question.slice(0, 140),
        tools_executed: actions.map((a) => ({ tool: a.tool, ok: a.ok, summary: a.summary })),
      },
    });

    if (mutated) {
      revalidatePath("/", "layout");
    }

    return { answer, actions, uiActions, mutated };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "No se pudo consultar TCP AI." };
  }
}
