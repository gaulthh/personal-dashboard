import { useEffect, useState } from "react";
import { ScaleSlider } from "@/components/ScaleSlider";
import { HabitField } from "@/components/HabitField";
import { DaySnapshot } from "@/components/DaySnapshot";
import { TaskList } from "@/components/TaskList";
import { DetectivePanel } from "@/components/DetectivePanel";
import { PendingTasksModal } from "@/components/PendingTasksModal";
import { Button } from "@/components/ui/button";
import { useDayStore } from "@/store/dayStore";
import { getAppConfig, getDetectiveInsights, readDay, listScales, getTodaysScheduledPrograms } from "@/lib/tauri-api";
import type { Scale } from "@/lib/tauri-api";
import type { TrainingProgram } from "@/types/objects";
import { getTodayIso, addDays } from "@/lib/dates";
import type { InsightRefKind } from "@/types/detective";
import type { Task } from "@/types/day";

// --- Date display helpers ---

const MONTHS_GENITIVE = [
  "января", "февраля", "марта", "апреля", "мая", "июня",
  "июля", "августа", "сентября", "октября", "ноября", "декабря",
];

const WEEKDAYS_RU = [
  "воскресенье", "понедельник", "вторник", "среда",
  "четверг", "пятница", "суббота",
];

function formatDateRu(isoDate: string): { heading: string; year: string } {
  const d = new Date(isoDate + "T00:00:00");
  const dow = WEEKDAYS_RU[d.getDay()];
  const dowCapitalized = dow.charAt(0).toUpperCase() + dow.slice(1);
  return {
    heading: `${dowCapitalized}, ${d.getDate()} ${MONTHS_GENITIVE[d.getMonth()]}`,
    year: `${d.getFullYear()} год`,
  };
}

function criteriaToDescriptions(criteria: Record<string, string>, rangeMin: number, rangeMax: number): string[] {
  const result: string[] = [];
  for (let i = rangeMin; i <= rangeMax; i++) {
    result.push(criteria[String(i)] ?? "");
  }
  return result;
}

// --- Component ---

export function MorningScreen() {
  const {
    currentDate,
    habitConfig,
    wakeTime,
    selfScore,
    sleepHours,
    habits,
    isDirty,
    saved,
    saveError,
    isLoading,
    setWakeTime,
    setSelfScore,
    setSleepHours,
    setHabit,
    save,
    clearError,
    goToPrevDay,
    goToNextDay,
    setActiveTab,
    loadDay,
  } = useDayStore();

  const { scaleScores, setScaleScore } = useDayStore();
  const [morningScales, setMorningScales] = useState<Scale[]>([]);
  const [detectiveAutoRun, setDetectiveAutoRun] = useState(false);
  const [isWeeklyReview, setIsWeeklyReview] = useState(false);
  const [todaysPrograms, setTodaysPrograms] = useState<TrainingProgram[]>([]);

  // T1/Шаг 4: модалка незакрытых задач вчерашнего дня
  const [pendingYesterdayTasks, setPendingYesterdayTasks] = useState<Task[] | null>(null);
  const [pendingDismissed, setPendingDismissed] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const cfg = await getAppConfig();
        let shouldAutoRun = cfg.detective_auto_run;

        if (cfg.weekly_review_enabled) {
          const cache = await getDetectiveInsights();
          const lastRun = cache?.analyzed_at ? new Date(cache.analyzed_at) : null;
          const daysSince = lastRun
            ? (Date.now() - lastRun.getTime()) / 86_400_000
            : Infinity;
          if (daysSince >= 7) {
            setIsWeeklyReview(true);
            shouldAutoRun = true;
          }
        }

        setDetectiveAutoRun(shouldAutoRun);
      } catch {}
    })();
  }, []);

  useEffect(() => {
    listScales().then((all) => {
      setMorningScales(all.filter((s) => s.active && s.slot === "morning"));
    }).catch(() => {});
  }, []);

  useEffect(() => {
    getTodaysScheduledPrograms().then(setTodaysPrograms).catch(() => {});
  }, []);

  // T1/Шаг 4: при заходе на «сегодня» подгрузить вчерашние открытые задачи
  // для блокирующей модалки. Сброс dismissed-флага — новая дата = новый шанс.
  useEffect(() => {
    if (!currentDate) return;
    const today = getTodayIso();
    if (currentDate !== today) {
      setPendingYesterdayTasks(null);
      setPendingDismissed(false);
      return;
    }
    setPendingDismissed(false);
    (async () => {
      const yIso = addDays(currentDate, -1);
      const yDay = await readDay(yIso);
      const openTasks = yDay?.tasks.filter((t) => t.status === "open") ?? [];
      setPendingYesterdayTasks(openTasks);
    })();
  }, [currentDate]);

  function handleDetectiveNavigate(kind: InsightRefKind, _id: string) {
    switch (kind) {
      case "inbox": setActiveTab("inbox"); break;
      case "goal":  setActiveTab("goals"); break;
      case "note":  setActiveTab("notes"); break;
      case "task":  break; // остаёмся на утреннем экране
      case "day":   break;
    }
  }

  const todayIso = getTodayIso();
  const isToday = currentDate === todayIso;
  const isFuture = currentDate > todayIso;

  if (isLoading || !habitConfig) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center">
        <p className="text-muted-foreground">Загрузка…</p>
      </div>
    );
  }

  const { heading, year } = formatDateRu(currentDate);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="max-w-md mx-auto px-4 py-8 space-y-8">

        {/* Баннер ошибки */}
        {saveError && (
          <div className="rounded-lg border border-destructive bg-destructive/10 px-4 py-3 flex items-start justify-between gap-3">
            <p className="text-sm text-destructive">{saveError}</p>
            <button
              type="button"
              onClick={clearError}
              className="text-destructive hover:text-destructive/70 shrink-0 leading-none"
              aria-label="Закрыть"
            >
              ✕
            </button>
          </div>
        )}

        {/* Слепок «вчера» */}
        {isToday && (() => {
          const yDate = addDays(currentDate, -1);
          const slots: Record<string, "morning" | "evening" | "both" | "on_demand"> = {};
          for (const h of habitConfig.morning_habits) slots[h.id] = h.slot;
          return <DaySnapshot date={yDate} habitSlots={slots} />;
        })()}

        {/* Заголовок с навигацией */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={goToPrevDay}
            className="text-2xl text-muted-foreground hover:text-foreground transition-colors w-8 h-8 flex items-center justify-center rounded hover:bg-accent"
            aria-label="Предыдущий день"
          >
            ‹
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="text-3xl font-semibold tracking-tight truncate">{heading}</h1>
            <p className="text-sm text-muted-foreground mt-1">{year}</p>
          </div>
          <button
            type="button"
            onClick={goToNextDay}
            className="text-2xl text-muted-foreground hover:text-foreground transition-colors w-8 h-8 flex items-center justify-center rounded hover:bg-accent"
            aria-label="Следующий день"
          >
            ›
          </button>
        </div>

        {/* Подсказка: программы тренировок на сегодня (T13) */}
        {isToday && todaysPrograms.length > 0 && (
          <div className="rounded-lg border border-border bg-card px-4 py-3 flex items-start gap-3">
            <span className="text-xl shrink-0">🏋️</span>
            <div>
              <p className="text-sm font-medium text-foreground">Сегодня по плану</p>
              <p className="text-sm text-muted-foreground mt-0.5">
                {todaysPrograms.map((p) => p.name).join(", ")}
              </p>
            </div>
          </div>
        )}

        {/* На будущей дате — только секция «Задачи дня» (T1, Р1) */}
        {!isFuture && (
          <>
            {/* Время пробуждения и сон */}
            <div className="flex gap-6">
              <div className="space-y-2">
                <label className="text-sm text-muted-foreground" htmlFor="wake-time">
                  Во сколько проснулся
                </label>
                <input
                  id="wake-time"
                  type="time"
                  value={wakeTime}
                  onChange={(e) => setWakeTime(e.target.value)}
                  className="block w-40 rounded border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm text-muted-foreground">
                  Длительность сна
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="sleep-hours"
                    type="number"
                    min={0}
                    max={24}
                    step={1}
                    value={sleepHours === null ? "" : Math.floor(sleepHours)}
                    onChange={(e) => {
                      const h = e.target.value === "" ? 0 : Math.max(0, Math.min(24, Math.floor(Number(e.target.value))));
                      const mins = sleepHours === null ? 0 : Math.round((sleepHours - Math.floor(sleepHours)) * 60);
                      const newDecimal = h + mins / 60;
                      setSleepHours(e.target.value === "" && mins === 0 ? null : newDecimal);
                    }}
                    placeholder="7"
                    aria-label="часы"
                    className="block w-16 rounded border border-border bg-background px-2 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring text-center"
                  />
                  <span className="text-sm text-muted-foreground">ч.</span>
                  <input
                    id="sleep-minutes"
                    type="number"
                    min={0}
                    max={59}
                    step={5}
                    value={sleepHours === null ? "" : Math.round((sleepHours - Math.floor(sleepHours)) * 60)}
                    onChange={(e) => {
                      const m = e.target.value === "" ? 0 : Math.max(0, Math.min(59, Math.floor(Number(e.target.value))));
                      const hrs = sleepHours === null ? 0 : Math.floor(sleepHours);
                      const newDecimal = hrs + m / 60;
                      setSleepHours(e.target.value === "" && hrs === 0 ? null : newDecimal);
                    }}
                    placeholder="30"
                    aria-label="минуты"
                    className="block w-16 rounded border border-border bg-background px-2 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring text-center"
                  />
                  <span className="text-sm text-muted-foreground">мин.</span>
                </div>
              </div>
            </div>

            {/* Шкалы (динамические из настроек) */}
            {morningScales.map((scale) => {
              const descriptions = criteriaToDescriptions(scale.criteria, scale.range_min, scale.range_max);
              // Шкала "wellbeing" отображает selfScore для обратной совместимости
              const isWellbeing = scale.id === "wellbeing";
              const value = isWellbeing ? selfScore : (scaleScores[scale.id] ?? null);
              const onChange = isWellbeing
                ? setSelfScore
                : (v: number) => setScaleScore(scale.id, v);
              return (
                <div key={scale.id} className="rounded-lg border bg-card p-4">
                  <p className="font-medium text-foreground mb-3">{scale.name}</p>
                  <ScaleSlider
                    value={value}
                    onChange={onChange}
                    descriptions={descriptions}
                    rangeMin={scale.range_min}
                    rangeMax={scale.range_max}
                  />
                </div>
              );
            })}

            {/* Привычки (только утренние) */}
            <div className="space-y-3">
              <p className="font-medium text-foreground">Привычки</p>
              {habitConfig.morning_habits
                .filter((h) => (h.slot === "morning" || h.slot === "both") && (h.enabled ?? true))
                .map((def) => (
                  <HabitField
                    key={def.id}
                    def={def}
                    entry={habits[def.id]}
                    onChange={(entry) => setHabit(def.id, entry)}
                  />
                ))}
            </div>
          </>
        )}

        {/* Задачи дня (есть на любую дату, включая будущую) */}
        <TaskList />

        {/* Pattern Detective */}
        {isToday && (
          <DetectivePanel
            autoRun={detectiveAutoRun}
            isWeeklyReview={isWeeklyReview}
            onNavigate={handleDetectiveNavigate}
          />
        )}

        {/* Сохранить */}
        <Button
          size="lg"
          className="w-full"
          disabled={!isDirty && !saved}
          onClick={save}
        >
          {saved ? (
            <span className="animate-in fade-in duration-200">✓ Сохранено</span>
          ) : (
            "Сохранить"
          )}
        </Button>

      </div>

      {/* T1/Шаг 4: блокирующая модалка для вчерашних незакрытых задач */}
      {isToday && pendingYesterdayTasks && pendingYesterdayTasks.length > 0 && !pendingDismissed && (() => {
        const yIso = addDays(currentDate, -1);
        return (
          <PendingTasksModal
            initialTasks={pendingYesterdayTasks}
            yesterday={yIso}
            today={currentDate}
            onClose={() => {
              setPendingDismissed(true);
              setPendingYesterdayTasks([]);
            }}
            onTaskTransferred={() => {
              loadDay(currentDate);
            }}
          />
        );
      })()}
    </div>
  );
}
