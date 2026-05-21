import { create } from "zustand";
import type { State, Goal, GoalStatus } from "@/types/goals";
import {
  listStates,
  saveState as saveStateApi,
  listGoals,
  saveGoal as saveGoalApi,
  updateGoalStatus as updateGoalStatusApi,
} from "@/lib/tauri-api";

interface GoalsState {
  states: State[];
  goals: Goal[];
  loaded: boolean;
  isLoading: boolean;
  error: string | null;
}

interface GoalsActions {
  load: () => Promise<void>;
  saveState: (state: State) => Promise<void>;
  saveGoal: (goal: Goal) => Promise<void>;
  updateGoalStatus: (id: string, status: GoalStatus) => Promise<void>;
  invalidate: () => void;
  clearError: () => void;
}

export const useGoalsStore = create<GoalsState & GoalsActions>((set, get) => ({
  states: [],
  goals: [],
  loaded: false,
  isLoading: false,
  error: null,

  load: async () => {
    if (get().isLoading) return;
    set({ isLoading: true, error: null });
    try {
      const [states, goals] = await Promise.all([
        listStates(),
        listGoals(false),
      ]);
      set({ states, goals, loaded: true });
    } catch (e) {
      set({ error: String(e) });
    } finally {
      set({ isLoading: false });
    }
  },

  saveState: async (state) => {
    await saveStateApi(state);
    await get().load();
  },

  saveGoal: async (goal) => {
    await saveGoalApi(goal);
    await get().load();
  },

  updateGoalStatus: async (id, status) => {
    await updateGoalStatusApi(id, status);
    await get().load();
  },

  invalidate: () => set({ loaded: false }),
  clearError: () => set({ error: null }),
}));
