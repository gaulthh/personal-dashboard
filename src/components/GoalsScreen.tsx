import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { StateCard } from "@/components/StateCard";
import { StateForm } from "@/components/StateForm";
import { GoalForm } from "@/components/GoalForm";
import { GoalCard } from "@/components/GoalCard";
import { VisionSection } from "@/components/VisionSection";
import { useGoalsStore } from "@/store/goalsStore";
import type { State, Goal } from "@/types/goals";

export function GoalsScreen() {
  const { states, goals, loaded, isLoading, error, load, saveState, saveGoal } = useGoalsStore();
  const [addStateOpen, setAddStateOpen] = useState(false);
  const [addGoalOpen, setAddGoalOpen]   = useState(false);
  const [addGoalStateId, setAddGoalStateId] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!loaded) load();
  }, [loaded, load]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center p-16">
        <p className="text-muted-foreground">Загрузка…</p>
      </div>
    );
  }

  async function handleSaveState(state: State) {
    setSaving(true);
    try {
      await saveState(state);
      setAddStateOpen(false);
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveGoal(goal: Goal) {
    setSaving(true);
    try {
      await saveGoal(goal);
      setAddGoalOpen(false);
    } finally {
      setSaving(false);
    }
  }

  function openAddGoal(stateId: string) {
    setAddGoalStateId(stateId);
    setAddGoalOpen(true);
  }

  const enabledStates = states.filter((s) => s.enabled);
  const orphanGoals = goals.filter(
    (g) =>
      (g.status === "active" || g.status === "reopened") &&
      (!g.state_id || !enabledStates.some((s) => s.id === g.state_id)),
  );

  return (
    <div className="max-w-md mx-auto px-4 py-8 space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Состояния и цели</h1>
        <Button size="sm" onClick={() => setAddStateOpen(true)} disabled={saving}>
          + Состояние
        </Button>
      </div>

      <VisionSection />

      {error && (
        <div className="rounded-lg border border-destructive bg-destructive/10 px-4 py-3">
          <p className="text-sm text-destructive">{error}</p>
        </div>
      )}

      {enabledStates.length === 0 && !isLoading && (
        <div className="text-center py-12 space-y-3">
          <p className="text-muted-foreground">Нет состояний.</p>
          <p className="text-sm text-muted-foreground">
            Добавьте первое состояние, чтобы начать отслеживать цели.
          </p>
          <Button variant="outline" size="sm" onClick={() => setAddStateOpen(true)}>
            + Добавить состояние
          </Button>
        </div>
      )}

      {enabledStates.map((state) => (
        <StateCard
          key={state.id}
          state={state}
          goals={goals.filter((g) => g.state_id === state.id)}
          allStates={states}
          onAddGoal={openAddGoal}
        />
      ))}

      {orphanGoals.length > 0 && (
        <div className="rounded-lg border border-border bg-card overflow-hidden">
          <div className="px-4 py-3">
            <p className="font-medium text-foreground">Без состояния</p>
          </div>
          <div className="border-t border-border px-4 py-3 space-y-2">
            {orphanGoals.map((goal) => (
              <GoalCard key={goal.id} goal={goal} states={states} />
            ))}
          </div>
          <div className="border-t border-border px-4 py-2">
            <button
              type="button"
              onClick={() => openAddGoal("")}
              className="text-sm text-muted-foreground hover:text-foreground transition-colors"
            >
              + Добавить цель
            </button>
          </div>
        </div>
      )}


      <StateForm
        open={addStateOpen}
        initial={null}
        onSave={handleSaveState}
        onClose={() => setAddStateOpen(false)}
      />

      <GoalForm
        open={addGoalOpen}
        initial={null}
        states={states}
        defaultStateId={addGoalStateId}
        onSave={handleSaveGoal}
        onClose={() => setAddGoalOpen(false)}
      />
    </div>
  );
}
