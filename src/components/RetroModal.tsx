import { useState } from "react";
import type { Goal } from "@/types/goals";
import type { FullNote } from "@/types/notes";
import { saveRetroNote } from "@/lib/tauri-api";
import { getTodayIso } from "@/lib/dates";

interface RetroModalProps {
  goal: Goal;
  onSave: (note: FullNote) => void;
  onClose: () => void;
}

export function RetroModal({ goal, onSave, onClose }: RetroModalProps) {
  const [date, setDate] = useState(getTodayIso());
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSave() {
    if (!text.trim()) {
      setError("Напишите хотя бы пару слов.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const note = await saveRetroNote(goal.id, goal.name, date, text.trim());
      onSave(note);
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="fixed inset-0 bg-black/40" onClick={onClose} />
      <div className="relative z-10 bg-card border border-border rounded-lg p-6 w-full max-w-md mx-4 shadow-xl max-h-[90vh] overflow-y-auto space-y-4">
        <h2 className="text-base font-semibold">Обзор цели: «{goal.name}»</h2>

        <div>
          <label className="text-xs text-muted-foreground mb-1 block">Дата обзора</label>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="rounded border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
          />
        </div>

        <div>
          <label className="text-xs text-muted-foreground mb-1 block">Выводы и заметки</label>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Что сделано? Что мешало? Что изменить?"
            rows={6}
            autoFocus
            className="w-full rounded border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring resize-y"
          />
        </div>

        {error && <p className="text-xs text-destructive">{error}</p>}

        <div className="flex gap-2">
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="flex-1 px-4 py-2 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 transition-colors disabled:opacity-50"
          >
            {saving ? "Сохраняю…" : "Сохранить обзор"}
          </button>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="px-4 py-2 text-sm bg-muted text-foreground rounded-md hover:bg-accent transition-colors disabled:opacity-50"
          >
            Отмена
          </button>
        </div>
      </div>
    </div>
  );
}
