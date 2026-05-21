import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import type { State } from "@/types/goals";
import { getTodayIso } from "@/lib/dates";

interface StateFormProps {
  open: boolean;
  initial?: State | null;
  onSave: (state: State) => void;
  onClose: () => void;
}

export function StateForm({ open, initial, onSave, onClose }: StateFormProps) {
  const [name, setName]         = useState("");
  const [description, setDesc]  = useState("");
  const [enabled, setEnabled]   = useState(true);

  useEffect(() => {
    if (open) {
      setName(initial?.name ?? "");
      setDesc(initial?.description ?? "");
      setEnabled(initial?.enabled ?? true);
    }
  }, [open, initial]);

  if (!open) return null;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const raw = name.trim().toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");
    const id = initial?.id ?? (raw || `state-${Date.now()}`);
    onSave({
      id,
      name: name.trim(),
      description: description.trim(),
      enabled,
      created_at: initial?.created_at ?? getTodayIso(),
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="fixed inset-0 bg-black/40" onClick={onClose} />
      <div className="relative z-10 bg-card border border-border rounded-lg p-6 w-full max-w-sm mx-4 shadow-xl">
        <h2 className="text-base font-semibold mb-4">
          {initial ? "Изменить состояние" : "Добавить состояние"}
        </h2>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Название</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Например: Здоровье"
              className="w-full rounded border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
              required
              autoFocus
            />
          </div>

          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Описание</label>
            <textarea
              value={description}
              onChange={(e) => setDesc(e.target.value)}
              placeholder="Чего хочу достичь в этой сфере?"
              rows={2}
              className="w-full rounded border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring resize-none"
            />
          </div>

          {initial && (
            <div className="flex items-center gap-3">
              <label className="text-sm text-muted-foreground flex-1">Включено</label>
              <button
                type="button"
                onClick={() => setEnabled((v) => !v)}
                className={[
                  "relative w-10 h-6 rounded-full transition-colors",
                  enabled ? "bg-primary" : "bg-muted-foreground/30",
                ].join(" ")}
                aria-pressed={enabled}
              >
                <span
                  className={[
                    "absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform",
                    enabled ? "translate-x-4" : "translate-x-0",
                  ].join(" ")}
                />
              </button>
            </div>
          )}

          <div className="flex gap-2 pt-2">
            <Button type="submit" className="flex-1">
              {initial ? "Сохранить" : "Добавить"}
            </Button>
            <Button type="button" variant="outline" onClick={onClose}>
              Отмена
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
