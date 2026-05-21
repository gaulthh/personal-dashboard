import { create } from "zustand";
import type { InboxItem } from "@/types/inbox";
import {
  listInbox,
  saveInboxItem as saveInboxItemApi,
  deleteInboxItem as deleteInboxItemApi,
  getNowIso,
} from "@/lib/tauri-api";

interface InboxState {
  items: InboxItem[];
  loaded: boolean;
  isLoading: boolean;
  error: string | null;
}

interface InboxActions {
  load: () => Promise<void>;
  addItem: (text: string) => Promise<void>;
  removeItem: (id: string) => Promise<void>;
  invalidate: () => void;
  clearError: () => void;
}

export const useInboxStore = create<InboxState & InboxActions>((set, get) => ({
  items: [],
  loaded: false,
  isLoading: false,
  error: null,

  load: async () => {
    if (get().isLoading) return;
    set({ isLoading: true, error: null });
    try {
      const items = await listInbox();
      set({ items, loaded: true });
    } catch (e) {
      set({ error: String(e) });
    } finally {
      set({ isLoading: false });
    }
  },

  addItem: async (text) => {
    const item: InboxItem = {
      id: `inbox-${Date.now()}`,
      text: text.trim(),
      created_at: getNowIso(),
      processed: false,
    };
    await saveInboxItemApi(item);
    await get().load();
  },

  removeItem: async (id) => {
    await deleteInboxItemApi(id);
    set((state) => ({ items: state.items.filter((i) => i.id !== id) }));
  },

  invalidate: () => set({ loaded: false }),
  clearError: () => set({ error: null }),
}));
