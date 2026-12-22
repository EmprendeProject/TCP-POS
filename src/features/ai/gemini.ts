import {
  executeAgentTool,
  getWebToolSpecs,
  type AgentToolSpec,
  type JsonSchemaProp,
  type UiAction,
} from "@/features/agent/tools";
import type { AgentExecutionContext } from "@/features/agent/keys";
import type { BusinessAiSnapshot } from "./snapshot";

export type AiChatTurn = {
  role: "user" | "assistant";
  content: string;
};

export type ExecutedAiAction = {
  tool: string;
  label: string;
  summary: string;
  ok: boolean;
  mutated?: boolean;
};

const PRIMARY_MODEL = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
const FALLBACK_MODELS = ["gemini-2.5-flash-lite", "gemini-2.5-flash"];
const MAX_TOOL_ROUNDS = 6;

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

type GeminiSchema = {
  type: "OBJECT" | "STRING" | "NUMBER" | "INTEGER" | "BOOLEAN" | "ARRAY";
  description?: string;
  enum?: string[];
  items?: GeminiSchema;
  properties?: Record<string, GeminiSchema>;
  required?: string[];
};

const TYPE_MAP: Record<JsonSchemaProp["type"], GeminiSchema["type"]> = {
  string: "STRING",
  number: "NUMBER",
  integer: "INTEGER",
  boolean: "BOOLEAN",
  array: "ARRAY",
  object: "OBJECT",
};

function toGeminiSchema(prop: JsonSchemaProp): GeminiSchema {
  const out: GeminiSchema = {
    type: TYPE_MAP[prop.type],
    description: prop.description,
  };
  if (prop.enum) out.enum = prop.enum;
  if (prop.items) out.items = toGeminiSchema(prop.items);
  if (prop.properties) {
    out.properties = Object.fromEntries(
      Object.entries(prop.properties).map(([k, v]) => [k, toGeminiSchema(v)])
    );
  }
  if (prop.required && prop.required.length > 0) out.required = prop.required;
  return out;
}

function buildFunctionDeclarations(specs: AgentToolSpec[]) {
  return specs.map((spec) => {
    const propEntries = Object.entries(spec.parameters.properties);
    const decl: Record<string, unknown> = {
      name: spec.name,
      description: spec.description,
    };
    if (propEntries.length > 0) {
      decl.parameters = {
        type: "OBJECT",
        properties: Object.fromEntries(propEntries.map(([k, v]) => [k, toGeminiSchema(v)])),
        ...(spec.parameters.required && spec.parameters.required.length > 0
          ? { required: spec.parameters.required }
          : {}),
      };
    }
    return decl;
  });
}

function buildSystemInstruction(snapshot: BusinessAiSnapshot, currentPath?: string): string {
  return [
    `Eres TCP AI, el asistente operativo y gerencial de "${snapshot.business.name}" dentro de TCP POS (Venezuela).`,
    currentPath ? `El administrador se encuentra actualmente en la pantalla: ${currentPath}.` : "",
    "CAPACIDADES Y REGLAS:",
    "1. Responde siempre en español claro, directo, práctico y conciso (fácil de leer en celular o PC).",
    "2. TIENES HERRAMIENTAS REALES para operar el POS directamente sin pedir confirmación previa cuando el usuario te pida una acción clara (crear/editar productos, armar combos, ajustar stock, actualizar tasa BCV/USDT/manual, registrar ventas, abrir/cerrar caja, gestionar pedidos del catálogo, activar el catálogo, navegar a pantallas o cargar el carrito en Vender).",
    "3. Si te falta un dato obligatorio e imposible de deducir (por ejemplo, el precio de un producto nuevo o cuánto efectivo contó para cerrar caja), pregunta breve y puntualmente antes de ejecutar.",
    "4. Antes de armar un combo o editar un producto cuyo nombre pueda ser aproximado, puedes llamar primero a search_products para confirmar los nombres exactos o pasar el nombre directo si es claro.",
    "5. Nunca inventes cifras ni digas que hiciste una acción si la herramienta falló o no la llamaste.",
    "6. Al mencionar dinero, muestra USD ($) y cuando ayude agrega su equivalente en Bolívares (Bs) usando la tasa activa.",
    "7. Si el usuario pide ayuda sobre cómo usar una función del POS, explícaselo en 2-4 pasos claros y ofrécele hacerlo tú mismo o llevarlo a esa pantalla con navigate_app.",
    "",
    "=== CONTEXTO EN VIVO DEL NEGOCIO ===",
    JSON.stringify(snapshot),
  ]
    .filter(Boolean)
    .join("\n");
}

type GeminiPart = {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  functionCall?: { name: string; args?: Record<string, unknown> };
  functionResponse?: { name: string; response: Record<string, unknown> };
};

type GeminiContent = {
  role: "user" | "model";
  parts: GeminiPart[];
};

async function callGeminiStep(params: {
  apiKey: string;
  model: string;
  systemInstruction: string;
  contents: GeminiContent[];
  functionDeclarations: Record<string, unknown>[];
}): Promise<{ ok: true; content: GeminiContent } | { ok: false; status: number; message: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 28_000);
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
          tools: [{ functionDeclarations: params.functionDeclarations }],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 1400,
          },
        }),
      }
    );

    const json = (await res.json().catch(() => ({}))) as {
      candidates?: Array<{ content?: GeminiContent }>;
      error?: { message?: string };
    };

    if (!res.ok) {
      return { ok: false, status: res.status, message: json.error?.message ?? `Error HTTP ${res.status}` };
    }

    const content = json.candidates?.[0]?.content;
    if (!content || !Array.isArray(content.parts) || content.parts.length === 0) {
      return { ok: false, status: 502, message: "El modelo no devolvió respuesta." };
    }
    return { ok: true, content: { role: "model", parts: content.parts } };
  } catch (err) {
    const message =
      err instanceof Error && err.name === "AbortError"
        ? "La consulta tardó demasiado."
        : "No se pudo conectar con Gemini.";
    return { ok: false, status: 504, message };
  } finally {
    clearTimeout(timer);
  }
}

async function runWithModel(params: {
  apiKey: string;
  model: string;
  systemInstruction: string;
  initialContents: GeminiContent[];
  functionDeclarations: Record<string, unknown>[];
  agentCtx: AgentExecutionContext;
  toolLabelByName: Map<string, string>;
}): Promise<
  | {
      ok: true;
      answer: string;
      actions: ExecutedAiAction[];
      uiActions: UiAction[];
      mutated: boolean;
    }
  | { ok: false; status: number; message: string }
> {
  const contents: GeminiContent[] = [...params.initialContents];
  const actions: ExecutedAiAction[] = [];
  const uiActions: UiAction[] = [];
  let mutated = false;

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const step = await callGeminiStep({
      apiKey: params.apiKey,
      model: params.model,
      systemInstruction: params.systemInstruction,
      contents,
      functionDeclarations: params.functionDeclarations,
    });
    if (!step.ok) return step;

    const modelContent = step.content;
    const calls = modelContent.parts.filter(
      (p): p is GeminiPart & { functionCall: { name: string; args?: Record<string, unknown> } } =>
        Boolean(p.functionCall?.name)
    );

    if (calls.length === 0) {
      const answer = modelContent.parts
        .filter((p) => !p.thought && typeof p.text === "string")
        .map((p) => p.text ?? "")
        .join("")
        .trim();
      return {
        ok: true,
        answer:
          answer ||
          (actions.length > 0
            ? `Listo: ${actions.map((a) => a.summary).join(" · ")}.`
            : "Listo."),
        actions,
        uiActions,
        mutated,
      };
    }

    // Preservamos el turno exacto del modelo (incluyendo thoughtSignature si aplica).
    contents.push(modelContent);

    const responseParts: GeminiPart[] = [];
    for (const part of calls) {
      const toolName = part.functionCall.name;
      const toolArgs = part.functionCall.args ?? {};
      const res = await executeAgentTool(toolName, toolArgs, params.agentCtx);

      actions.push({
        tool: toolName,
        label: params.toolLabelByName.get(toolName) ?? toolName,
        summary: res.summary,
        ok: res.ok,
        mutated: res.mutated,
      });
      if (res.mutated) mutated = true;
      if (res.uiAction) uiActions.push(res.uiAction);

      responseParts.push({
        functionResponse: {
          name: toolName,
          response: res.ok
            ? { ok: true, summary: res.summary, data: res.data ?? {} }
            : { ok: false, summary: res.summary, error: res.error ?? "Error ejecutando acción." },
        },
      });
    }

    contents.push({ role: "user", parts: responseParts });
  }

  return {
    ok: true,
    answer:
      actions.length > 0
        ? `Ejecuté las acciones solicitadas: ${actions.map((a) => a.summary).join(" · ")}.`
        : "No pude completar todos los pasos. Intenta pedir una acción a la vez.",
    actions,
    uiActions,
    mutated,
  };
}

export async function runBusinessAiAgent(params: {
  question: string;
  history?: AiChatTurn[];
  currentPath?: string;
  snapshot: BusinessAiSnapshot;
  agentCtx: AgentExecutionContext;
}): Promise<{
  answer: string;
  modelUsed: string;
  actions: ExecutedAiAction[];
  uiActions: UiAction[];
  mutated: boolean;
}> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY no está configurada en el servidor (.env.local / Vercel).");
  }

  const specs = getWebToolSpecs();
  const functionDeclarations = buildFunctionDeclarations(specs);
  const toolLabelByName = new Map(specs.map((s) => [s.name, s.label]));
  const systemInstruction = buildSystemInstruction(params.snapshot, params.currentPath);

  const initialContents: GeminiContent[] = [
    ...(params.history ?? []).slice(-8).map((turn) => ({
      role: (turn.role === "assistant" ? "model" : "user") as "user" | "model",
      parts: [{ text: turn.content }],
    })),
    { role: "user", parts: [{ text: params.question }] },
  ];

  const modelsToTry = [PRIMARY_MODEL, ...FALLBACK_MODELS.filter((m) => m !== PRIMARY_MODEL)];
  let lastError = "No se pudo consultar TCP AI en este momento.";

  for (const model of modelsToTry) {
    const result = await runWithModel({
      apiKey,
      model,
      systemInstruction,
      initialContents,
      functionDeclarations,
      agentCtx: params.agentCtx,
      toolLabelByName,
    });
    if (result.ok) {
      return {
        answer: result.answer,
        modelUsed: model,
        actions: result.actions,
        uiActions: result.uiActions,
        mutated: result.mutated,
      };
    }
    lastError = result.message;
    if (![404, 429, 500, 502, 503, 504].includes(result.status)) {
      break;
    }
  }

  throw new Error(lastError);
}
