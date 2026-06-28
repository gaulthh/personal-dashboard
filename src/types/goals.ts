export type GoalType = "numeric" | "binary" | "habit_metric" | "qualitative";
export type GoalStatus = "active" | "achieved" | "failed" | "cancelled" | "reopened";

export interface State {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  created_at: string;
}

export interface Goal {
  id: string;
  name: string;
  description: string;
  state_id: string | null;
  goal_type: GoalType;
  unit: string | null;
  target_value: number | null;
  current_value: number | null;
  created_at: string;
  deadline: string | null;
  status: GoalStatus;
  next_retro: string | null;
  review_interval_days: number | null;
}
