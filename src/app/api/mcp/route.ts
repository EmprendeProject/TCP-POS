import { NextResponse, type NextRequest } from "next/server";
import { authenticateAgentRequest, type AgentExecutionContext } from "@/features/agent/keys";
import { executeAgentTool, getExternalToolSpecs, type JsonSchemaProp } from "@/features/agent/tools";

const MCP_PROTOCOL_VERSION = "2025-03-26";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-API-Key, Mcp-Session-Id, Mcp-Protocol-Version",
};

type JsonRpcRequest = {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
};

const EXTERNAL_TOOLS = getExternalToolSpecs();
const EXTERNAL_TOOL_SET = new Set(EXTERNAL_TOOLS.map((t) => t.name));

function toJsonSchema(prop: JsonSchemaProp): Record<string, unknown> {
  const out: Record<string, unknown> = {
    type: prop.type,
    description: prop.description,
  };
  if (prop.enum) out.enum = prop.enum;
  if (prop.items) out.items = toJsonSchema(prop.items);
  if (prop.properties) {
    out.properties = Object.fromEntries(
      Object.entries(prop.properties).map(([k, v]) => [k, toJsonSchema(v)])
    );
  }
  if (prop.required && prop.required.length > 0) out.required = prop.required;
  return out;
}

function rpcResult(id: string | number | null, result: unknown) {
  return { jsonrpc: "2.0", id, result };
}

function rpcError(id: string | number | null, code: number, message: string) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

async function handleRpcMessage(msg: JsonRpcRequest, ctx: AgentExecutionContext): Promise<unknown | null> {
  const id = msg.id !== undefined ? msg.id : null;
  const isNotification = msg.id === undefined;

  if (msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return isNotification ? null : rpcError(id, -32600, "Solicitud JSON-RPC 2.0 inválida.");
  }

  switch (msg.method) {
    case "initialize": {
      const requestedVersion =
        typeof msg.params?.protocolVersion === "string" ? msg.params.protocolVersion : MCP_PROTOCOL_VERSION;
      return rpcResult(id, {
        protocolVersion: requestedVersion || MCP_PROTOCOL_VERSION,
        capabilities: {
          tools: { listChanged: false },
        },
        serverInfo: {
          name: "tcp-pos-mcp",
          version: "1.0.0",
        },
        instructions: `Servidor MCP de TCP POS conectado al negocio "${ctx.businessName}". Puedes consultar y operar inventario, combos, stock, tasa BCV/USDT, ventas, caja, catálogo y pedidos.`,
      });
    }

    case "notifications/initialized":
    case "notifications/cancelled":
      return null;

    case "ping":
      return rpcResult(id, {});

    case "tools/list":
      return rpcResult(id, {
        tools: EXTERNAL_TOOLS.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: {
            type: "object",
            properties: Object.fromEntries(
              Object.entries(t.parameters.properties).map(([k, v]) => [k, toJsonSchema(v)])
            ),
            ...(t.parameters.required && t.parameters.required.length > 0 ? { required: t.parameters.required } : {}),
          },
        })),
      });

    case "tools/call": {
      const params = msg.params ?? {};
      const toolName = typeof params.name === "string" ? params.name : "";
      const toolArgs =
        params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments)
          ? (params.arguments as Record<string, unknown>)
          : {};

      if (!EXTERNAL_TOOL_SET.has(toolName)) {
        return rpcError(id, -32602, `Herramienta desconocida: ${toolName}`);
      }

      const res = await executeAgentTool(toolName, toolArgs, ctx);
      const payload = res.ok
        ? { ok: true, summary: res.summary, data: res.data ?? {} }
        : { ok: false, summary: res.summary, error: res.error ?? "Error ejecutando la herramienta." };

      return rpcResult(id, {
        content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
        isError: !res.ok,
      });
    }

    default:
      return isNotification ? null : rpcError(id, -32601, `Método no soportado: ${msg.method}`);
  }
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET() {
  return NextResponse.json(
    {
      name: "tcp-pos-mcp",
      protocol: "MCP Streamable HTTP (JSON-RPC 2.0)",
      usage: "Envía solicitudes POST JSON-RPC 2.0 con Authorization: Bearer tcp_...",
      toolsCount: EXTERNAL_TOOLS.length,
    },
    { status: 200, headers: CORS_HEADERS }
  );
}

export async function DELETE() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(request: NextRequest) {
  const auth = await authenticateAgentRequest(request);
  if (!auth.ok) {
    return NextResponse.json(rpcError(null, -32001, auth.error), {
      status: auth.status,
      headers: CORS_HEADERS,
    });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(rpcError(null, -32700, "JSON inválido."), {
      status: 400,
      headers: CORS_HEADERS,
    });
  }

  if (Array.isArray(body)) {
    const responses = (
      await Promise.all(body.map((item) => handleRpcMessage(item as JsonRpcRequest, auth.ctx)))
    ).filter((r) => r !== null);
    if (responses.length === 0) {
      return new NextResponse(null, { status: 202, headers: CORS_HEADERS });
    }
    return NextResponse.json(responses, { headers: CORS_HEADERS });
  }

  const single = await handleRpcMessage(body as JsonRpcRequest, auth.ctx);
  if (single === null) {
    return new NextResponse(null, { status: 202, headers: CORS_HEADERS });
  }
  return NextResponse.json(single, { headers: CORS_HEADERS });
}
