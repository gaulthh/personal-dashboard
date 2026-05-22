import { useState, useEffect } from "react";
import { TaskForm } from "@/components/TaskForm";
import { useDayStore } from "@/store/dayStore";
import { useGoalsStore } from "@/store/goalsStore";
import type { Task, TaskStatus, TaskSource } from "@/types/day";
import { saveDay, dayOfWeekRu } from "@/lib/tauri-api";

export function TaskList() {
  const { tasks, setTasks, currentDate, wakeTime, selfScore, selfScoreNotes, habits, steps, sleepHours, scaleScores } = useDayStore();
  const { goals, loaded: goalsLoaded, load: loadGoals } = useGoalsStore();
  const [formOpen, setFormOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!goalsLoaded) loadGoals();
  }, [goalsLoaded, loadGoals]);

  const visibleTasks = tasks.filter((t) => t.status === "open" || t.status === "done");

  function goalName(goalId: string | null): string | null {
    if (!goalId) return null;
    return goals.find((g) => g.id === goalId)?.name ?? null;
  }

  async function persistTasks(updatedTasks: Task[]) {
    setSaving(true);
    try {
      setTasks(updatedTasks);
      // Сохраняем day с обновлёнными задачами
      await saveDay({
        date: currentDate,
        day_of_week: dayOfWeekRu(currentDate),
        wake_time: wakeTime || null,
        self_score: selfScore,
        self_score_notes: selfScoreNotes,
        morning_habits: habits,
        processed_by_claude: false,
        steps,
        sleep_hours: sleepHours,
        tasks: updatedTasks,
        scale_scores: scaleScores,
      });
    } finally {
      setSaving(false);
    }
  }

  async function toggleTask(id: string) {
    const updated = tasks.map((t): Task => {
      if (t.id !== id) return t;
      const next: TaskStatus = t.status === "open" ? "done" : "open";
      return { ...t, status: next };
    });
    await persistTasks(updated);
  }

  async function addTask(
    title: string,
    goalId: string | null,
    source: TaskSource,
    timeSlot: string | null,
    durationMin: number | null,
  ) {
    const newId = `task-${currentDate}-${String(tasks.length + 1).padStart(3, "0")}`;
    const newTask: Task = {
      id: newId,
      title,
      goal_id: goalId,
      source,
      status: "open",
      transferred_to: null,
      transferred_from: null,
      transfers: [],
      time_slot: timeSlot,
      duration_min: durationMin,
    };
    await persistTasks([...tasks, newTask]);
    setFormOpen(false);
  }

  if (!currentDate) return null;

  return (
    <div className="space-y-3">
      <p className="font-medium text-foreground">Задачи дня</p>

      {visibleTasks.length > 0 && (
        <div className="rounded-lg border border-border divide-y divide-border">
          {visibleTasks.map((task) => {
            const done = task.status === "done";
            const gName = goalName(task.goal_id);
            return (
              <div key={task.id} className="flex items-center gap-3 px-4 py-2.5">
                <button
                  type="button"
                  onClick={() => toggleTask(task.id)}
                  disabled={saving}
                  className={[
                    "w-5 h-5 rounded border flex items-center justify-center shrink-0 transition-colors",
                    done
                      ? "bg-primary border-primary text-white"
                      : "border-border hover:border-primary",
                  ].join(" ")}
                  aria-label={done ? "Снять отметку" : "Отметить выполненной"}
                >
                  {done && <span className="text-xs leading-none">✓</span>}
                </button>
                <span
                  className={[
                    "text-sm flex-1 min-w-0",
                    done ? "line-through text-muted-foreground" : "text-foreground",
                  ].join(" ")}
                >
                  {task.title}
                </span>
                {gName && (
                  <span className="text-xs text-muted-foreground border border-border rounded px-1.5 py-0.5 shrink-0 max-w-[8rem] truncate">
                    {gName}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}

      {visibleTasks.length === 0 && (
        <p className="text-sm text-muted-foreground">Нет задач на этот день.</p>
      )}

      <button
        type="button"
        onClick={() => setFormOpen(true)}
        disabled={saving}
        className="text-sm text-muted-foreground hover:text-foreground transition-colors"
      >
        + Добавить задачу
      </button>

      <TaskForm
        open={formOpen}
        goals={goals}
        onSave={addTask}
        onClose={() => setFormOpen(false)}
      />
    </div>
  );
}
