import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { GoalForm } from "@/components/GoalForm";
import { RetroModal } from "@/components/RetroModal";
import type { Goal, GoalStatus, State } from "@/types/goals";
import type { TaskWithDate } from "@/types/day";
import type { FullNote } from "@/types/notes";
import { useGoalsStore } from "@/store/goalsStore";
import { listAllTasks, listGoalRetros } from "@/lib/tauri-api";

const STATUS_LABELS: Record<GoalStatus, string> = {
  active:    "Активна",
  achieved:  "Достигнута",
  failed:    "Провалена",
  cancelled: "Отменена",
  reopened:  "Переоткрыта",
};

function GoalTasksSection({ tasks, loading }: { tasks: TaskWithDate[] | null; loading: boolean }) {
  if (loading) {
    return <p className="text-xs text-muted-foreground">Загрузка задач…</p>;
  }
  if (!tasks || tasks.length === 0) {
    return <p className="text-xs text-muted-foreground">Задач нет</p>;
  }

  const open = tasks
    .filter((t) => t.status === "open")
    .sort((a, b) => a.date.localeCompare(b.date));
  const done = tasks
    .filter((t) => t.status === "done")
    .sort((a, b) => b.date.localeCompare(a.date));
  const cancelled = tasks
    .filter((t) => t.status === "cancelled" || t.status === "transferred")
    .sort((a, b) => b.date.localeCompare(a.date));

  function TaskRow({ t }: { t: TaskWithDate }) {
    return (
      <div className="flex items-start justify-between gap-2 py-1">
        <span className="text-xs text-foreground flex-1 min-w-0">{t.title}</span>
        <span className="text-xs text-muted-foreground shrink-0 whitespace-nowrap">{t.date}</span>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
        Задачи ({tasks.length})
      </p>

      {open.length > 0 && (
        <div className="space-y-0.5">
          <p className="text-xs text-muted-foreground">Открытые</p>
          {open.map((t) => <TaskRow key={t.id + t.date} t={t} />)}
        </div>
      )}

      {done.length > 0 && (
        <div className="space-y-0.5">
          <p className="text-xs text-muted-foreground">Выполненные</p>
          {done.map((t) => <TaskRow key={t.id + t.date} t={t} />)}
        </div>
      )}

      {cancelled.length > 0 && (
        <div className="space-y-0.5">
          <p className="text-xs text-muted-foreground">Отменённые / перенесённые</p>
          {cancelled.map((t) => (
            <div key={t.id + t.date} className="flex items-start justify-between gap-2 py-1">
              <span className="text-xs text-muted-foreground flex-1 min-w-0 line-through">{t.title}</span>
              <span className="text-xs text-muted-foreground shrink-0 whitespace-nowrap">{t.date}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface GoalCardProps {
  goal: Goal;
  states: State[];
}

export function GoalCard({ goal, states }: GoalCardProps) {
  const { saveGoal, updateGoalStatus } = useGoalsStore();
  const [expanded, setExpanded]   = useState(false);
  const [editOpen, setEditOpen]   = useState(false);
  const [editProgress, setEditProgress] = useState(false);
  const [progressValue, setProgressValue] = useState("");
  const [saving, setSaving]       = useState(false);

  const [goalTasks, setGoalTasks] = useState<TaskWithDate[] | null>(null);
  const [tasksLoading, setTasksLoading] = useState(false);
  const [retros, setRetros] = useState<FullNote[] | null>(null);
  const [retroOpen, setRetroOpen] = useState(false);

  useEffect(() => {
    if (!expanded || goalTasks !== null) return;
    setTasksLoading(true);
    listAllTasks()
      .then((all) => setGoalTasks(all.filter((t) => t.goal_id === goal.id)))
      .catch(() => setGoalTasks([]))
      .finally(() => setTasksLoading(false));
  }, [expanded, goal.id, goalTasks]);

  useEffect(() => {
    if (!expanded || retros !== null) return;
    listGoalRetros(goal.id).then(setRetros).catch(() => setRetros([]));
  }, [expanded, goal.id, retros]);

  const needsValue = goal.goal_type === "numeric" || goal.goal_type === "habit_metric";

  function pct() {
    if (!needsValue) return 0;
    const cur = goal.current_value ?? 0;
    const tgt = goal.target_value ?? 1;
    return Math.min(100, tgt > 0 ? (cur / tgt) * 100 : 0);
  }

  async function handleSaveGoal(updated: Goal) {
    setSaving(true);
    try {
      await saveGoal(updated);
      setEditOpen(false);
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdateProgress() {
    if (!progressValue) return;
    setSaving(true);
    try {
      await saveGoal({ ...goal, current_value: parseFloat(progressValue) });
      setEditProgress(false);
      setProgressValue("");
    } finally {
      setSaving(false);
    }
  }

  async function handleBinaryDone() {
    setSaving(true);
    try {
      await saveGoal({ ...goal, current_value: 1 });
    } finally {
      setSaving(false);
    }
  }

  async function handleStatus(status: GoalStatus) {
    setSaving(true);
    try {
      await updateGoalStatus(goal.id, status);
    } finally {
      setSaving(false);
    }
  }

  const deadlineStr = goal.deadline
    ? new Date(goal.deadline + "T00:00:00").toLocaleDateString("ru-RU", { day: "numeric", month: "short", year: "numeric" })
    : null;

  return (
    <div className="rounded border border-border">
      {/* Строка цели */}
      <button
        type="button"
        className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-accent/50 transition-colors"
        onClick={() => setExpanded((v) => !v)}
      >
        <span className="text-sm text-foreground flex-1 min-w-0 truncate">{goal.name}</span>

        {needsValue && (
          <div className="flex items-center gap-2 shrink-0">
            <div className="w-20 h-1.5 bg-muted rounded-full overflow-hidden">
              <div className="h-full bg-primary rounded-full" style={{ width: `${pct()}%` }} />
            </div>
            <span className="text-xs text-muted-foreground whitespace-nowrap">
              {goal.current_value ?? 0}/{goal.target_value ?? "?"}{goal.unit ? ` ${goal.unit}` : ""}
            </span>
          </div>
        )}
        {goal.goal_type === "binary" && (
          <span className="text-sm shrink-0">
            {(goal.current_value ?? 0) >= 1 ? "✓" : "○"}
          </span>
        )}

        <span className="text-muted-foreground text-xs shrink-0">{expanded ? "▲" : "▼"}</span>
      </button>

      {/* Развернуто */}
      {expanded && (
        <div className="border-t border-border px-3 py-3 space-y-3 bg-muted/20">
          {goal.description && (
            <p className="text-sm text-muted-foreground">{goal.description}</p>
          )}

          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>Тип: {goal.goal_type}</span>
            <span>Статус: {STATUS_LABELS[goal.status]}</span>
            {deadlineStr && <span>До: {deadlineStr}</span>}
          </div>

          {/* Задачи цели */}
          <GoalTasksSection tasks={goalTasks} loading={tasksLoading} />

          {/* Обновить прогресс */}
          {needsValue && !editProgress && (
            <button
              type="button"
              onClick={() => { setEditProgress(true); setProgressValue(String(goal.current_value ?? 0)); }}
              className="text-sm text-primary hover:underline"
            >
              Обновить прогресс
            </button>
          )}
          {needsValue && editProgress && (
            <div className="flex gap-2 items-center">
              <input
                type="number"
                value={progressValue}
                onChange={(e) => setProgressValue(e.target.value)}
                className="w-24 rounded border border-border bg-background px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                step="any"
                autoFocus
              />
              {goal.unit && <span className="text-sm text-muted-foreground">{goal.unit}</span>}
              <Button size="sm" onClick={handleUpdateProgress} disabled={saving}>Сохранить</Button>
              <button type="button" onClick={() => setEditProgress(false)} className="text-xs text-muted-foreground hover:text-foreground">Отмена</button>
            </div>
          )}

          {goal.goal_type === "binary" && (goal.current_value ?? 0) < 1 && (
            <button
              type="button"
              onClick={handleBinaryDone}
              disabled={saving}
              className="text-sm text-primary hover:underline"
            >
              Отметить достигнутой
            </button>
          )}

          {/* Ретроспективы (T15) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                Обзоры{retros && retros.length > 0 ? ` (${retros.length})` : ""}
              </p>
              <button
                type="button"
                onClick={() => setRetroOpen(true)}
                className="text-xs text-primary hover:underline"
              >
                + Написать обзор
              </button>
            </div>
            {(!retros || retros.length === 0) && (
              <p className="text-xs text-muted-foreground">Обзоров ещё нет</p>
            )}
            {retros && retros.length > 0 && (
              <div className="space-y-1">
                {retros.map((r) => (
                  <div key={r.id} className="rounded border border-border bg-background px-3 py-2 space-y-1">
                    <p className="text-xs text-muted-foreground">{r.created_at.slice(0, 10)}</p>
                    <p className="text-xs text-foreground leading-relaxed whitespace-pre-wrap line-clamp-3">{r.body}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Кнопки статуса */}
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() => setEditOpen(true)}
              disabled={saving}
              className="text-xs border border-border rounded px-2 py-1 hover:bg-accent transition-colors"
            >
              Изменить
            </button>
            {goal.status === "active" || goal.status === "reopened" ? (
              <>
                <button
                  type="button"
                  onClick={() => handleStatus("achieved")}
                  disabled={saving}
                  className="text-xs border border-border rounded px-2 py-1 hover:bg-accent transition-colors text-green-600"
                >
                  Завершить ✓
                </button>
                <button
                  type="button"
                  onClick={() => handleStatus("failed")}
                  disabled={saving}
                  className="text-xs border border-border rounded px-2 py-1 hover:bg-accent transition-colors text-destructive"
                >
                  Провалить ✗
                </button>
                <button
                  type="button"
                  onClick={() => handleStatus("cancelled")}
                  disabled={saving}
                  className="text-xs border border-border rounded px-2 py-1 hover:bg-accent transition-colors text-muted-foreground"
                >
                  Отменить —
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => handleStatus("reopened")}
                disabled={saving}
                className="text-xs border border-border rounded px-2 py-1 hover:bg-accent transition-colors"
              >
                Переоткрыть
              </button>
            )}
          </div>
        </div>
      )}

      <GoalForm
        open={editOpen}
        initial={goal}
        states={states}
        onSave={handleSaveGoal}
        onClose={() => setEditOpen(false)}
      />

      {retroOpen && (
        <RetroModal
          goal={goal}
          onSave={(note) => {
            setRetros((prev) => [note, ...(prev ?? [])]);
            setRetroOpen(false);
          }}
          onClose={() => setRetroOpen(false)}
        />
      )}
    </div>
  );
}
