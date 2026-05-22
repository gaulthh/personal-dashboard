import { create } from "zustand";
import type { ActiveTab } from "@/store/dayStore";

/** Вкладки, которые пользователь может скрыть. "settings" в этот список не входит — её нельзя отключить. */
export const TOGGLEABLE_TABS: { id: Exclude<ActiveTab, "settings">; label: string }[] = [
  { id: "morning",      label: "Утро" },
  { id: "evening",      label: "Вечер" },
  { id: "inbox",        label: "Входящие" },
  { id: "tasks",        label: "Задачи" },
  { id: "notes",        label: "Заметки" },
  { id: "feed",         label: "Лента" },
  { id: "charts",       label: "Графики" },
  { id: "goals",        label: "Состояния" },
  { id: "goalsList",    label: "Цели" },
  { id: "scales",       label: "Шкалы" },
  { id: "voiceArchive", label: "Голосовой архив" },
  { id: "oracle",       label: "Oracle" },
  { id: "assistant",    label: "Помощник" },
  { id: "graph",        label: "Граф" },
];

const STORAGE_KEY = "tabs-hidden";

function loadHidden(): Set<ActiveTab> {
  if (typeof localStorage === "undefined") return new Set();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return new Set();
    const parsed: ActiveTab[] = JSON.parse(raw);
    return new Set(parsed.filter((id) => id !== "settings"));
  } catch {
    return new Set();
  }
}

function saveHidden(hidden: Set<ActiveTab>) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify([...hidden]));
}

interface TabsVisibilityState {
  hidden: Set<ActiveTab>;
  isVisible: (id: ActiveTab) => boolean;
  toggle: (id: ActiveTab) => void;
  showAll: () => void;
}

export const useTabsVisibilityStore = create<TabsVisibilityState>((set, get) => ({
  hidden: loadHidden(),

  isVisible: (id) => {
    if (id === "settings") return true;
    return !get().hidden.has(id);
  },

  toggle: (id) => {
    if (id === "settings") return;
    const next = new Set(get().hidden);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    saveHidden(next);
    set({ hidden: next });
  },

  showAll: () => {
    const empty = new Set<ActiveTab>();
    saveHidden(empty);
    set({ hidden: empty });
  },
}));
