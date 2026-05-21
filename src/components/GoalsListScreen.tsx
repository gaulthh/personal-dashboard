import { useEffect, useState } from "react";
import { GoalCard } from "@/components/GoalCard";
import { GoalForm } from "@/components/GoalForm";
import { Button } from "@/components/ui/button";
import { useGoalsStore } from "@/store/goalsStore";
import type { Goal, GoalStatus } from "@/types/goals";

const STATUS_OPTIONS: { value: GoalStatus | "all"; label: string }[] = [
  { value: "all",       label: "Все" },
  { value: "active",    label: "Активные" },
  { value: "reopened",  label: "Переоткрытые" },
  { value: "achieved",  label: "Достигнутые" },
  { value: "failed",    label: "Проваленные" },
  { value: "cancelled", label: "Отменённые" },
];

export function GoalsListScreen() {
  const { states, goals, loaded, isLoading, error, load, saveGoal } = useGoalsStore();
  const [statusFilter, setStatusFilter] = useState<GoalStatus | "all">("active");
  const [stateFilter, setStateFilter]   = useState<string>("all");
  const [addOpen, setAddOpen]           = useState(false);
  const [saving, setSaving]             = useState(false);

  useEffect(() => {
    if (!loaded) load();
  }, [loaded, load]);

  const filtered = goals.filter((g) => {
    const matchStatus = statusFilter === "all" || g.status === statusFilter;
    const matchState  = stateFilter  === "all" || g.state_id === stateFilter;
    return matchStatus && matchState;
  });

  // Сортировка: активные/переоткрытые — по дедлайну (ближний сначала, без дедлайна — в конец),
  // остальные — по created_at убыванию.
  const sorted = [...filtered].sort((a, b) => {
    const isActive = (g: Goal) => g.status === "active" || g.status === "reopened";
    if (isActive(a) && isActive(b)) {
      if (!a.deadline && !b.deadline) return 0;
      if (!a.deadline) return 1;
      if (!b.deadline) return -1;
      return a.deadline.localeCompare(b.deadline);
    }
    return b.created_at.localeCompare(a.created_at);
  });

  async function handleSaveGoal(goal: Goal) {
    setSaving(true);
    try {
      await saveGoal(goal);
      setAddOpen(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-md mx-auto px-4 py-8 space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Цели</h1>
        <Button size="sm" onClick={() => setAddOpen(true)} disabled={saving}>
          + Цель
        </Button>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive bg-destructive/10 px-4 py-3">
          <p className="text-sm text-destructive">{error}</p>
        </div>
      )}

      {/* Фильтры */}
      <div className="space-y-2">
        <div className="flex flex-wrap gap-1.5">
          {STATUS_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setStatusFilter(opt.value)}
              className={[
                "px-3 py-1 rounded-full text-xs font-medium transition-colors border",
                statusFilter === opt.value
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-background text-muted-foreground border-border hover:border-foreground/30",
              ].join(" ")}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {states.length > 0 && (
          <select
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value)}
            className="w-full rounded border border-border bg-background px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
          >
            <option value="all">Все состояния</option>
            {states.filter((s) => s.enabled).map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        )}
      </div>

      {isLoading && (
        <p className="text-muted-foreground text-sm">Загрузка…</p>
      )}

      {!isLoading && sorted.length === 0 && (
        <div className="text-center py-12 space-y-2">
          <p className="text-muted-foreground">Нет целей по выбранным фильтрам.</p>
          {statusFilter !== "all" && (
            <button
              type="button"
              onClick={() => setStatusFilter("all")}
              className="text-sm text-primary hover:underline"
            >
              Сбросить фильтр
            </button>
          )}
        </div>
      )}

      {sorted.length > 0 && (
        <div className="space-y-2">
          {sorted.map((goal) => {
            const state = states.find((s) => s.id === goal.state_id);
            return (
              <div key={goal.id} className="space-y-1">
                {state && (
                  <p className="text-xs text-muted-foreground px-1">{state.name}</p>
                )}
                <GoalCard goal={goal} states={states} />
              </div>
            );
          })}
        </div>
      )}

      <GoalForm
        open={addOpen}
        initial={null}
        states={states}
        onSave={handleSaveGoal}
        onClose={() => setAddOpen(false)}
      />
    </div>
  );
}
