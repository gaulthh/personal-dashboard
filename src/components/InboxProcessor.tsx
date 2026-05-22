import { useState } from "react";
import { Button } from "@/components/ui/button";
import { runClaude } from "@/lib/tauri-api";
import type { InboxItem, ClaudeProposal, ClaudeAction } from "@/types/inbox";
import type { Goal } from "@/types/goals";

interface InboxProcessorProps {
  item: InboxItem;
  goals: Goal[];
  onAccept: (proposal: ClaudeProposal) => Promise<void>;
  onClose: () => void;
}

type ProcessorState = "idle" | "loading" | "proposal" | "error";

const ACTION_LABELS: Record<ClaudeAction, string> = {
  task:   "Создать задачу",
  note:   "Сохранить как заметку",
  delete: "Удалить",
  keep:   "Оставить во входящих",
};

function buildPrompt(item: InboxItem, goals: Goal[]): string {
  const goalsList = goals.length > 0
    ? goals.map((g) => `- ${g.id}: ${g.name}`).join("\n")
    : "(нет активных целей)";

  return `Ты — ассистент по обработке Входящих в личной системе планирования.

Тебе дана запись из Входящих:
---
${item.text}
---
Дата записи: ${item.created_at}

Активные цели пользователя:
${goalsList}

Проанализируй запись и предложи ОДНО действие.
Отвечай строго в формате JSON без дополнительного текста, без markdown-обёртки:

{
  "action": "task" | "note" | "delete" | "keep",
  "task_title": "...",
  "goal_id": "..." | null,
  "note_title": "...",
  "reason": "..."
}

Правила выбора action:
- task: запись — конкретное действие, которое нужно сделать
- note: запись — мысль, идея, факт, инсайт стоит сохранить
- delete: запись устарела, нерелевантна или уже неактуальна
- keep: нужно больше контекста чтобы решить — оставить во Входящих

task_title — только если action=task (обязательно)
goal_id — только если action=task: ID ближайшей подходящей цели или null
note_title — только если action=note (обязательно), краткий заголовок
reason — всегда, 1–2 предложения на русском`;
}

function parseClaudeResponse(raw: string): ClaudeProposal {
  const cleaned = raw
    .replace(/^```json\s*/m, "")
    .replace(/^```\s*/m, "")
    .replace(/```$/m, "")
    .trim();
  const parsed = JSON.parse(cleaned) as ClaudeProposal;
  if (!parsed.action) throw new Error("Нет поля action в ответе");
  return parsed;
}

export function InboxProcessor({ item, goals, onAccept, onClose }: InboxProcessorProps) {
  const [state, setState] = useState<ProcessorState>("idle");
  const [proposal, setProposal] = useState<ClaudeProposal | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [accepting, setAccepting] = useState(false);

  async function handleSendToClaude() {
    setState("loading");
    setErrorMsg("");
    try {
      const prompt = buildPrompt(item, goals);
      const raw = await runClaude(prompt);
      const parsed = parseClaudeResponse(raw);
      setProposal(parsed);
      setState("proposal");
    } catch (e) {
      setErrorMsg(String(e));
      setState("error");
    }
  }

  async function handleAccept() {
    if (!proposal) return;
    setAccepting(true);
    try {
      await onAccept(proposal);
    } finally {
      setAccepting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="fixed inset-0 bg-black/40" onClick={state === "loading" ? undefined : onClose} />
      <div className="relative z-10 bg-card border border-border rounded-lg p-6 w-full max-w-sm mx-4 shadow-xl space-y-4">

        {/* Текст записи */}
        <div>
          <p className="text-xs text-muted-foreground mb-1">Запись</p>
          <p className="text-sm bg-background border border-border rounded px-3 py-2 whitespace-pre-wrap break-words max-h-28 overflow-auto">
            {item.text}
          </p>
        </div>

        {/* Idle */}
        {state === "idle" && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Claude проанализирует запись и предложит действие.
            </p>
            <div className="flex gap-2">
              <Button onClick={handleSendToClaude} className="flex-1">
                Отправить в Claude
              </Button>
              <Button variant="outline" onClick={onClose}>
                Отмена
              </Button>
            </div>
          </div>
        )}

        {/* Loading */}
        {state === "loading" && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground animate-pulse">
              Claude анализирует…
            </p>
            <p className="text-xs text-muted-foreground">
              Это может занять 10–30 секунд.
            </p>
          </div>
        )}

        {/* Proposal */}
        {state === "proposal" && proposal && (
          <div className="space-y-3">
            <div className="bg-background border border-border rounded px-3 py-3 space-y-2">
              <p className="text-xs text-muted-foreground font-medium uppercase tracking-wide">
                Предложение Claude
              </p>
              <p className="text-sm font-semibold">{ACTION_LABELS[proposal.action]}</p>
              {proposal.action === "task" && proposal.task_title && (
                <p className="text-sm">«{proposal.task_title}»</p>
              )}
              {proposal.action === "note" && proposal.note_title && (
                <p className="text-sm">«{proposal.note_title}»</p>
              )}
              {proposal.reason && (
                <p className="text-xs text-muted-foreground">{proposal.reason}</p>
              )}
            </div>
            <div className="flex gap-2">
              <Button onClick={handleAccept} disabled={accepting} className="flex-1">
                {accepting ? "Выполняю…" : "Принять"}
              </Button>
              <Button
                variant="outline"
                onClick={() => setState("idle")}
                disabled={accepting}
              >
                Разобрать иначе
              </Button>
              <Button variant="outline" onClick={onClose} disabled={accepting}>
                Отмена
              </Button>
            </div>
          </div>
        )}

        {/* Error */}
        {state === "error" && (
          <div className="space-y-3">
            <div className="rounded-lg border border-destructive bg-destructive/10 px-3 py-2 max-h-64 overflow-y-auto">
              <p className="text-xs text-destructive whitespace-pre-wrap font-mono break-words">{errorMsg}</p>
            </div>
            <div className="flex gap-2">
              <Button onClick={handleSendToClaude} className="flex-1">
                Попробовать снова
              </Button>
              <Button variant="outline" onClick={onClose}>
                Закрыть
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
