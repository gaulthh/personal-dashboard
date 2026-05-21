import { useState } from "react";
import { useDayStore } from "@/store/dayStore";
import type { Task } from "@/types/day";
import { saveDay, dayOfWeekRu, transferTask } from "@/lib/tauri-api";
import { addDays } from "@/lib/dates";

export function TaskTransfer() {
  const {
    tasks, setTasks, currentDate,
    wakeTime, selfScore, selfScoreNotes, habits, steps, sleepHours, scaleScores,
  } = useDayStore();
  const [saving, setSaving] = useState(false);

  const openTasks = tasks.filter((t) => t.status === "open");

  if (!currentDate || openTasks.length === 0) return null;

  async function persistTasks(updatedTasks: Task[]) {
    setSaving(true);
    try {
      setTasks(updatedTasks);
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

  async function markDone(id: string) {
    const updated = tasks.map((t): Task =>
      t.id === id ? { ...t, status: "done" } : t
    );
    await persistTasks(updated);
  }

  async function markCancelled(id: string) {
    const updated = tasks.map((t): Task =>
      t.id === id ? { ...t, status: "cancelled" } : t
    );
    await persistTasks(updated);
  }

  async function transfer(id: string) {
    setSaving(true);
    try {
      const toDate = addDays(currentDate, 1);
      await transferTask(id, currentDate, toDate);
      // Reflect status change locally without full reload
      const updated = tasks.map((t): Task =>
        t.id === id ? { ...t, status: "transferred", transferred_to: toDate } : t
      );
      setTasks(updated);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="font-medium text-foreground">Открытые задачи</p>
      <div className="rounded-lg border border-border divide-y divide-border">
        {openTasks.map((task) => (
          <div key={task.id} className="px-4 py-3 space-y-2">
            <p className="text-sm text-foreground">{task.title}</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => markDone(task.id)}
                disabled={saving}
                className="text-xs border border-border rounded px-2 py-1 hover:bg-accent transition-colors text-green-700"
              >
                Готово ✓
              </button>
              <button
                type="button"
                onClick={() => transfer(task.id)}
                disabled={saving}
                className="text-xs border border-border rounded px-2 py-1 hover:bg-accent transition-colors"
              >
                Перенести →
              </button>
              <button
                type="button"
                onClick={() => markCancelled(task.id)}
                disabled={saving}
                className="text-xs border border-border rounded px-2 py-1 hover:bg-accent transition-colors text-muted-foreground"
              >
                Отменить —
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
