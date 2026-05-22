import { useState, useEffect, useRef } from "react";
import { getAppConfig, assistantQuery } from "@/lib/tauri-api";
import type { ChatMessage } from "@/lib/tauri-api";

/**
 * T23 — AI-помощник по функциям приложения.
 * В отличие от Oracle (отвечает по содержимому vault'а), Assistant отвечает на вопросы
 * про сам инструмент: какие фичи есть, как использовать их под конкретные цели.
 */
export function AssistantScreen() {
  const [model, setModel] = useState<string | null>(null);
  const [history, setHistory] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    getAppConfig()
      .then((cfg) => setModel(cfg.detective_model || ""))
      .catch(() => setModel(""));
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [history, loading]);

  async function send() {
    const question = input.trim();
    if (!question || loading) return;

    const currentModel = model ?? "";
    if (!currentModel) {
      setError("Модель Ollama не настроена. Укажите её в Настройках → Детектив.");
      return;
    }

    setInput("");
    setError(null);
    const nextHistory: ChatMessage[] = [...history, { role: "user", content: question }];
    setHistory(nextHistory);
    setLoading(true);

    try {
      const response = await assistantQuery(question, history, currentModel);
      setHistory([...nextHistory, { role: "assistant", content: response.answer }]);
    } catch (e) {
      setError(String(e));
      setHistory(history);
    } finally {
      setLoading(false);
      inputRef.current?.focus();
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  }

  function clearConversation() {
    setHistory([]);
    setError(null);
    inputRef.current?.focus();
  }

  const hasContent = history.length > 0 || loading;

  return (
    <div className={hasContent ? "min-h-screen bg-background text-foreground flex flex-col" : "bg-background text-foreground"}>
      <div className={[
        "max-w-2xl mx-auto w-full px-4 py-6 flex flex-col gap-4",
        hasContent ? "flex-1" : "",
      ].join(" ")}>

        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-semibold">Помощник</h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              Вопросы про функции приложения
              {model ? ` · ${model}` : model === "" ? " · модель не задана" : ""}
            </p>
          </div>
          {history.length > 0 && (
            <button
              type="button"
              onClick={clearConversation}
              className="text-xs text-muted-foreground hover:text-foreground transition-colors border border-border rounded px-2 py-1"
            >
              Очистить
            </button>
          )}
        </div>

        <div className={hasContent ? "flex-1 space-y-4 min-h-0 overflow-y-auto" : "space-y-4"}>
          {history.length === 0 && !loading && (
            <div className="rounded-lg border border-border bg-card px-5 py-6 text-center text-muted-foreground text-sm space-y-2">
              <p className="font-medium text-foreground">Спроси, как использовать приложение под свою цель</p>
              <p className="text-xs text-muted-foreground/80">
                Помощник знает все функции из <span className="font-mono">USER_GUIDE.md</span> и видит,
                какие сущности у тебя уже заведены — поэтому не предлагает создавать дубликаты.
              </p>
              <p className="text-xs mt-2 text-muted-foreground/70">
                Примеры: «Как настроить ежедневную медитацию?», «Хочу заняться спортом — с чего начать?», «Чем Oracle отличается от Pattern Detective?»
              </p>
              <p className="text-xs mt-2 text-muted-foreground/60">
                Для вопросов о <em>содержимом</em> твоих заметок и дней — открой Oracle.
              </p>
            </div>
          )}

          {history.map((msg, i) => (
            <div
              key={i}
              className={msg.role === "user" ? "flex justify-end" : "flex justify-start"}
            >
              <div
                className={[
                  "max-w-[85%] rounded-lg px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap",
                  msg.role === "user"
                    ? "bg-primary text-primary-foreground"
                    : "bg-card border border-border text-foreground",
                ].join(" ")}
              >
                {msg.content}
              </div>
            </div>
          ))}

          {loading && (
            <div className="flex justify-start">
              <div className="bg-card border border-border rounded-lg px-4 py-3 text-sm text-muted-foreground flex items-center gap-2">
                <span className="inline-flex gap-0.5">
                  <span className="animate-bounce [animation-delay:0ms]">·</span>
                  <span className="animate-bounce [animation-delay:150ms]">·</span>
                  <span className="animate-bounce [animation-delay:300ms]">·</span>
                </span>
                Думаю…
              </div>
            </div>
          )}

          <div ref={bottomRef} />
        </div>

        {error && (
          <div className="rounded-lg border border-destructive bg-destructive/10 px-4 py-3 flex items-start justify-between gap-3">
            <p className="text-sm text-destructive">{error}</p>
            <button
              type="button"
              onClick={() => setError(null)}
              className="text-destructive hover:text-destructive/70 shrink-0 leading-none"
              aria-label="Закрыть"
            >
              ✕
            </button>
          </div>
        )}

        <div className="flex gap-2 items-end">
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Спроси про функции… (Enter — отправить, Shift+Enter — новая строка)"
            rows={3}
            disabled={loading}
            className="flex-1 resize-none rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring disabled:opacity-50"
          />
          <button
            type="button"
            onClick={send}
            disabled={loading || !input.trim()}
            className="px-4 py-2 text-sm bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50 self-end"
          >
            {loading ? "…" : "Отправить"}
          </button>
        </div>

      </div>
    </div>
  );
}
