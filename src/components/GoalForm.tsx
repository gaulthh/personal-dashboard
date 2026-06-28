import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import type { Goal, GoalType, State } from "@/types/goals";
import { getTodayIso } from "@/lib/dates";

const GOAL_TYPES: { value: GoalType; label: string }[] = [
  { value: "numeric",     label: "Числовая" },
  { value: "binary",      label: "Бинарная (да/нет)" },
  { value: "habit_metric", label: "Привычка-метрика" },
  { value: "qualitative", label: "Качественная" },
];

interface GoalFormProps {
  open: boolean;
  initial?: Goal | null;
  states: State[];
  defaultStateId?: string;
  onSave: (goal: Goal) => void;
  onClose: () => void;
}

export function GoalForm({ open, initial, states, defaultStateId, onSave, onClose }: GoalFormProps) {
  const [name, setName]         = useState("");
  const [description, setDesc]  = useState("");
  const [stateId, setStateId]   = useState("");
  const [goalType, setGoalType] = useState<GoalType>("numeric");
  const [unit, setUnit]         = useState("");
  const [target, setTarget]     = useState("");
  const [deadline, setDeadline] = useState("");
  const [reviewInterval, setReviewInterval] = useState("");

  useEffect(() => {
    if (open) {
      setName(initial?.name ?? "");
      setDesc(initial?.description ?? "");
      setStateId(initial?.state_id ?? defaultStateId ?? "");
      setGoalType(initial?.goal_type ?? "numeric");
      setUnit(initial?.unit ?? "");
      setTarget(initial?.target_value?.toString() ?? "");
      setDeadline(initial?.deadline ?? "");
      setReviewInterval(initial?.review_interval_days?.toString() ?? "");
    }
  }, [open, initial, defaultStateId, states]);

  if (!open) return null;

  const needsValue = goalType === "numeric" || goalType === "habit_metric";

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const id = initial?.id ?? `goal-${Date.now()}`;
    onSave({
      id,
      name: name.trim(),
      description: description.trim(),
      state_id: stateId || null,
      goal_type: goalType,
      unit: needsValue && unit.trim() ? unit.trim() : null,
      target_value: needsValue && target ? parseFloat(target) : null,
      current_value: initial?.current_value ?? (needsValue ? 0 : null),
      created_at: initial?.created_at ?? getTodayIso(),
      deadline: deadline || null,
      status: initial?.status ?? "active",
      next_retro: initial?.next_retro ?? null,
      review_interval_days: reviewInterval ? parseInt(reviewInterval, 10) : null,
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="fixed inset-0 bg-black/40" onClick={onClose} />
      <div className="relative z-10 bg-card border border-border rounded-lg p-6 w-full max-w-sm mx-4 shadow-xl max-h-[90vh] overflow-y-auto">
        <h2 className="text-base font-semibold mb-4">
          {initial ? "Изменить цель" : "Добавить цель"}
        </h2>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Название</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Например: Пробежать 5 км"
              className="w-full rounded border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
              required
              autoFocus
            />
          </div>

          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Описание (необязательно)</label>
            <textarea
              value={description}
              onChange={(e) => setDesc(e.target.value)}
              placeholder="Зачем эта цель?"
              rows={2}
              className="w-full rounded border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring resize-none"
            />
          </div>

          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Состояние (необязательно)</label>
            <select
              value={stateId}
              onChange={(e) => setStateId(e.target.value)}
              className="w-full rounded border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
            >
              <option value="">Без состояния</option>
              {states.filter((s) => s.enabled).map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Тип цели</label>
            <select
              value={goalType}
              onChange={(e) => setGoalType(e.target.value as GoalType)}
              className="w-full rounded border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
            >
              {GOAL_TYPES.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </select>
          </div>

          {needsValue && (
            <div className="flex gap-3">
              <div className="flex-1">
                <label className="text-xs text-muted-foreground mb-1 block">Цель</label>
                <input
                  type="number"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  placeholder="5"
                  min={0}
                  step="any"
                  className="w-full rounded border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                />
              </div>
              <div className="flex-1">
                <label className="text-xs text-muted-foreground mb-1 block">Единица</label>
                <input
                  type="text"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  placeholder="км"
                  className="w-full rounded border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                />
              </div>
            </div>
          )}

          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Дедлайн (необязательно)</label>
            <input
              type="date"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
              className="w-full rounded border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
            />
          </div>

          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Периодичность обзора (дней, необязательно)</label>
            <input
              type="number"
              min={1}
              value={reviewInterval}
              onChange={(e) => setReviewInterval(e.target.value)}
              placeholder="Например: 14"
              className="w-full rounded border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
            />
          </div>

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
