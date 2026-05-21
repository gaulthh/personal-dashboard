import { useRef } from "react";
import { isHabitCompleted } from "@/types/day";
import type { HabitDef, HabitEntry } from "@/types/day";

interface HabitFieldProps {
  def: HabitDef;
  entry: HabitEntry;
  onChange: (entry: HabitEntry) => void;
}

function Checkmark() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <path d="M3 8l3.5 3.5L13 4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function HabitField({ def, entry, onChange }: HabitFieldProps) {
  const completed = isHabitCompleted(entry);
  const btnRef = useRef<HTMLButtonElement>(null);

  function handleBoolToggle() {
    if ("completed" in entry) {
      onChange({ completed: !entry.completed });
      if (!entry.completed && btnRef.current) {
        btnRef.current.style.animation = "none";
        btnRef.current.offsetHeight;
        btnRef.current.style.animation = "habit-check 180ms ease-out";
      }
    }
  }

  return (
    <div className="rounded-lg border bg-card p-4 flex items-start gap-4">
      <span
        className={[
          "text-2xl leading-none mt-0.5 transition-colors",
          completed ? "text-primary" : "text-muted-foreground",
        ].join(" ")}
      >
        {def.icon}
      </span>

      <div className="flex-1 space-y-3">
        <p className="font-medium text-foreground">{def.name}</p>

        {def.type === "boolean" && "completed" in entry && (
          <button
            ref={btnRef}
            type="button"
            onClick={handleBoolToggle}
            className={[
              "w-8 h-8 rounded border-2 flex items-center justify-center transition-colors duration-150",
              entry.completed
                ? "bg-primary border-primary text-primary-foreground"
                : "border-border bg-background",
            ].join(" ")}
            aria-label={entry.completed ? "Отметить как невыполненное" : "Отметить как выполненное"}
          >
            {entry.completed && <Checkmark />}
          </button>
        )}

        {def.type === "duration_min_sec" && "minutes" in entry && (
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1 text-sm">
              <input
                type="number"
                min={0}
                value={entry.minutes}
                onChange={(e) =>
                  onChange({ ...entry, minutes: parseInt(e.target.value) || 0 })
                }
                className="w-14 rounded border border-border bg-background px-2 py-1 text-sm text-center focus:outline-none focus:ring-1 focus:ring-ring"
              />
              мин
            </label>
            <label className="flex items-center gap-1 text-sm">
              <input
                type="number"
                min={0}
                max={59}
                value={entry.seconds}
                onChange={(e) =>
                  onChange({ ...entry, seconds: parseInt(e.target.value) || 0 })
                }
                className="w-14 rounded border border-border bg-background px-2 py-1 text-sm text-center focus:outline-none focus:ring-1 focus:ring-ring"
              />
              сек
            </label>
          </div>
        )}

        {def.type === "sets_reps" && "sets" in entry && (
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1 text-sm">
              <input
                type="number"
                min={0}
                value={entry.sets}
                onChange={(e) =>
                  onChange({ ...entry, sets: parseInt(e.target.value) || 0 })
                }
                className="w-14 rounded border border-border bg-background px-2 py-1 text-sm text-center focus:outline-none focus:ring-1 focus:ring-ring"
              />
              подходов
            </label>
            <label className="flex items-center gap-1 text-sm">
              <input
                type="number"
                min={0}
                value={entry.reps}
                onChange={(e) =>
                  onChange({ ...entry, reps: parseInt(e.target.value) || 0 })
                }
                className="w-14 rounded border border-border bg-background px-2 py-1 text-sm text-center focus:outline-none focus:ring-1 focus:ring-ring"
              />
              повторений
            </label>
          </div>
        )}
      </div>
    </div>
  );
}
