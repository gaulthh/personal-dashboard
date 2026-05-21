import { useEffect, useMemo, useState } from "react";
import { listAllTasks } from "@/lib/tauri-api";
import { useGoalsStore } from "@/store/goalsStore";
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

export function TasksScreen() {
  const [tasks, setTasks] = useState<TaskWithDate[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const { goals, loaded: goalsLoaded, load: loadGoals } = useGoalsStore();

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [goalFilter,   setGoalFilter]   = useState<string>("all");
  const [dateFrom,     setDateFrom]     = useState<string>("");
  const [dateTo,       setDateTo]       = useState<string>("");

  useEffect(() => {
    (async () => {
      try {
        const all = await listAllTasks();
        setTasks(all);
      } catch (e) {
        setLoadError(String(e));
      }
    })();
    if (!goalsLoaded) loadGoals();
  }, [goalsLoaded, loadGoals]);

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
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-3 py-4 text-center text-muted-foreground">
                      Нет задач по выбранным фильтрам.
                    </td>
                  </tr>
                )}
                {filtered.map((t) => (
                  <tr key={`${t.date}-${t.id}`}>
                    <td className="px-3 py-2">{t.title}</td>
                    <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">{t.date}</td>
                    <td className="px-3 py-2 text-muted-foreground">{goalName(t.goal_id)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{SOURCE_LABEL[t.source]}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{STATUS_LABEL[t.status]}</td>
                    <td className="px-3 py-2 text-muted-foreground text-center">{t.transfers.length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
