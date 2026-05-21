import { create } from "zustand";
import type { HabitConfig } from "@/types/day";
import { readHabitConfig, saveHabitConfig } from "@/lib/tauri-api";
import { useDayStore } from "@/store/dayStore";

interface SettingsState {
  habitConfig: HabitConfig | null;
  loaded: boolean;
  isLoading: boolean;
  error: string | null;
}

interface SettingsActions {
  load: () => Promise<void>;
  saveConfig: (config: HabitConfig) => Promise<void>;
  invalidate: () => void;
  clearError: () => void;
}

export const useSettingsStore = create<SettingsState & SettingsActions>((set, get) => ({
  habitConfig: null,
  loaded: false,
  isLoading: false,
  error: null,

  load: async () => {
    if (get().isLoading) return;
    set({ isLoading: true, error: null });
    try {
      const config = await readHabitConfig();
      set({ habitConfig: config, loaded: true });
    } catch (e) {
      set({ error: String(e) });
    } finally {
      set({ isLoading: false });
    }
  },

  saveConfig: async (config) => {
    try {
      await saveHabitConfig(config);
      set({ habitConfig: config });
      // Синхронизируем dayStore, чтобы утренний/вечерний экраны отражали изменения
      useDayStore.setState({ habitConfig: config });
    } catch (e) {
      set({ error: String(e) });
      throw e;
    }
  },

  invalidate: () => set({ loaded: false }),
  clearError: () => set({ error: null }),
}));
