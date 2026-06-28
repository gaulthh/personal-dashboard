import { useEffect, useMemo, useState } from "react";
import { listAllTasks, readDay, saveDay, transferTask } from "@/lib/tauri-api";
import { useGoalsStore } from "@/store/goalsStore";
import { getTodayIso } from "@/lib/dates";
import type { TaskWithDate, TaskStatus, TaskSource } from "@/types/day";

type StatusFilter = "all" | TaskStatus;
type SourceFilter = "all" | TaskSource;

const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: "all",         label: "Все статусы" },
  { value: "open",        label: "Открытые" },
  { value: "done",        label: "Закрытые" },
  { value: "transferred", label: "Перенесённые" },
  { value: "cancelled",   label: "Отменённые" },
];

const SOURCE_OPTIONS: { value: SourceFilter; label: string }[] = [
  { value: "all",         label: "Любой источник" },
  { value: "manual",      label: "Вручную" },
  { value: "from_goal",   label: "Из цели" },
  { value: "from_inbox",  label: "Из входящих" },
  { value: "from_retro",  label: "Из ретроспективы" },
  { value: "from_claude", label: "От Claude" },
];

const SOURCE_LABEL: Record<TaskSource, string> = {
  manual:      "Вручную",
  from_goal:   "Из цели",
  from_inbox:  "Из входящих",
  from_retro:  "Из ретро",
  from_claude: "От Claude",
};

const STATUS_LABEL: Record<TaskStatus, string> = {
  open:        "Открыта",
  done:        "Закрыта",
  transferred: "Перенесена",
  cancelled:   "Отменена",
};

async function updateTaskStatus(
  date: string,
  taskId: string,
  newStatus: "done" | "cancelled",
): Promise<void> {
  const day = await readDay(date);
  if (!day) throw new Error(`Файл дня ${date} не найден`);
  const idx = day.tasks.findIndex((t) => t.id === taskId);
  if (idx === -1) throw new Error(`Задача ${taskId} не найдена в дне ${date}`);
  day.tasks[idx] = { ...day.tasks[idx], status: newStatus };
  await saveDay(day);
}

export function TasksScreen() {
  const [tasks, setTasks] = useState<TaskWithDate[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const { goals, loaded: goalsLoaded, load: loadGoals } = useGoalsStore();

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [goalFilter,   setGoalFilter]   = useState<string>("all");
  const [dateFrom,     setDateFrom]     = useState<string>("");
  const [dateTo,       setDateTo]       = useState<string>("");

  const today = getTodayIso();

  async function refreshTasks() {
    const all = await listAllTasks();
    setTasks(all);
  }

  useEffect(() => {
    refreshTasks().catch((e) => setLoadError(String(e)));
    if (!goalsLoaded) loadGoals();
  }, [goalsLoaded, loadGoals]);

  async function handleAction(
    task: TaskWithDate,
    action: "done" | "cancelled" | "transfer",
  ) {
    const key = `${task.date}-${task.id}`;
    setBusyKey(key);
    setActionError(null);
    try {
      if (action === "transfer") {
        await transferTask(task.id, task.date, today);
      } else {
        await updateTaskStatus(task.date, task.id, action);
      }
      await refreshTasks();
    } catch (e) {
      setActionError(String(e));
    } finally {
      setBusyKey(null);
    }
  }

  function goalName(goalId: string | null): string {
    if (!goalId) return "—";
    return goals.find((g) => g.id === goalId)?.name ?? goalId;
  }

  const filtered = useMemo(() => {
    if (!tasks) return [];
    return tasks
      .filter((t) => statusFilter === "all" || t.status === statusFilter)
      .filter((t) => sourceFilter === "all" || t.source === sourceFilter)
      .filter((t) => goalFilter === "all" || (t.goal_id ?? "") === goalFilter)
      .filter((t) => !dateFrom || t.date >= dateFrom)
      .filter((t) => !dateTo   || t.date <= dateTo)
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [tasks, statusFilter, sourceFilter, goalFilter, dateFrom, dateTo]);

  return (
    <div className="min-h-full bg-background text-foreground">
      <div className="max-w-4xl mx-auto px-4 py-8 space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Задачи</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Общий срез всех задач vault. Используй фильтры, чтобы найти нужное.
          </p>
        </div>

        {/* Фильтры */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 p-4 rounded-lg border border-border bg-card">
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Статус</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
              className="w-full rounded border border-border bg-background px-2 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
            >
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Источник</label>
            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value as SourceFilter)}
              className="w-full rounded border border-border bg-background px-2 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
            >
              {SOURCE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Цель</label>
            <select
              value={goalFilter}
              onChange={(e) => setGoalFilter(e.target.value)}
              className="w-full rounded border border-border bg-background px-2 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
            >
              <option value="all">Любая цель</option>
              <option value="">Без цели (бытовые)</option>
              {goals.map((g) => (
                <option key={g.id} value={g.id}>{g.name}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Дата с</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full rounded border border-border bg-background px-2 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
            />
          </div>

          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Дата по</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full rounded border border-border bg-background px-2 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
            />
          </div>
        </div>

        {loadError && (
          <div className="rounded-lg border border-destructive bg-destructive/10 px-4 py-3 text-sm text-destructive">
            Ошибка загрузки: {loadError}
          </div>
        )}

        {actionError && (
          <div className="rounded-lg border border-destructive bg-destructive/10 px-4 py-3 text-sm text-destructive">
            Ошибка действия: {actionError}
          </div>
        )}

        {tasks === null && !loadError && (
          <p className="text-sm text-muted-foreground">Загрузка…</p>
        )}

        {tasks !== null && (
          <div className="rounded-lg border border-border overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-muted-foreground">
                <tr>
                  <th className="text-left px-3 py-2 font-medium">Задача</th>
                  <th className="text-left px-3 py-2 font-medium whitespace-nowrap">Дата</th>
                  <th className="text-left px-3 py-2 font-medium">Цель</th>
                  <th className="text-left px-3 py-2 font-medium">Источник</th>
                  <th className="text-left px-3 py-2 font-medium whitespace-nowrap">Статус</th>
                  <th className="text-left px-3 py-2 font-medium whitespace-nowrap">Переносов</th>
                  <th className="text-left px-3 py-2 font-medium whitespace-nowrap">Действия</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-3 py-4 text-center text-muted-foreground">
                      Нет задач по выбранным фильтрам.
                    </td>
                  </tr>
                )}
                {filtered.map((t) => {
                  const key = `${t.date}-${t.id}`;
                  const isBusy = busyKey === key;
                  const canAct = t.status === "open";
                  return (
                    <tr key={key}>
                      <td className="px-3 py-2">{t.title}</td>
                      <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">{t.date}</td>
                      <td className="px-3 py-2 text-muted-foreground">{goalName(t.goal_id)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{SOURCE_LABEL[t.source]}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{STATUS_LABEL[t.status]}</td>
                      <td className="px-3 py-2 text-muted-foreground text-center">{t.transfers.length}</td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {canAct ? (
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleAction(t, "done")}
                              disabled={isBusy}
                              className="text-xs border border-border rounded px-2 py-1 hover:bg-accent transition-colors text-green-700 disabled:opacity-50"
                              title="Отметить выполненной"
                            >
                              ✓
                            </button>
                            {t.date !== today && (
                              <button
                                type="button"
                                onClick={() => handleAction(t, "transfer")}
                                disabled={isBusy}
                                className="text-xs border border-border rounded px-2 py-1 hover:bg-accent transition-colors disabled:opacity-50"
                                title="Перенести на сегодня"
                              >
                                → сегодня
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleAction(t, "cancelled")}
                              disabled={isBusy}
                              className="text-xs border border-border rounded px-2 py-1 hover:bg-accent transition-colors text-muted-foreground disabled:opacity-50"
                              title="Отменить"
                            >
                              —
                            </button>
                          </div>
                        ) : (
                          <span className="text-muted-foreground text-xs">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
