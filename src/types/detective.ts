export type InsightType =
  | "zombie_task"
  | "old_inbox"
  | "dead_goal"
  | "habit_gap"
  | "mood_dip"
  | "contradiction"
  | "forgotten_connection"
  | "text_pattern"
  | "forgotten_person"
  | "abandoned_book"
  | "forgotten_program"
  | "overdue_goal_review";

export type InsightSeverity = "info" | "warning" | "alert";

export type InsightRefKind = "task" | "note" | "inbox" | "goal" | "day";

export interface InsightRef {
  kind: InsightRefKind;
  id: string;
  label: string;
}

export interface DetectiveInsight {
  type: InsightType;
  title: string;
  body: string;
  severity: InsightSeverity;
  references: InsightRef[];
  source: "local" | "llm";
}

export interface DetectiveCache {
  insights: DetectiveInsight[];
  analyzed_at: string;
  days_analyzed: number;
  llm_used: boolean;
}
