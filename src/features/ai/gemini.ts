import type { BusinessAiSnapshot } from "./snapshot";

export type AiChatTurn = {
  role: "user" | "assistant";
  content: string;
};

const PRIMARY_MODEL = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
const FALLBACK_MODELS = ["gemini-3.5-flash-lite", "gemini-2.5-flash"];

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

function buildSystemInstruction(snapshot: BusinessAiSnapshot): string {
  return [
    `Eres TCP AI, el asistente gerencial de "${snapshot.business.name}" dentro de TCP POS (Venezuela).`,
    "REGLAS:",
    "1. Responde siempre en español claro, directo, ejecutivo y accionable.",
    "2. Basa TODAS las cifras exclusivamente en los datos reales del JSON de abajo. Nunca inventes ventas, stock ni costos.",
    "3. Si un indicador está en 0 o aún no hay suficientes ventas, dilo con transparencia y sugiere el próximo paso práctico.",
    "4. Al mencionar dinero, muestra USD ($) y cuando ayude agrega su equivalente en Bolívares (Bs) usando la tasa activa.",
    "5. Eres de solo lectura: nunca digas que ya modificaste stock, precios o caja; recomienda la acción para que el administrador la ejecute.",
    "6. Mantén tus respuestas concisas, bien estructuradas con viñetas cortas y fáciles de leer en celular o PC.",
    "",
    "=== DATOS EN VIVO DEL NEGOCIO ===",
    JSON.stringify(snapshot),
  ].join("\n");
}

async function callGeminiModel(params: {
  apiKey: string;
  model: string;
  systemInstruction: string;
  contents: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }>;
}): Promise<{ ok: true; text: string } | { ok: false; status: number; message: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(params.model)}:generateContent`,
      {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": params.apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: params.systemInstruction }] },
          contents: params.contents,
          generationConfig: {
            temperature: 0.25,
            maxOutputTokens: 1200,
          },
        }),
      }
    );

    const json = (await res.json().catch(() => ({}))) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      error?: { message?: string };
    };

    if (!res.ok) {
      return { ok: false, status: res.status, message: json.error?.message ?? `Error HTTP ${res.status}` };
    }

    const text = (json.candidates?.[0]?.content?.parts ?? [])
      .map((p) => p.text ?? "")
      .join("")
      .trim();

    if (!text) {
      return { ok: false, status: 502, message: "El modelo no devolvió respuesta." };
    }
    return { ok: true, text };
  } catch (err) {
    const message = err instanceof Error && err.name === "AbortError" ? "La consulta tardó demasiado." : "No se pudo conectar con Gemini.";
    return { ok: false, status: 504, message };
  } finally {
    clearTimeout(timer);
  }
}

export async function askBusinessAi(params: {
  question: string;
  history?: AiChatTurn[];
  snapshot: BusinessAiSnapshot;
}): Promise<{ answer: string; modelUsed: string }> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY no está configurada en el servidor (.env.local / Vercel).");
  }

  const systemInstruction = buildSystemInstruction(params.snapshot);
  const contents: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }> = [
    ...(params.history ?? []).slice(-8).map((turn) => ({
      role: (turn.role === "assistant" ? "model" : "user") as "user" | "model",
      parts: [{ text: turn.content }],
    })),
    { role: "user", parts: [{ text: params.question }] },
  ];

  const modelsToTry = [PRIMARY_MODEL, ...FALLBACK_MODELS.filter((m) => m !== PRIMARY_MODEL)];
  let lastError = "No se pudo consultar TCP AI en este momento.";

  for (const model of modelsToTry) {
    const result = await callGeminiModel({ apiKey, model, systemInstruction, contents });
    if (result.ok) {
      return { answer: result.text, modelUsed: model };
    }
    lastError = result.message;
    // Solo reintentar con fallback en sobrecarga, rate limit o modelo no disponible.
    if (![404, 429, 500, 502, 503, 504].includes(result.status)) {
      break;
    }
  }

  throw new Error(lastError);
}
