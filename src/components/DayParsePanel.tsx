import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { ParseSuggestion, DayParseResult } from "@/types/voice";

interface DayParsePanelProps {
  date: string;
  result: DayParseResult;
  onApply: (accepted: ParseSuggestion[]) => Promise<void>;
  onClose: () => void;
}

const TYPE_LABELS: Record<ParseSuggestion["type"], string> = {
  frontmatter_update: "Обновление полей дня",
  note_candidate: "Кандидат в заметки",
  inbox_candidate: "Кандидат во Входящие",
};

export function DayParsePanel({ result, onApply, onClose }: DayParsePanelProps) {
  const [updates, setUpdates] = useState<ParseSuggestion[]>(result.frontmatter_updates);
  const [notes, setNotes] = useState<ParseSuggestion[]>(result.note_candidates);
  const [inbox, setInbox] = useState<ParseSuggestion[]>(result.inbox_candidates);
  const [applying, setApplying] = useState(false);

  const totalItems = updates.length + notes.length + inbox.length;
  const selectedCount = [...updates, ...notes, ...inbox].filter((s) => s.accepted).length;

  function toggleUpdate(i: number) {
    setUpdates((prev) => prev.map((s, idx) => idx === i ? { ...s, accepted: !s.accepted } : s));
  }
  function toggleNote(i: number) {
    setNotes((prev) => prev.map((s, idx) => idx === i ? { ...s, accepted: !s.accepted } : s));
  }
  function toggleInbox(i: number) {
    setInbox((prev) => prev.map((s, idx) => idx === i ? { ...s, accepted: !s.accepted } : s));
  }

  async function handleApply() {
    const accepted = [...updates, ...notes, ...inbox].filter((s) => s.accepted);
    if (accepted.length === 0) {
      onClose();
      return;
    }
    setApplying(true);
    try {
      await onApply(accepted);
    } finally {
      setApplying(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <div className="bg-background border border-border rounded-xl shadow-xl w-full max-w-lg mx-4 flex flex-col max-h-[90vh]">

        {/* Заголовок */}
        <div className="flex items-center justify-between px-6 pt-5 pb-4 border-b border-border shrink-0">
          <h2 className="text-lg font-semibold">Разбор итога дня</h2>
          <button
            type="button"
            onClick={onClose}
            className="text-muted-foreground hover:text-foreground transition-colors text-lg leading-none w-7 h-7 flex items-center justify-center rounded hover:bg-accent"
          >
            ✕
          </button>
        </div>

        {/* Тело */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
          {totalItems === 0 && (
            <p className="text-center text-muted-foreground py-8 text-sm">
              Парсер не нашёл структурированных данных в тексте.
            </p>
          )}

          {updates.length > 0 && (
            <SuggestionSection
              title={`${TYPE_LABELS.frontmatter_update} (${updates.length})`}
              items={updates}
              onToggle={toggleUpdate}
            />
          )}

          {notes.length > 0 && (
            <SuggestionSection
              title={`${TYPE_LABELS.note_candidate} (${notes.length})`}
              items={notes}
              onToggle={toggleNote}
            />
          )}

          {inbox.length > 0 && (
            <SuggestionSection
              title={`${TYPE_LABELS.inbox_candidate} (${inbox.length})`}
              items={inbox}
              onToggle={toggleInbox}
            />
          )}
        </div>

        {/* Подвал */}
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-border shrink-0">
          <Button variant="outline" onClick={onClose} disabled={applying}>
            Отмена
          </Button>
          <Button onClick={handleApply} disabled={applying || totalItems === 0}>
            {applying
              ? "Применяю…"
              : selectedCount > 0
                ? `Применить выбранное (${selectedCount})`
                : "Закрыть"}
          </Button>
        </div>
      </div>
    </div>
  );
}

interface SuggestionSectionProps {
  title: string;
  items: ParseSuggestion[];
  onToggle: (i: number) => void;
}

function SuggestionSection({ title, items, onToggle }: SuggestionSectionProps) {
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wide">
        {title}
      </h3>
      <div className="space-y-2">
        {items.map((item, i) => (
          <label
            key={i}
            className={[
              "flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors",
              item.accepted
                ? "border-primary/50 bg-primary/5"
                : "border-border bg-card hover:bg-accent/50",
            ].join(" ")}
          >
            <input
              type="checkbox"
              checked={item.accepted}
              onChange={() => onToggle(i)}
              className="mt-0.5 shrink-0 accent-primary"
            />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium">{item.label}</p>
              {item.value !== item.label && (
                <p className="text-xs text-muted-foreground mt-0.5 break-words line-clamp-3">
                  {item.value}
                </p>
              )}
            </div>
          </label>
        ))}
      </div>
    </section>
  );
}
