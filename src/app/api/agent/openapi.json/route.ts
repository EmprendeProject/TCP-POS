import { NextResponse, type NextRequest } from "next/server";
import { getExternalToolSpecs, type JsonSchemaProp } from "@/features/agent/tools";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-API-Key",
};

function toOpenApiSchema(prop: JsonSchemaProp): Record<string, unknown> {
  const out: Record<string, unknown> = {
    type: prop.type,
    description: prop.description,
  };
  if (prop.enum) out.enum = prop.enum;
  if (prop.items) out.items = toOpenApiSchema(prop.items);
  if (prop.properties) {
    out.properties = Object.fromEntries(
      Object.entries(prop.properties).map(([k, v]) => [k, toOpenApiSchema(v)])
    );
  }
  if (prop.required && prop.required.length > 0) out.required = prop.required;
  return out;
}

function resolveOrigin(request: NextRequest): string {
  const forwardedProto = request.headers.get("x-forwarded-proto");
  const forwardedHost = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (forwardedHost) {
    const proto = forwardedProto || (forwardedHost.startsWith("localhost") ? "http" : "https");
    return `${proto}://${forwardedHost}`;
  }
  return request.nextUrl.origin;
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(request: NextRequest) {
  const origin = resolveOrigin(request);
  const tools = getExternalToolSpecs();

  const paths: Record<string, unknown> = {};
  for (const tool of tools) {
    const properties = Object.fromEntries(
      Object.entries(tool.parameters.properties).map(([k, v]) => [k, toOpenApiSchema(v)])
    );
    const hasProps = Object.keys(properties).length > 0;

    paths[`/api/agent/tools/${tool.name}`] = {
      post: {
        operationId: tool.name,
        summary: tool.label,
        description: tool.description,
        security: [{ bearerAuth: [] }],
        ...(hasProps
          ? {
              requestBody: {
                required: Boolean(tool.parameters.required && tool.parameters.required.length > 0),
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      properties,
                      ...(tool.parameters.required && tool.parameters.required.length > 0
                        ? { required: tool.parameters.required }
                        : {}),
                    },
                  },
                },
              },
            }
          : {}),
        responses: {
          "200": {
            description: "Resultado de la operación en TCP POS",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    ok: { type: "boolean" },
                    summary: { type: "string" },
                    data: { type: "object" },
                    error: { type: "string" },
                  },
                },
              },
            },
          },
          "401": { description: "API Key faltante o inválida" },
        },
      },
    };
  }

  const spec = {
    openapi: "3.1.0",
    info: {
      title: "TCP POS Agent API",
      version: "1.0.0",
      description:
        "API de TCP POS para consultar y operar inventario, combos, stock, tasa BCV/USDT, ventas, caja, catálogo público y pedidos desde agentes de IA como ChatGPT.",
    },
    servers: [{ url: origin }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          description: "API Key personal generada en TCP POS (prefijo tcp_).",
        },
      },
    },
    paths,
  };

  return NextResponse.json(spec, {
    headers: {
      ...CORS_HEADERS,
      "Cache-Control": "no-store",
    },
  });
}
