"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowUp, RotateCcw, Sparkles } from "lucide-react";
import { cx } from "@/lib/cx";
import { IconButton } from "@/components/ui/icon-button";
import { Sheet } from "@/components/ui/sheet";
import { askAiAction } from "./actions";
import type { AiChatTurn } from "./gemini";
import styles from "./ai-fab.module.css";

type Message = AiChatTurn & { id: number; isError?: boolean };

const QUICK_PROMPTS = [
  "¿Cómo van las ventas de hoy vs ayer?",
  "¿Qué productos debo reponer urgente?",
  "¿Cuáles son mis productos más rentables?",
  "Dame un resumen ejecutivo de los últimos 7 días",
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

export function AdminAiFab({ businessName, configured }: { businessName: string; configured: boolean }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const nextId = useRef(1);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      endRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, loading, open]);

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
      const res = await askAiAction({ question, history });
      if (res.error || !res.answer) {
        setMessages((cur) => [
          ...cur,
          { id: nextId.current++, role: "assistant", content: res.error ?? "No se pudo responder ahora.", isError: true },
        ]);
      } else {
        setMessages((cur) => [...cur, { id: nextId.current++, role: "assistant", content: res.answer! }]);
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

  return (
    <>
      <button
        type="button"
        className={styles.fab}
        onClick={() => setOpen(true)}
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
        description={`${businessName} · Asistente del negocio en vivo`}
        footer={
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
                placeholder={configured ? "Pregunta sobre ventas, stock o caja…" : "Configura GEMINI_API_KEY primero"}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={loading || !configured}
                maxLength={1200}
              />
              <button
                type="submit"
                className={styles.sendBtn}
                disabled={loading || !configured || input.trim().length < 2}
                aria-label="Enviar pregunta"
              >
                <ArrowUp aria-hidden />
              </button>
            </div>
          </form>
        }
      >
        {!configured && (
          <p className={styles.warn}>
            Falta configurar <strong>GEMINI_API_KEY</strong> en las variables de entorno del servidor para activar TCP AI.
          </p>
        )}

        {messages.length === 0 ? (
          <div className={styles.welcome}>
            <div className={styles.welcomeCard}>
              <p className={styles.welcomeTitle}>Tu analista gerencial en vivo</p>
              <p className={styles.welcomeText}>
                Consulto tus ventas reales, métodos de pago, caja, productos más vendidos y alertas de stock para ayudarte a
                decidir rápido.
              </p>
            </div>

            <p className={styles.promptsLabel}>Preguntas rápidas</p>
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
                {m.role === "assistant" && !m.isError ? <FormattedAnswer text={m.content} /> : m.content}
              </div>
            ))}
            {loading && (
              <div className={cx(styles.msg, styles.msgAssistant)}>
                <span className={styles.thinking}>
                  Analizando tus datos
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
      </Sheet>
    </>
  );
}
