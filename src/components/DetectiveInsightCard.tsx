import type { DetectiveInsight, InsightRefKind } from "@/types/detective";

interface Props {
  insight: DetectiveInsight;
  onNavigate?: (kind: InsightRefKind, id: string) => void;
}

const SEVERITY_BORDER: Record<string, string> = {
  alert:   "border-l-red-500",
  warning: "border-l-amber-400",
  info:    "border-l-blue-400",
};

const TYPE_ICON: Record<string, string> = {
  zombie_task:          "🧟",
  old_inbox:            "📥",
  dead_goal:            "🎯",
  habit_gap:            "📉",
  mood_dip:             "😶",
  contradiction:        "⚡",
  forgotten_connection: "🔗",
  text_pattern:         "🔍",
  forgotten_person:     "👤",
  abandoned_book:       "📚",
  forgotten_program:    "🏋️",
  overdue_goal_review:  "🔄",
};

export function DetectiveInsightCard({ insight, onNavigate }: Props) {
  const borderClass = SEVERITY_BORDER[insight.severity] ?? "border-l-border";
  const icon = TYPE_ICON[insight.type] ?? "•";

  return (
    <div
      className={[
        "rounded-lg border bg-card border-l-4 px-4 py-3 space-y-2",
        borderClass,
      ].join(" ")}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-medium text-foreground leading-snug">
          {icon} {insight.title}
        </p>
        {insight.source === "llm" && (
          <span className="shrink-0 text-[10px] font-semibold rounded px-1.5 py-0.5 bg-primary/10 text-primary">
            AI
          </span>
        )}
      </div>

      <p className="text-sm text-muted-foreground leading-relaxed">
        {insight.body}
      </p>

      {insight.references.length > 0 && onNavigate && (
        <div className="flex flex-wrap gap-2 pt-1">
          {insight.references.map((ref, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => onNavigate(ref.kind, ref.id)}
              className="text-xs text-primary hover:underline"
            >
              → {ref.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
