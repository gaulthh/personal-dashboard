import type { Day } from "@/types/day";
import { isHabitCompleted } from "@/types/day";

interface Props {
  habitId: string;
  habitName: string;
  habitIcon: string;
  days: Day[];
  dates: string[];
}

export function HabitHeatmap({ habitId, habitName, habitIcon, days, dates }: Props) {
  const dayMap: Record<string, Day> = {};
  for (const d of days) dayMap[d.date] = d;

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2 text-sm">
        <span>{habitIcon}</span>
        <span className="text-muted-foreground">{habitName}</span>
      </div>
      <div className="flex flex-wrap gap-[3px]">
        {dates.map((date) => {
          const day = dayMap[date];
          const entry = day?.morning_habits[habitId];
          const done = entry ? isHabitCompleted(entry) : false;
          const hasData = !!entry;
          return (
            <div
              key={date}
              title={date}
              className={[
                "w-3 h-3 rounded-[2px]",
                done ? "bg-primary" : hasData ? "bg-muted-foreground/30" : "bg-muted",
              ].join(" ")}
            />
          );
        })}
      </div>
    </div>
  );
}
