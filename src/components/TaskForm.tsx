import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import type { Goal } from "@/types/goals";
import type { TaskSource } from "@/types/day";

interface TaskFormProps {
  open: boolean;
  goals: Goal[];
  onSave: (title: string, goalId: string | null, source: TaskSource) => void;
  onClose: () => void;
}

const SOURCE_OPTIONS: { value: TaskSource; label: string }[] = [
  { value: "manual",      label: "Вручную" },
  { value: "from_goal",   label: "Из цели" },
  { value: "from_inbox",  label: "Из входящих" },
  { value: "from_retro",  label: "Из ретроспективы" },
  { value: "from_claude", label: "От Claude" },
];

export function TaskForm({ open, goals, onSave, onClose }: TaskFormProps) {
  const [title, setTitle]   = useState("");
  const [goalId, setGoalId] = useState<string>("");
  const [source, setSource] = useState<TaskSource>("manual");

  useEffect(() => {
    if (open) {
      setTitle("");
      setGoalId("");
      setSource("manual");
    }
  }, [open]);

  if (!open) return null;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    onSave(title.trim(), goalId || null, source);
  }

  const activeGoals = goals.filter((g) => g.status === "active" || g.status === "reopened");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="fixed inset-0 bg-black/40" onClick={onClose} />
      <div className="relative z-10 bg-card border border-border rounded-lg p-6 w-full max-w-sm mx-4 shadow-xl">
        <h2 className="text-base font-semibold mb-4">Добавить задачу</h2>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Задача</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Что нужно сделать?"
              className="w-full rounded border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
              required
              autoFocus
            />
          </div>

          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Источник</label>
            <select
              value={source}
              onChange={(e) => setSource(e.target.value as TaskSource)}
              className="w-full rounded border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
              required
            >
              {SOURCE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Привязать к цели</label>
            <select
              value={goalId}
              onChange={(e) => setGoalId(e.target.value)}
              className="w-full rounded border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
            >
              <option value="">Без цели (бытовая)</option>
              {activeGoals.map((g) => (
                <option key={g.id} value={g.id}>{g.name}</option>
              ))}
            </select>
          </div>

          <div className="flex gap-2 pt-2">
            <Button type="submit" className="flex-1">Добавить</Button>
            <Button type="button" variant="outline" onClick={onClose}>Отмена</Button>
          </div>
        </form>
      </div>
    </div>
  );
}
