import { useEffect, useState } from "react";
import { readDay } from "@/lib/tauri-api";
import type { Day } from "@/types/day";
import { isHabitCompleted } from "@/types/day";

const SCORE_EMOJI = ["", "💀", "😣", "😐", "🙂", "🚀"];

interface Props {
  date: string;
  habitSlots: Record<string, "morning" | "evening" | "both" | "on_demand">;
}

export function DaySnapshot({ date, habitSlots }: Props) {
  const [day, setDay] = useState<Day | null | undefined>(undefined);

  useEffect(() => {
    readDay(date).then(setDay).catch(() => setDay(null));
  }, [date]);

  if (day === undefined || day === null) return null;

  const morningIds = Object.entries(habitSlots)
    .filter(([, slot]) => slot === "morning" || slot === "both")
    .map(([id]) => id);

  const completed = morningIds.filter((id) => {
    const e = day.morning_habits[id];
    return e ? isHabitCompleted(e) : false;
  }).length;

  const emoji = day.self_score ? SCORE_EMOJI[day.self_score] : "";
  const scoreText = day.self_score ? `${emoji} ${day.self_score}` : "—";

  return (
    <div className="rounded-lg border bg-muted/40 px-4 py-2 flex items-center gap-4 text-sm text-muted-foreground">
      <span className="font-medium text-foreground">Вчера</span>
      <span>самооценка {scoreText}</span>
      <span>привычки {completed}/{morningIds.length}</span>
    </div>
  );
}
