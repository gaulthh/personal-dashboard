export type HabitType = "boolean" | "duration_min_sec" | "sets_reps";
export type HabitSlot = "morning" | "evening" | "both" | "on_demand";
export type TaskStatus = "open" | "done" | "transferred" | "cancelled";
export type TaskSource = "manual" | "from_goal" | "from_inbox" | "from_retro" | "from_claude";

export interface Task {
  id: string;
  title: string;
  goal_id: string | null;
  source: TaskSource;
  status: TaskStatus;
  transferred_to: string | null;
  transferred_from: string | null;
  transfers: string[];
  /** T25: время начала задачи в формате HH:MM. null/undefined — задача без привязки ко времени. */
  time_slot?: string | null;
  /** T25: длительность в минутах. */
  duration_min?: number | null;
}

/** Задача с прикреплённой датой дня — используется во вкладке «Задачи»
 *  для общего среза всех задач vault. JSON приходит плоским (Task поля + date). */
export type TaskWithDate = Task & { date: string };

export type HabitEntry =
  | { completed: boolean }
  | { minutes: number; seconds: number }
  | { sets: number; reps: number };

export function isHabitCompleted(entry: HabitEntry): boolean {
  if ("minutes" in entry) return entry.minutes > 0 || entry.seconds > 0;
  if ("sets" in entry) return entry.sets > 0 && entry.reps > 0;
  return entry.completed;
}

export interface HabitDef {
  id: string;
  name: string;
  icon: string;
  type: HabitType;
  slot: HabitSlot;
  enabled?: boolean;
}

export interface HabitConfig {
  morning_habits: HabitDef[];
}

export interface Day {
  date: string;
  day_of_week: string;
  wake_time: string | null;
  self_score: number | null;
  self_score_notes: string;
  morning_habits: Record<string, HabitEntry>;
  processed_by_claude: boolean;
  steps: number | null;
  sleep_hours: number | null;
  tasks: Task[];
  scale_scores: Record<string, number>;
  voice_link?: string | null;
}
