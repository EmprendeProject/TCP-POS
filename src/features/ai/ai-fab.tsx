"use client";

import { useEffect, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowUp,
  Check,
  Copy,
  KeyRound,
  Plug,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  createAgentApiKeyAction,
  listAgentApiKeysAction,
  revokeAgentApiKeyAction,
} from "@/features/agent/actions";
import type { PublicAgentApiKey } from "@/features/agent/keys";
import { cx } from "@/lib/cx";
import { formatDay, formatTime } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { askAiAction } from "./actions";
import type { AiChatTurn, ExecutedAiAction } from "./gemini";
import styles from "./ai-fab.module.css";

export type AiSheetTab = "chat" | "connect";

type Message = AiChatTurn & {
  id: number;
  isError?: boolean;
  actions?: ExecutedAiAction[];
};

const QUICK_PROMPTS = [
  "¿Cómo van las ventas de hoy y qué debo reponer?",
  "Actualiza la tasa del día al BCV oficial",
  "Muéstrame los pedidos pendientes del catálogo",
  "¿Cómo armo un combo nuevo? Ayúdame paso a paso",
];

function renderInlineBold(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) =>
    part.startsWith("**") && part.endsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong> : part
  );
}

function FormattedAnswer({ text }: { text: string }) {
  const lines = text.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let bullets: string[] = [];

  function flushBullets() {
    if (bullets.length === 0) return;
    blocks.push(
      <ul key={`ul-${blocks.length}`}>
        {bullets.map((item, idx) => (
          <li key={idx}>{renderInlineBold(item)}</li>
        ))}
      </ul>
    );
    bullets = [];
  }

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      flushBullets();
      continue;
    }
    if (/^[-*•]\s+/.test(line)) {
      bullets.push(line.replace(/^[-*•]\s+/, ""));
    } else {
      flushBullets();
      blocks.push(<p key={`p-${blocks.length}`}>{renderInlineBold(line)}</p>);
    }
  }
  flushBullets();

  return <>{blocks}</>;
}

export function AdminAiFab({
  businessName,
  configured,
  isPos = false,
  open: controlledOpen,
  onOpenChange,
  initialTab = "chat",
}: {
  businessName: string;
  configured: boolean;
  isPos?: boolean;
  open?: boolean;
  onOpenChange?: (next: boolean) => void;
  initialTab?: AiSheetTab;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();

  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = (next: boolean) => {
    setInternalOpen(next);
    onOpenChange?.(next);
  };

  const [tab, setTab] = useState<AiSheetTab>(initialTab);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const nextId = useRef(1);
  const endRef = useRef<HTMLDivElement>(null);

  // Estado del panel Conectar ChatGPT / MCP
  const [origin, setOrigin] = useState("");
  const [keys, setKeys] = useState<PublicAgentApiKey[] | null>(null);
  const [apiReady, setApiReady] = useState(true);
  const [keyName, setKeyName] = useState("");
  const [freshToken, setFreshToken] = useState<string | null>(null);
  const [keyError, setKeyError] = useState<string>();
  const [keyBusy, startKeyTransition] = useTransition();
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  useEffect(() => {
    if (open && tab === "chat") {
      endRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, loading, open, tab]);

  useEffect(() => {
    if (!open || tab !== "connect") return;
    let cancelled = false;
    listAgentApiKeysAction().then((res) => {
      if (cancelled) return;
      if (res.error) {
        setKeyError(res.error);
        setKeys([]);
      } else {
        setKeyError(undefined);
        setKeys(res.keys ?? []);
        setApiReady(res.apiReady !== false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, tab]);

  async function copyText(id: string, value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      toast.success(`${label} copiado.`);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 2000);
    } catch {
      toast.error("No se pudo copiar.");
    }
  }

  async function sendQuestion(rawQuestion: string) {
    const question = rawQuestion.trim();
    if (!question || loading) return;

    const history: AiChatTurn[] = messages
      .filter((m) => !m.isError)
      .slice(-8)
      .map(({ role, content }) => ({ role, content }));

    const userMsg: Message = { id: nextId.current++, role: "user", content: question };
    setMessages((cur) => [...cur, userMsg]);
    setInput("");
    setLoading(true);

    try {
      const res = await askAiAction({ question, currentPath: pathname, history });
      if (res.error || !res.answer) {
        setMessages((cur) => [
          ...cur,
          { id: nextId.current++, role: "assistant", content: res.error ?? "No se pudo responder ahora.", isError: true },
        ]);
      } else {
        setMessages((cur) => [
          ...cur,
          { id: nextId.current++, role: "assistant", content: res.answer!, actions: res.actions },
        ]);

        if (res.mutated) {
          router.refresh();
        }

        for (const ui of res.uiActions ?? []) {
          if (ui.type === "load_pos_cart") {
            try {
              window.localStorage.setItem(
                `tcp.ticket.${ui.businessId}`,
                JSON.stringify({
                  lines: ui.lines,
                  discount: ui.discount ?? 0,
                  includeIva: ui.includeIva,
                })
              );
              toast.success("Carrito cargado en Vender.");
              if (ui.navigateToPos) {
                setOpen(false);
                router.push("/vender");
              }
            } catch {
              // ignorar
            }
          } else if (ui.type === "navigate") {
            setOpen(false);
            router.push(ui.path);
          }
        }
      }
    } catch {
      setMessages((cur) => [
        ...cur,
        { id: nextId.current++, role: "assistant", content: "No se pudo conectar con TCP AI. Intenta de nuevo.", isError: true },
      ]);
    } finally {
      setLoading(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void sendQuestion(input);
  }

  function handleCreateKey(e: FormEvent) {
    e.preventDefault();
    const clean = keyName.trim() || "Mi Agente ChatGPT";
    setKeyError(undefined);
    startKeyTransition(async () => {
      const res = await createAgentApiKeyAction({ name: clean });
      if (res.error || !res.rawToken || !res.key) {
        setKeyError(res.error ?? "No se pudo generar la llave.");
        return;
      }
      setFreshToken(res.rawToken);
      setKeyName("");
      setKeys((cur) => [res.key!, ...(cur ?? [])]);
      toast.success("API Key generada. Cópiala y guárdala en un lugar seguro.");
    });
  }

  function handleRevokeKey(id: string, name: string) {
    if (!window.confirm(`¿Revocar la llave “${name}”? El agente externo dejará de tener acceso inmediato.`)) return;
    setKeyError(undefined);
    startKeyTransition(async () => {
      const res = await revokeAgentApiKeyAction(id);
      if (res.error) {
        setKeyError(res.error);
        return;
      }
      setKeys((cur) => (cur ?? []).filter((k) => k.id !== id));
      toast.success("Llave API revocada.");
    });
  }

  const openApiUrl = origin ? `${origin}/api/agent/openapi.json` : "/api/agent/openapi.json";
  const mcpUrl = origin ? `${origin}/api/mcp` : "/api/mcp";

  return (
    <>
      <button
        type="button"
        className={cx(styles.fab, isPos && styles.fabPos)}
        onClick={() => {
          setTab("chat");
          setOpen(true);
        }}
        aria-label="Abrir asistente TCP AI"
      >
        <span className={styles.fabMascot}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/assets/perrito-ia.webp" alt="" width={46} height={46} decoding="async" />
        </span>
        <span>TCP AI</span>
      </button>

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        size="lg"
        headerStart={
          <span className={styles.sheetMascot}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/assets/perrito-ia.webp" alt="" width={48} height={48} decoding="async" />
          </span>
        }
        title="TCP AI"
        description={`${businessName} · Asistente operativo e integraciones`}
        footer={
          tab === "chat" ? (
            <form className={styles.composer} onSubmit={onSubmit}>
              {messages.length > 0 && (
                <IconButton
                  label="Nueva conversación"
                  variant="soft"
                  disabled={loading}
                  onClick={() => setMessages([])}
                >
                  <RotateCcw />
                </IconButton>
              )}
              <div className={styles.inputWrap}>
                <input
                  type="text"
                  className={styles.input}
                  placeholder={
                    configured
                      ? "Pide crear un combo, ajustar stock, tasa o ventas…"
                      : "Configura GEMINI_API_KEY primero"
                  }
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  disabled={loading || !configured}
                  maxLength={1200}
                />
                <button
                  type="submit"
                  className={styles.sendBtn}
                  disabled={loading || !configured || input.trim().length < 2}
                  aria-label="Enviar instrucción"
                >
                  <ArrowUp aria-hidden />
                </button>
              </div>
            </form>
          ) : undefined
        }
      >
        <div className={styles.sheetTabs} role="tablist" aria-label="Modo de TCP AI">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "chat"}
            className={cx(styles.sheetTab, tab === "chat" && styles.sheetTabActive)}
            onClick={() => setTab("chat")}
          >
            <Sparkles aria-hidden />
            Asistente
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "connect"}
            className={cx(styles.sheetTab, tab === "connect" && styles.sheetTabActive)}
            onClick={() => setTab("connect")}
          >
            <Plug aria-hidden />
            ChatGPT / MCP
          </button>
        </div>

        {tab === "chat" ? (
          <>
            {!configured && (
              <p className={styles.warn}>
                Falta configurar <strong>GEMINI_API_KEY</strong> en las variables de entorno del servidor para activar TCP AI.
              </p>
            )}

            {messages.length === 0 ? (
              <div className={styles.welcome}>
                <div className={styles.welcomeCard}>
                  <p className={styles.welcomeTitle}>Tu copiloto operativo en vivo</p>
                  <p className={styles.welcomeText}>
                    Puedo responder dudas de la web y también <strong>ejecutar acciones por ti</strong>: crear o editar
                    productos y combos, mover stock, actualizar la tasa BCV/USDT, registrar ventas, abrir/cerrar caja o
                    cargar pedidos del catálogo en Vender.
                  </p>
                </div>

                <p className={styles.promptsLabel}>Prueba decirme</p>
                <div className={styles.prompts}>
                  {QUICK_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      className={styles.promptBtn}
                      disabled={loading || !configured}
                      onClick={() => void sendQuestion(q)}
                    >
                      <Sparkles aria-hidden />
                      <span>{q}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className={styles.messages}>
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={cx(
                      styles.msg,
                      m.role === "user" ? styles.msgUser : styles.msgAssistant,
                      m.isError && styles.msgError
                    )}
                  >
                    {m.actions && m.actions.length > 0 && (
                      <div className={styles.actionBadges}>
                        {m.actions.map((act, idx) => (
                          <span
                            key={`${act.tool}-${idx}`}
                            className={cx(styles.actionBadge, !act.ok && styles.actionBadgeErr)}
                          >
                            {act.ok ? <Check aria-hidden /> : <X aria-hidden />}
                            {act.summary}
                          </span>
                        ))}
                      </div>
                    )}
                    {m.role === "assistant" && !m.isError ? <FormattedAnswer text={m.content} /> : m.content}
                  </div>
                ))}
                {loading && (
                  <div className={cx(styles.msg, styles.msgAssistant)}>
                    <span className={styles.thinking}>
                      Ejecutando en tu POS
                      <span className={styles.dots} aria-hidden>
                        <span />
                        <span />
                        <span />
                      </span>
                    </span>
                  </div>
                )}
                <div ref={endRef} />
              </div>
            )}
          </>
        ) : (
          <div className={styles.connectWrap}>
            <div className={styles.welcomeCard}>
              <p className={styles.welcomeTitle}>Controla TCP POS desde tu agente de ChatGPT</p>
              <p className={styles.welcomeText}>
                Conecta tu GPT personalizado vía <strong>OpenAPI Actions</strong> o usa el protocolo{" "}
                <strong>MCP remoto</strong>. Todas las acciones quedan registradas en el historial de auditoría.
              </p>
            </div>

            {!apiReady && (
              <p className={styles.warn}>
                Falta configurar <strong>SUPABASE_SECRET_KEY</strong> en el servidor para habilitar las llamadas externas de ChatGPT / MCP.
              </p>
            )}

            <div className={styles.endpoints}>
              <div className={styles.endpointBox}>
                <div className={styles.endpointHead}>
                  <strong>OpenAPI URL · ChatGPT Custom GPT (Actions)</strong>
                  <button
                    type="button"
                    className={styles.miniCopy}
                    onClick={() => void copyText("openapi", openApiUrl, "URL OpenAPI")}
                  >
                    {copiedId === "openapi" ? <Check aria-hidden /> : <Copy aria-hidden />}
                    {copiedId === "openapi" ? "Copiado" : "Copiar"}
                  </button>
                </div>
                <code className={styles.codeLine}>{openApiUrl}</code>
              </div>

              <div className={styles.endpointBox}>
                <div className={styles.endpointHead}>
                  <strong>Servidor MCP remoto (ChatGPT MCP / Claude / Cursor)</strong>
                  <button
                    type="button"
                    className={styles.miniCopy}
                    onClick={() => void copyText("mcp", mcpUrl, "URL MCP")}
                  >
                    {copiedId === "mcp" ? <Check aria-hidden /> : <Copy aria-hidden />}
                    {copiedId === "mcp" ? "Copiado" : "Copiar"}
                  </button>
                </div>
                <code className={styles.codeLine}>{mcpUrl}</code>
              </div>
            </div>

            <div className={styles.keysCard}>
              <p className={styles.keysTitle}>
                <KeyRound aria-hidden />
                Llaves API (Bearer Token)
              </p>

              <form className={styles.keyForm} onSubmit={handleCreateKey}>
                <input
                  type="text"
                  className={styles.keyInput}
                  placeholder="Nombre (ej. Mi Agente ChatGPT)"
                  value={keyName}
                  onChange={(e) => setKeyName(e.target.value)}
                  maxLength={60}
                  disabled={keyBusy || !apiReady}
                />
                <Button type="submit" size="sm" icon={<Plus />} loading={keyBusy} disabled={!apiReady}>
                  Generar llave
                </Button>
              </form>

              {freshToken && (
                <div className={styles.freshBox}>
                  <p className={styles.freshLabel}>Copia esta llave ahora (solo se muestra una vez):</p>
                  <code className={styles.freshCode}>{freshToken}</code>
                  <Button
                    size="sm"
                    variant="dark"
                    icon={copiedId === "fresh" ? <Check /> : <Copy />}
                    onClick={() => void copyText("fresh", freshToken, "API Key")}
                  >
                    {copiedId === "fresh" ? "Llave copiada" : "Copiar API Key"}
                  </Button>
                </div>
              )}

              {keyError && <p className={styles.keyErr}>{keyError}</p>}

              {keys === null ? (
                <p className={styles.keysHint}>Cargando llaves…</p>
              ) : keys.length === 0 ? (
                <p className={styles.keysHint}>Aún no has creado ninguna llave API.</p>
              ) : (
                <ul className={styles.keyList}>
                  {keys.map((k) => (
                    <li key={k.id} className={styles.keyRow}>
                      <div className={styles.keyMain}>
                        <strong>{k.name}</strong>
                        <span className="num">
                          {k.prefix} ·{" "}
                          {k.lastUsedAt
                            ? `Usada ${formatDay(k.lastUsedAt)}, ${formatTime(k.lastUsedAt)}`
                            : `Creada ${formatDay(k.createdAt)}`}
                        </span>
                      </div>
                      <button
                        type="button"
                        className={styles.keyRevoke}
                        onClick={() => handleRevokeKey(k.id, k.name)}
                        disabled={keyBusy}
                        aria-label={`Revocar ${k.name}`}
                      >
                        <Trash2 aria-hidden />
                        Revocar
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className={styles.guide}>
              <p className={styles.guideTitle}>Cómo conectarlo a ChatGPT en 3 pasos</p>
              <ol>
                <li>
                  Abre tu GPT en ChatGPT → <strong>Configurar → Acciones → Importar desde URL</strong> y pega la{" "}
                  <strong>OpenAPI URL</strong> (o agrega la <strong>URL MCP</strong> si usas conectores MCP).
                </li>
                <li>
                  En <strong>Autenticación</strong> elige <strong>API Key → Bearer</strong> y pega tu llave{" "}
                  <code>tcp_…</code>.
                </li>
                <li>
                  ¡Listo! Ya puedes pedirle por texto o voz que cree combos, ajuste stock, cambie la tasa o cobre ventas.
                </li>
              </ol>
            </div>
          </div>
        )}
      </Sheet>
    </>
  );
}
