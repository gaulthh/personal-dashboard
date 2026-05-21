import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { Task } from "@/types/day";
import { readDay, saveDay, transferTask } from "@/lib/tauri-api";

interface PendingTasksModalProps {
  /** Открытые задачи вчерашнего дня на момент маунта. */
  initialTasks: Task[];
  yesterday: string;
  today: string;
  /** Вызывается, когда пользователь явно закрывает модалку («Позже»)
   *  или когда все задачи разобраны. */
  onClose: () => void;
  /** Вызывается после каждого действия, чтобы родитель мог обновить
   *  свой стейт текущего дня (для свежей перенесённой задачи). */
  onTaskTransferred?: () => void;
}

type ActionKind = "done" | "transfer" | "cancelled";

/** Обновляет статус одной задачи во вчерашнем дне и сохраняет файл.
 *  Возвращает true, если задача найдена и обновлена. */
async function updateYesterdayTaskStatus(
  yesterday: string,
  taskId: string,
  newStatus: "done" | "cancelled",
): Promise<boolean> {
  const day = await readDay(yesterday);
  if (!day) return false;
  const idx = day.tasks.findIndex((t) => t.id === taskId);
  if (idx === -1) return false;
  day.tasks[idx] = { ...day.tasks[idx], status: newStatus };
  await saveDay(day);
  return true;
}

export function PendingTasksModal({
  initialTasks,
  yesterday,
  today,
  onClose,
  onTaskTransferred,
}: PendingTasksModalProps) {
  const [pending, setPending] = useState<Task[]>(initialTasks);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function handle(taskId: string, action: ActionKind) {
    setBusyId(taskId);
    try {
      if (action === "transfer") {
        await transferTask(taskId, yesterday, today);
        onTaskTransferred?.();
      } else {
        await updateYesterdayTaskStatus(yesterday, taskId, action);
      }
      const next = pending.filter((t) => t.id !== taskId);
      setPending(next);
      if (next.length === 0) onClose();
    } finally {
      setBusyId(null);
    }
  }

  if (pending.length === 0) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="fixed inset-0 bg-black/40" />
      <div className="relative z-10 bg-card border border-border rounded-lg p-6 w-full max-w-md mx-4 shadow-xl space-y-4">
        <div>
          <h2 className="text-base font-semibold">Незакрытые задачи за вчера</h2>
          <p className="text-xs text-muted-foreground mt-1">
            Для каждой выбери: закрыть, перенести на сегодня или отменить.
          </p>
        </div>

        <div className="rounded-lg border border-border divide-y divide-border max-h-[60vh] overflow-y-auto">
          {pending.map((task) => {
            const isBusy = busyId === task.id;
            return (
              <div key={task.id} className="px-4 py-3 space-y-2">
                <p className="text-sm text-foreground">{task.title}</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handle(task.id, "done")}
                    disabled={isBusy}
                    className="text-xs border border-border rounded px-2 py-1 hover:bg-accent transition-colors text-green-700 disabled:opacity-50"
                  >
                    Закрыть ✓
                  </button>
                  <button
                    type="button"
                    onClick={() => handle(task.id, "transfer")}
                    disabled={isBusy}
                    className="text-xs border border-border rounded px-2 py-1 hover:bg-accent transition-colors disabled:opacity-50"
                  >
                    Перенести на сегодня →
                  </button>
                  <button
                    type="button"
                    onClick={() => handle(task.id, "cancelled")}
                    disabled={isBusy}
                    className="text-xs border border-border rounded px-2 py-1 hover:bg-accent transition-colors text-muted-foreground disabled:opacity-50"
                  >
                    Отменить —
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex justify-end pt-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Позже
          </Button>
        </div>
      </div>
    </div>
  );
}
