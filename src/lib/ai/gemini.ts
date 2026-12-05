import { GoogleGenAI } from "@google/genai";
import type { BusinessAiSnapshot } from "@/modules/ai/business-snapshot";

const PRIMARY_MODEL = process.env.GEMINI_MODEL?.trim() || "gemini-4-hydrogen";
const FALLBACK_MODEL = "gemini-3.5-flash-lite";

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export function getActiveGeminiModel(): string {
  return PRIMARY_MODEL;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY no está configurada en el servidor (.env.local)."
    );
  }
  return new GoogleGenAI({ apiKey });
}

export interface AiChatTurn {
  role: "user" | "assistant";
  content: string;
}

function buildBusinessSystemInstruction(snapshot: BusinessAiSnapshot): string {
  return [
    `Eres TCP AI, el asistente gerencial y analista de negocio de "${snapshot.business.name}" dentro de TCP POS (Venezuela).`,
    "REGLAS ESTRICTAS:",
    "1. Responde SIEMPRE en español claro, directo, ejecutivo y accionable.",
    "2. Basa TODAS las cifras exclusivamente en el JSON de datos reales proporcionado abajo. NUNCA inventes ventas, stock, costos ni gastos que no estén en los datos.",
    "3. Si un indicador es 0 o no hay historial suficiente todavía (por ejemplo, negocio recién creado sin ventas), indícalo con total transparencia y explica qué registrar para obtener ese análisis.",
    "4. Cuando menciones dinero, presenta siempre USD ($) y cuando sea útil su equivalente en Bolívares (Bs.) usando la tasa activa indicada en los datos.",
    "5. Respeta estrictamente el alcance de permisos del usuario (`accessScope`). Si `canViewFinance` es false, no especules sobre gastos o saldos bancarios y explica que requiere permiso de finanzas. Si `canViewInventory` es false, haz lo mismo con inventario.",
    "6. Eres un asistente de SOLO LECTURA: nunca afirmes haber ejecutado compras, ajustes de stock, cambios de precios ni pagos. Propón recomendaciones claras para que el usuario las ejecute.",
    "7. Para recomendaciones de compra de inventario, considera `stock`, `minStock`, `consumedLast30d`, `estimatedDaysLeft`, `conversionFactor` y `purchaseUnit` (ej. sugerir comprar en kg o paquetes y estimar el desembolso en USD y Bs.).",
    "8. Si `business.isDemo` es true, recuérdalo brevemente como nota cuando presentes diagnósticos.",
    "",
    "=== DATOS REALES AUTORIZADOS DEL NEGOCIO (EN VIVO) ===",
    JSON.stringify(snapshot, null, 2),
  ].join("\n");
}

function isTransientHighDemandError(err: unknown): boolean {
  const msg = String(err instanceof Error ? err.message : err);
  return (
    msg.includes("503") ||
    msg.includes("429") ||
    msg.includes("UNAVAILABLE") ||
    msg.includes("RESOURCE_EXHAUSTED")
  );
}

export async function askTcpBusinessAssistant(params: {
  question: string;
  history?: AiChatTurn[];
  snapshot: BusinessAiSnapshot;
}): Promise<{ answer: string; modelUsed: string }> {
  const ai = getGeminiClient();
  const systemInstruction = buildBusinessSystemInstruction(params.snapshot);

  const contents = [
    ...(params.history ?? []).slice(-8).map((turn) => ({
      role: turn.role === "assistant" ? "model" : "user",
      parts: [{ text: turn.content }],
    })),
    {
      role: "user",
      parts: [{ text: params.question }],
    },
  ];

  async function callModel(model: string) {
    const response = await ai.models.generateContent({
      model,
      contents,
      config: {
        systemInstruction,
        temperature: 0.25,
        maxOutputTokens: 1600,
      },
    });
    const text = response.text?.trim();
    if (!text) {
      throw new Error("El modelo no devolvió contenido textual.");
    }
    return { answer: text, modelUsed: model };
  }

  try {
    return await callModel(PRIMARY_MODEL);
  } catch (err) {
    if (PRIMARY_MODEL !== FALLBACK_MODEL && isTransientHighDemandError(err)) {
      return await callModel(FALLBACK_MODEL);
    }
    throw err;
  }
}

/**
 * Modular entry point prepared for future WhatsApp / Web customer-facing chatbots.
 * Intentionally receives ONLY public catalog & branch data — NEVER internal costs or P&L.
 */
export async function askTcpCustomerChatbot(params: {
  businessName: string;
  exchangeRate: number;
  publicMenu: { name: string; description: string | null; priceUsd: number; type: string }[];
  customerMessage: string;
}): Promise<{ answer: string; modelUsed: string }> {
  const ai = getGeminiClient();
  const systemInstruction = [
    `Eres el asistente de atención al cliente de ${params.businessName}.`,
    "Ayuda al cliente a consultar el menú, precios en USD y Bs., combos disponibles y tomar su pedido.",
    "Responde de forma amable, breve y en español venezolano natural.",
    "No inventes productos ni precios fuera del menú autorizado.",
    `Tasa referencial actual: Bs. ${params.exchangeRate} por $1 USD.`,
    `Menú autorizado: ${JSON.stringify(params.publicMenu)}`,
  ].join("\n");

  const response = await ai.models.generateContent({
    model: FALLBACK_MODEL,
    contents: params.customerMessage,
    config: {
      systemInstruction,
      temperature: 0.4,
      maxOutputTokens: 500,
    },
  });

  return {
    answer: response.text?.trim() || "En este momento no puedo responder, intenta nuevamente.",
    modelUsed: FALLBACK_MODEL,
  };
}
