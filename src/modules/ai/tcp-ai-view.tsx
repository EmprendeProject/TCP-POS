"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import {
  Sparkles,
  Send,
  RotateCcw,
  ShieldCheck,
  Boxes,
  TrendingUp,
  Calculator,
  AlertTriangle,
  Copy,
  Check,
  Bot,
  User,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatRate } from "@/lib/currency";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  model?: string;
  timestamp: string;
}

const QUICK_PROMPTS = [
  {
    label: "¿Qué debería comprar?",
    prompt:
      "Analiza mi inventario actual, consumos de los últimos 30 días y alertas de stock bajo. Dime exactamente qué insumos debería comprar primero, en qué cantidad (unidad de compra) y cuál sería el presupuesto aproximado en USD y Bolívares.",
    icon: Boxes,
  },
  {
    label: "Combo más rentable",
    prompt:
      "¿Cuál es mi producto o combo más rentable y cuál tiene el margen más bajo? Dame recomendaciones concretas para mejorar la rentabilidad de mi carta.",
    icon: TrendingUp,
  },
  {
    label: "Ganancia semanal",
    prompt:
      "¿Cuánto vendí y cuánto gané realmente esta semana y hoy? Incluye ticket promedio, margen bruto y desempeño por canal.",
    icon: Sparkles,
  },
  {
    label: "Punto de equilibrio",
    prompt:
      "¿Cuál es mi punto de equilibrio mensual estimado con mis gastos actuales y cuánto debo vender al día para superarlo?",
    icon: Calculator,
  },
  {
    label: "Simular +10% precios",
    prompt:
      "Simula qué pasaría con mis ingresos y ganancia bruta si aumento mis precios un 10% manteniendo el volumen actual, y calcula cuánto volumen podría perder antes de ganar menos.",
    icon: TrendingUp,
  },
  {
    label: "Análisis de gastos",
    prompt:
      "Analiza mis gastos de los últimos 30 días frente al período anterior. ¿En qué categorías estoy gastando más y dónde hay oportunidades de ahorro?",
    icon: AlertTriangle,
  },
  {
    label: "Mejor día y canal",
    prompt:
      "¿Qué día de la semana vendo más y qué canal de venta (local, delivery, WhatsApp, Yummy) me deja mejor margen neto después de comisiones?",
    icon: Sparkles,
  },
  {
    label: "Diagnóstico ejecutivo",
    prompt:
      "Dame un diagnóstico ejecutivo completo de mi negocio hoy: 3 fortalezas, 3 riesgos urgentes (inventario, márgenes o caja) y un plan de acción priorizado para esta semana.",
    icon: Bot,
  },
];

function FormattedText({ text }: { text: string }) {
  const lines = text.split("\n");
  return (
    <div className="space-y-2 text-sm leading-relaxed">
      {lines.map((raw, idx) => {
        const line = raw.trimEnd();
        if (!line.trim()) return <div key={idx} className="h-1" />;

        if (line.startsWith("### ")) {
          return (
            <h4 key={idx} className="font-semibold text-sm pt-1 text-[var(--foreground)]">
              {renderInline(line.slice(4))}
            </h4>
          );
        }
        if (line.startsWith("## ")) {
          return (
            <h3 key={idx} className="font-bold text-base pt-2 text-[var(--foreground)]">
              {renderInline(line.slice(3))}
            </h3>
          );
        }
        if (/^[-*•]\s+/.test(line)) {
          return (
            <div key={idx} className="flex gap-2 pl-1">
              <span className="text-[var(--brand)] font-bold">•</span>
              <span className="flex-1">{renderInline(line.replace(/^[-*•]\s+/, ""))}</span>
            </div>
          );
        }
        if (/^\d+\.\s+/.test(line)) {
          const match = line.match(/^(\d+\.)\s+(.*)$/);
          return (
            <div key={idx} className="flex gap-2 pl-1">
              <span className="font-semibold text-[var(--brand)] tabular-nums">
                {match?.[1]}
              </span>
              <span className="flex-1">{renderInline(match?.[2] ?? line)}</span>
            </div>
          );
        }
        return <p key={idx}>{renderInline(line)}</p>;
      })}
    </div>
  );
}

function renderInline(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={i} className="font-semibold text-[var(--foreground)]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code
          key={i}
          className="rounded bg-[var(--muted)] px-1.5 py-0.5 text-xs font-mono"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={i}>{part}</span>;
  });
}

export function TcpAiView({
  businessName,
  branchName,
  roleName,
  exchangeRate,
  geminiConfigured,
  modelName,
  contextStats,
}: {
  businessName: string;
  branchName: string;
  roleName: string;
  exchangeRate: number;
  geminiConfigured: boolean;
  modelName: string;
  contextStats: {
    productsCount: number;
    lowStockCount: number;
    sales30dCount: number;
    canViewFinance: boolean;
    canViewInventory: boolean;
  };
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  async function sendQuestion(questionText: string) {
    const clean = questionText.trim();
    if (!clean || loading) return;

    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: clean,
      timestamp: new Date().toLocaleTimeString("es-VE", {
        hour: "2-digit",
        minute: "2-digit",
      }),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput("");
    setLoading(true);
    setTimeout(() => endRef.current?.scrollIntoView({ behavior: "smooth" }), 50);

    try {
      const res = await fetch("/api/ai/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: clean,
          history: messages.slice(-8).map((m) => ({
            role: m.role,
            content: m.content,
          })),
        }),
      });

      const json = (await res.json()) as {
        answer?: string;
        model?: string;
        error?: string;
      };

      if (!res.ok || !json.answer) {
        toast.error(json.error || "No se pudo obtener respuesta de TCP AI");
        return;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: json.answer!,
          model: json.model,
          timestamp: new Date().toLocaleTimeString("es-VE", {
            hour: "2-digit",
            minute: "2-digit",
          }),
        },
      ]);
      setTimeout(() => endRef.current?.scrollIntoView({ behavior: "smooth" }), 80);
    } catch {
      toast.error("Error de red al consultar TCP AI");
    } finally {
      setLoading(false);
    }
  }

  function handleCopy(msg: ChatMessage) {
    navigator.clipboard.writeText(msg.content).then(() => {
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId(null), 1800);
    });
  }

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
              <Sparkles className="h-6 w-6 text-[var(--brand)]" />
              TCP AI
            </h1>
            <Badge variant={geminiConfigured ? "success" : "destructive"}>
              {geminiConfigured ? `Gemini activo · ${modelName}` : "API Key no configurada"}
            </Badge>
          </div>
          <p className="text-sm text-[var(--muted-foreground)] mt-0.5">
            Asistente gerencial conectado en tiempo real a los datos autorizados de{" "}
            <strong>{businessName}</strong> ({branchName}).
          </p>
        </div>

        {messages.length > 0 && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setMessages([])}
            disabled={loading}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Nueva conversación
          </Button>
        )}
      </div>

      {/* Live Grounded Context Banner */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--card)] px-4 py-2.5 text-xs">
        <span className="flex items-center gap-1.5 font-medium text-emerald-600 dark:text-emerald-400">
          <ShieldCheck className="h-4 w-4" />
          Datos reales en vivo (RLS · {roleName})
        </span>
        <span className="text-[var(--border)]">|</span>
        <span className="text-[var(--muted-foreground)] tabular-nums">
          Tasa: <strong className="text-[var(--foreground)]">Bs. {formatRate(exchangeRate)}/$</strong>
        </span>
        <span className="text-[var(--border)]">|</span>
        <span className="text-[var(--muted-foreground)] tabular-nums">
          {contextStats.productsCount} productos · {contextStats.sales30dCount} ventas (30d)
        </span>
        {contextStats.canViewInventory && contextStats.lowStockCount > 0 && (
          <>
            <span className="text-[var(--border)]">|</span>
            <Badge variant="warning" className="text-[11px]">
              {contextStats.lowStockCount} insumo(s) en stock bajo
            </Badge>
          </>
        )}
      </div>

      {/* Main Chat Container */}
      <Card className="flex flex-col min-h-[540px] max-h-[72vh] overflow-hidden rounded-3xl">
        <CardContent className="flex-1 overflow-y-auto p-5 space-y-4">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col justify-center py-4 space-y-6">
              <div className="text-center max-w-lg mx-auto space-y-2">
                <div className="mx-auto h-12 w-12 rounded-2xl bg-[color-mix(in_srgb,var(--brand)_14%,transparent)] text-[var(--brand)] flex items-center justify-center">
                  <Sparkles className="h-6 w-6" />
                </div>
                <h2 className="text-lg font-semibold">
                  ¿Qué decisión quieres analizar hoy?
                </h2>
                <p className="text-xs text-[var(--muted-foreground)] leading-relaxed">
                  Consulto únicamente tus ventas, recetas, inventario y finanzas reales de PostgreSQL respetando tu rol. Nunca invento cifras ni ejecuto cambios en inventario o caja sin tu autorización.
                </p>
              </div>

              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {QUICK_PROMPTS.map((q) => {
                  const Icon = q.icon;
                  return (
                    <button
                      key={q.label}
                      type="button"
                      disabled={loading || !geminiConfigured}
                      onClick={() => sendQuestion(q.prompt)}
                      className="text-left rounded-xl border border-[var(--border)] bg-[var(--background)] p-3.5 hover:border-[var(--brand)] transition-all space-y-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Icon className="h-4 w-4 text-[var(--brand)]" />
                      <p className="text-xs font-semibold">{q.label}</p>
                      <p className="text-[11px] text-[var(--muted-foreground)] line-clamp-2">
                        {q.prompt}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <>
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex gap-3 ${
                    m.role === "user" ? "justify-end" : "justify-start"
                  }`}
                >
                  {m.role === "assistant" && (
                    <div className="h-8 w-8 rounded-xl bg-[var(--brand)] text-white flex items-center justify-center shrink-0 mt-0.5">
                      <Bot className="h-4 w-4" />
                    </div>
                  )}

                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-3 ${
                      m.role === "user"
                        ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950"
                        : "border border-[var(--border)] bg-[var(--background)]"
                    }`}
                  >
                    {m.role === "assistant" ? (
                      <FormattedText text={m.content} />
                    ) : (
                      <p className="text-sm whitespace-pre-wrap">{m.content}</p>
                    )}

                    <div className="mt-2 flex items-center justify-between gap-4 text-[10px] opacity-65">
                      <span className="tabular-nums">
                        {m.timestamp}
                        {m.model ? ` · ${m.model}` : ""}
                      </span>
                      {m.role === "assistant" && (
                        <button
                          type="button"
                          onClick={() => handleCopy(m)}
                          className="inline-flex items-center gap-1 hover:opacity-100 cursor-pointer"
                        >
                          {copiedId === m.id ? (
                            <>
                              <Check className="h-3 w-3" /> Copiado
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" /> Copiar
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>

                  {m.role === "user" && (
                    <div className="h-8 w-8 rounded-xl bg-[var(--muted)] flex items-center justify-center shrink-0 mt-0.5">
                      <User className="h-4 w-4" />
                    </div>
                  )}
                </div>
              ))}

              {loading && (
                <div className="flex gap-3">
                  <div className="h-8 w-8 rounded-xl bg-[var(--brand)] text-white flex items-center justify-center shrink-0">
                    <Sparkles className="h-4 w-4 animate-spin" />
                  </div>
                  <div className="rounded-2xl border border-[var(--border)] bg-[var(--background)] px-4 py-3 text-xs text-[var(--muted-foreground)]">
                    Analizando inventario, costos y ventas reales con Gemini...
                  </div>
                </div>
              )}
              <div ref={endRef} />
            </>
          )}
        </CardContent>

        {/* Prompt Input Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendQuestion(input);
          }}
          className="border-t border-[var(--border)] p-3.5 bg-[var(--header-bg)]/60 flex items-center gap-2"
        >
          <input
            type="text"
            disabled={loading || !geminiConfigured}
            placeholder="Pregunta sobre inventario, combos más rentables, punto de equilibrio..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            className="flex-1 h-11 rounded-full border border-[var(--border)] bg-[var(--card)] px-5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--brand)] disabled:opacity-50"
          />
          <Button
            type="submit"
            size="lg"
            disabled={loading || !input.trim() || !geminiConfigured}
          >
            <Send className="h-4 w-4" />
            <span className="hidden sm:inline">Analizar</span>
          </Button>
        </form>
      </Card>

      <p className="text-[11px] text-center text-[var(--muted-foreground)]">
        TCP AI opera en modo solo lectura sobre tus datos reales de Supabase. Ninguna consulta modifica inventario, precios ni movimientos financieros.
      </p>
    </div>
  );
}
