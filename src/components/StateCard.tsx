import { useState } from "react";
import { StateForm } from "@/components/StateForm";
import { GoalCard } from "@/components/GoalCard";
import type { State, Goal } from "@/types/goals";
import { useGoalsStore } from "@/store/goalsStore";

interface StateCardProps {
  state: State;
  goals: Goal[];
  allStates: State[];
  onAddGoal: (stateId: string) => void;
}


export function StateCard({ state, goals, allStates, onAddGoal }: StateCardProps) {
  const { saveState } = useGoalsStore();
  const [editOpen, setEditOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const activeGoals = goals.filter((g) => g.status === "active" || g.status === "reopened");

  async function handleSaveState(updated: State) {
    setSaving(true);
    try {
      await saveState(updated);
      setEditOpen(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-lg border border-border bg-card overflow-hidden">
      <div className="px-4 py-3 flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <p className="font-medium text-foreground">{state.name}</p>
          {state.description && (
            <p className="text-sm text-muted-foreground mt-0.5 line-clamp-2">{state.description}</p>
          )}
        </div>
        <button
          type="button"
          onClick={() => setEditOpen(true)}
          disabled={saving}
          className="text-xs text-muted-foreground hover:text-foreground px-2 py-1 rounded hover:bg-accent transition-colors shrink-0"
        >
          Изменить
        </button>
      </div>

      {activeGoals.length > 0 && (
        <div className="border-t border-border">
          <p className="px-4 pt-3 pb-1 text-xs text-muted-foreground uppercase tracking-wide">
            Цели ({activeGoals.length})
          </p>
          <div className="px-4 pb-3 space-y-2">
            {activeGoals.map((goal) => (
              <GoalCard key={goal.id} goal={goal} states={allStates} />
            ))}
          </div>
        </div>
      )}

      <div className="border-t border-border px-4 py-2">
        <button
          type="button"
          onClick={() => onAddGoal(state.id)}
          className="text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          + Добавить цель
        </button>
      </div>

      <StateForm
        open={editOpen}
        initial={state}
        onSave={handleSaveState}
        onClose={() => setEditOpen(false)}
      />
    </div>
  );
}
