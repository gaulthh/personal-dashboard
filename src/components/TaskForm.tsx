import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import type { Goal } from "@/types/goals";
import type { TaskSource } from "@/types/day";

interface TaskFormProps {
  open: boolean;
  goals: Goal[];
  /** Опционально — предзаполнить время (например, при клике на пустой слот таймлайна). */
  initialTimeSlot?: string | null;
  onSave: (
    title: string,
    goalId: string | null,
    source: TaskSource,
    timeSlot: string | null,
    durationMin: number | null,
  ) => void;
  onClose: () => void;
}

const SOURCE_OPTIONS: { value: TaskSource; label: string }[] = [
  { value: "manual",      label: "Вручную" },
  { value: "from_goal",   label: "Из цели" },
  { value: "from_inbox",  label: "Из входящих" },
  { value: "from_retro",  label: "Из ретроспективы" },
  { value: "from_claude", label: "От Claude" },
];

export function TaskForm({ open, goals, initialTimeSlot, onSave, onClose }: TaskFormProps) {
  const [title, setTitle]         = useState("");
  const [goalId, setGoalId]       = useState<string>("");
  const [source, setSource]       = useState<TaskSource>("manual");
  const [timeSlot, setTimeSlot]   = useState<string>("");
  const [durationMin, setDurationMin] = useState<string>("");

  useEffect(() => {
    if (open) {
      setTitle("");
      setGoalId("");
      setSource("manual");
      setTimeSlot(initialTimeSlot ?? "");
      setDurationMin("");
    }
  }, [open, initialTimeSlot]);

  if (!open) return null;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    const time = timeSlot.trim() || null;
    const duration = durationMin.trim() ? Math.max(1, Number(durationMin)) : null;
    onSave(title.trim(), goalId || null, source, time, duration);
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

          <div className="flex gap-3">
            <div className="flex-1">
              <label className="text-xs text-muted-foreground mb-1 block">Время начала</label>
              <input
                type="time"
                value={timeSlot}
                onChange={(e) => setTimeSlot(e.target.value)}
                className="w-full rounded border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </div>
            <div className="w-28">
              <label className="text-xs text-muted-foreground mb-1 block">Длительность (мин)</label>
              <input
                type="number"
                min={1}
                max={1440}
                step={15}
                value={durationMin}
                onChange={(e) => setDurationMin(e.target.value)}
                placeholder="—"
                className="w-full rounded border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring text-center"
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground/70 -mt-2">
            Время и длительность опциональны. Задачи без времени отображаются в плоском списке.
          </p>

          <div className="flex gap-2 pt-2">
            <Button type="submit" className="flex-1">Добавить</Button>
            <Button type="button" variant="outline" onClick={onClose}>Отмена</Button>
          </div>
        </form>
      </div>
    </div>
  );
}
