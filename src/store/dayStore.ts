import { create } from "zustand";
import type { Day, HabitConfig, HabitEntry, HabitType, Task } from "@/types/day";
import {
  getTodayIso,
  dayOfWeekRu,
  readHabitConfig,
  readDay,
  saveDay,
  readDaysRange,
  readDayBody,
  saveDayBody,
} from "@/lib/tauri-api";
import { addDays } from "@/lib/dates";

export type ActiveTab = "morning" | "evening" | "inbox" | "tasks" | "notes" | "feed" | "charts" | "goals" | "goalsList" | "scales" | "voiceArchive" | "oracle" | "assistant" | "graph" | "settings";

function defaultEntry(type: HabitType): HabitEntry {
  if (type === "duration_min_sec") return { minutes: 0, seconds: 0 };
  if (type === "sets_reps") return { sets: 0, reps: 0 };
  return { completed: false };
}

function buildDefaultHabits(config: HabitConfig): Record<string, HabitEntry> {
  const result: Record<string, HabitEntry> = {};
  for (const def of config.morning_habits) {
    result[def.id] = defaultEntry(def.type);
  }
  return result;
}

interface DayState {
  activeTab: ActiveTab;
  currentDate: string;
  habitConfig: HabitConfig | null;
  // Morning + Evening shared habit entries
  wakeTime: string;
  selfScore: number | null;
  selfScoreNotes: string;
  habits: Record<string, HabitEntry>;
  // Evening-specific
  steps: number | null;
  sleepHours: number | null;
  eveningBody: string;
  eveningBodyLoaded: boolean;
  // Tasks
  tasks: Task[];
  // Scale scores (T4)
  scaleScores: Record<string, number>;
  // UI state
  isDirty: boolean;
  saved: boolean;
  saveError: string | null;
  isLoading: boolean;
  // Feed
  feedDays: Day[];
  feedLoaded: boolean;
  // Charts
  chartDays: Day[];
  chartLoaded: boolean;
}

interface DayActions {
  setActiveTab: (tab: ActiveTab) => void;
  init: () => Promise<void>;
  loadDay: (date: string) => Promise<void>;
  loadEveningBody: () => Promise<void>;
  goToPrevDay: () => Promise<void>;
  goToNextDay: () => Promise<void>;
  setWakeTime: (v: string) => void;
  setSelfScore: (v: number) => void;
  setHabit: (id: string, entry: HabitEntry) => void;
  setSteps: (v: number | null) => void;
  setSleepHours: (v: number | null) => void;
  setEveningBody: (v: string) => void;
  setTasks: (tasks: Task[]) => void;
  setScaleScore: (scaleId: string, value: number) => void;
  save: () => Promise<void>;
  clearError: () => void;
  loadFeed: () => Promise<void>;
  loadCharts: () => Promise<void>;
  invalidateFeedCache: () => void;
}

export const useDayStore = create<DayState & DayActions>((set, get) => ({
  activeTab: "morning",
  currentDate: "",
  habitConfig: null,
  wakeTime: "",
  selfScore: null,
  selfScoreNotes: "",
  habits: {},
  steps: null,
  sleepHours: null,
  eveningBody: "",
  eveningBodyLoaded: false,
  tasks: [],
  scaleScores: {},
  isDirty: false,
  saved: false,
  saveError: null,
  isLoading: false,
  feedDays: [],
  feedLoaded: false,
  chartDays: [],
  chartLoaded: false,

  setActiveTab: (tab) => {
    set({ activeTab: tab });
    if (tab === "evening" && !get().eveningBodyLoaded) {
      get().loadEveningBody();
    }
    if (tab === "feed" && !get().feedLoaded) {
      get().loadFeed();
    }
    if (tab === "charts" && !get().chartLoaded) {
      get().loadCharts();
    }
    // goals и settings загружаются самостоятельно в своих компонентах
  },

  init: async () => {
    set({ isLoading: true });
    const habitConfig = await readHabitConfig();
    const currentDate = getTodayIso();
    set({ habitConfig, currentDate });
    await get().loadDay(currentDate);
    set({ isLoading: false });
  },

  loadDay: async (date: string) => {
    const config = get().habitConfig;
    if (!config) return;
    const defaults = buildDefaultHabits(config);
    set({
      currentDate: date,
      wakeTime: "",
      selfScore: null,
      selfScoreNotes: "",
      habits: defaults,
      steps: null,
      sleepHours: null,
      eveningBody: "",
      eveningBodyLoaded: false,
      tasks: [],
      scaleScores: {},
      isDirty: false,
      saved: false,
      saveError: null,
    });
    const day = await readDay(date);
    if (day) {
      set({
        wakeTime: day.wake_time ?? "",
        selfScore: day.self_score,
        selfScoreNotes: day.self_score_notes,
        habits: { ...defaults, ...day.morning_habits },
        steps: day.steps,
        sleepHours: day.sleep_hours,
        tasks: day.tasks ?? [],
        scaleScores: day.scale_scores ?? {},
      });
    }
    // Load evening body if currently on evening tab
    if (get().activeTab === "evening") {
      await get().loadEveningBody();
    }
  },

  loadEveningBody: async () => {
    const date = get().currentDate;
    if (!date) return;
    const body = await readDayBody(date);
    set({ eveningBody: body ?? "", eveningBodyLoaded: true });
  },

  goToPrevDay: async () => {
    await get().loadDay(addDays(get().currentDate, -1));
  },

  goToNextDay: async () => {
    await get().loadDay(addDays(get().currentDate, 1));
  },

  setWakeTime: (v) => set({ wakeTime: v, isDirty: true }),
  setSelfScore: (v) => set({ selfScore: v, isDirty: true }),
  setHabit: (id, entry) =>
    set((state) => ({ habits: { ...state.habits, [id]: entry }, isDirty: true })),
  setSteps: (v) => set({ steps: v, isDirty: true }),
  setSleepHours: (v) => set({ sleepHours: v, isDirty: true }),
  setEveningBody: (v) => set({ eveningBody: v, isDirty: true }),

  setTasks: (tasks) => set({ tasks, isDirty: true }),

  setScaleScore: (scaleId, value) =>
    set((s) => ({ scaleScores: { ...s.scaleScores, [scaleId]: value }, isDirty: true })),

  save: async () => {
    const { currentDate, wakeTime, selfScore, selfScoreNotes, habits,
            steps, sleepHours, eveningBody, activeTab, tasks, scaleScores } = get();
    const day: Day = {
      date: currentDate,
      day_of_week: dayOfWeekRu(currentDate),
      wake_time: wakeTime || null,
      self_score: selfScore,
      self_score_notes: selfScoreNotes,
      morning_habits: habits,
      processed_by_claude: false,
      steps,
      sleep_hours: sleepHours,
      tasks,
      scale_scores: scaleScores,
    };
    try {
      await saveDay(day);
      // Save evening body if on evening tab and body was loaded/edited
      if (activeTab === "evening") {
        await saveDayBody(currentDate, eveningBody);
      }
      set({ isDirty: false, saved: true });
      setTimeout(() => set({ saved: false }), 1000);
      get().invalidateFeedCache();
    } catch (e) {
      set({ saveError: String(e) });
    }
  },

  clearError: () => set({ saveError: null }),

  invalidateFeedCache: () => set({ feedLoaded: false, chartLoaded: false }),

  loadFeed: async () => {
    const to = getTodayIso();
    const from = addDays(to, -29);
    const days = await readDaysRange(from, to);
    set({ feedDays: days, feedLoaded: true });
  },

  loadCharts: async () => {
    const to = getTodayIso();
    const from = addDays(to, -59);
    const days = await readDaysRange(from, to);
    set({ chartDays: days, chartLoaded: true });
  },
}));
