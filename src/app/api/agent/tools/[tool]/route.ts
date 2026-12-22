import { NextResponse, type NextRequest } from "next/server";
import { authenticateAgentRequest } from "@/features/agent/keys";
import { executeAgentTool, getExternalToolSpecs } from "@/features/agent/tools";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-API-Key",
};

const ALLOWED_TOOL_NAMES = new Set(getExternalToolSpecs().map((t) => t.name));

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ tool: string }> }
) {
  const { tool } = await context.params;
  if (!ALLOWED_TOOL_NAMES.has(tool)) {
    return NextResponse.json(
      { ok: false, error: `Herramienta desconocida: ${tool}` },
      { status: 404, headers: CORS_HEADERS }
    );
  }

  const auth = await authenticateAgentRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status, headers: CORS_HEADERS });
  }

  let body: Record<string, unknown> = {};
  const rawText = await request.text();
  if (rawText.trim()) {
    try {
      const parsed = JSON.parse(rawText);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        body = parsed as Record<string, unknown>;
      }
    } catch {
      return NextResponse.json(
        { ok: false, error: "El cuerpo JSON no es válido." },
        { status: 400, headers: CORS_HEADERS }
      );
    }
  }

  const result = await executeAgentTool(tool, body, auth.ctx);
  return NextResponse.json(
    {
      ok: result.ok,
      summary: result.summary,
      ...(result.data !== undefined ? { data: result.data } : {}),
      ...(result.error ? { error: result.error } : {}),
    },
    { status: result.ok ? 200 : 400, headers: CORS_HEADERS }
  );
}
