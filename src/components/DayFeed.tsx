import { useEffect } from "react";
import { useDayStore } from "@/store/dayStore";
import { isHabitCompleted } from "@/types/day";
import type { Day } from "@/types/day";

const MONTHS_SHORT = [
  "янв","фев","мар","апр","май","июн",
  "июл","авг","сен","окт","ноя","дек",
];
const WEEKDAYS_SHORT = ["вс","пн","вт","ср","чт","пт","сб"];

function formatShort(isoDate: string) {
  const d = new Date(isoDate + "T00:00:00");
  return `${WEEKDAYS_SHORT[d.getDay()]}, ${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
}

function getTodayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}

function addDaysIso(iso: string, n: number) {
  const d = new Date(iso + "T00:00:00");
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}

const SCORE_COLOR: Record<number, string> = {
  1: "bg-red-400 text-white",
  2: "bg-orange-400 text-white",
  3: "bg-yellow-400 text-black",
  4: "bg-green-400 text-white",
  5: "bg-emerald-500 text-white",
};

function habitProgress(day: Day) {
  const ids = Object.keys(day.morning_habits);
  const total = ids.length;
  if (total === 0) return null;
  const done = ids.filter((id) => isHabitCompleted(day.morning_habits[id])).length;
  return `${done}/${total}`;
}

export function DayFeed() {
  const { feedDays, feedLoaded, loadFeed, setActiveTab, loadDay } = useDayStore();

  useEffect(() => {
    if (!feedLoaded) loadFeed();
  }, [feedLoaded, loadFeed]);

  const today = getTodayIso();
  // Build 30-day date list newest first
  const dates: string[] = [];
  for (let i = 0; i < 30; i++) dates.push(addDaysIso(today, -i));

  const dayMap: Record<string, Day> = {};
  for (const d of feedDays) dayMap[d.date] = d;

  async function handleRowClick(date: string) {
    await loadDay(date);
    setActiveTab("morning");
  }

  return (
    <div className="max-w-md mx-auto px-4 py-8">
      <h2 className="text-xl font-semibold mb-4">Последние 30 дней</h2>
      <div className="space-y-1">
        {dates.map((date) => {
          const day = dayMap[date];
          const isToday = date === today;
          const progress = day ? habitProgress(day) : null;

          return (
            <button
              key={date}
              type="button"
              onClick={() => handleRowClick(date)}
              className="w-full flex items-center gap-3 rounded-lg px-3 py-2.5 hover:bg-accent transition-colors text-left"
            >
              {/* Дата */}
              <span className={`text-sm w-28 shrink-0 ${isToday ? "font-semibold text-foreground" : "text-muted-foreground"}`}>
                {formatShort(date)}{isToday ? " (сегодня)" : ""}
              </span>

              {/* Бейдж самооценки */}
              {day?.self_score ? (
                <span className={`text-xs font-semibold w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${SCORE_COLOR[day.self_score] ?? "bg-muted text-muted-foreground"}`}>
                  {day.self_score}
                </span>
              ) : (
                <span className="w-6 h-6 rounded-full bg-muted flex items-center justify-center shrink-0 text-xs text-muted-foreground">—</span>
              )}

              {/* Прогресс привычек */}
              <span className="text-sm text-muted-foreground">
                {progress ? `${progress} привычек` : "нет данных"}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
