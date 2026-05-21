import { create } from "zustand";
import type { FullNote } from "@/types/notes";
import {
  listNotes,
  saveFullNote as saveFullNoteApi,
  deleteNote as deleteNoteApi,
  listFolders,
  createFolder as createFolderApi,
  renameFolder as renameFolderApi,
  deleteFolder as deleteFolderApi,
  moveNote as moveNoteApi,
  getNowIso,
} from "@/lib/tauri-api";

interface NotesState {
  notes: FullNote[];
  folders: string[];
  /** Выбранная папка для фильтрации. null = показывать все заметки. */
  selectedFolder: string | null;
  loaded: boolean;
  isLoading: boolean;
  error: string | null;
}

interface NotesActions {
  load: () => Promise<void>;
  addNote: (note: Omit<FullNote, "id" | "created_at" | "updated_at" | "source">) => Promise<FullNote>;
  updateNote: (note: FullNote) => Promise<void>;
  removeNote: (id: string) => Promise<void>;
  setSelectedFolder: (folder: string | null) => void;
  createFolder: (path: string) => Promise<void>;
  renameFolder: (oldPath: string, newPath: string) => Promise<void>;
  removeFolder: (path: string) => Promise<void>;
  moveNote: (noteId: string, newFolder: string) => Promise<void>;
  invalidate: () => void;
  clearError: () => void;
}

export const useNotesStore = create<NotesState & NotesActions>((set, get) => ({
  notes: [],
  folders: [],
  selectedFolder: null,
  loaded: false,
  isLoading: false,
  error: null,

  load: async () => {
    if (get().isLoading) return;
    set({ isLoading: true, error: null });
    try {
      const [notes, folders] = await Promise.all([listNotes(), listFolders()]);
      set({ notes, folders, loaded: true });
    } catch (e) {
      set({ error: String(e) });
    } finally {
      set({ isLoading: false });
    }
  },

  addNote: async ({ title, tags, body, folder }) => {
    const now = getNowIso();
    const note: FullNote = {
      id: `note-${Date.now()}`,
      title: title.trim(),
      created_at: now,
      updated_at: now,
      source: "manual",
      tags,
      body: body.trim(),
      folder: folder ?? "",
    };
    await saveFullNoteApi(note);
    await get().load();
    return note;
  },

  updateNote: async (note) => {
    const updated: FullNote = { ...note, updated_at: getNowIso() };
    await saveFullNoteApi(updated);
    await get().load();
  },

  removeNote: async (id) => {
    await deleteNoteApi(id);
    set((state) => ({ notes: state.notes.filter((n) => n.id !== id) }));
  },

  setSelectedFolder: (folder) => set({ selectedFolder: folder }),

  createFolder: async (path) => {
    await createFolderApi(path);
    const folders = await listFolders();
    set({ folders });
  },

  renameFolder: async (oldPath, newPath) => {
    await renameFolderApi(oldPath, newPath);
    const [notes, folders] = await Promise.all([listNotes(), listFolders()]);
    set((state) => ({
      notes,
      folders,
      selectedFolder:
        state.selectedFolder === oldPath ? newPath : state.selectedFolder,
    }));
  },

  removeFolder: async (path) => {
    await deleteFolderApi(path);
    const folders = await listFolders();
    set((state) => ({
      folders,
      selectedFolder: state.selectedFolder === path ? null : state.selectedFolder,
    }));
  },

  moveNote: async (noteId, newFolder) => {
    await moveNoteApi(noteId, newFolder);
    await get().load();
  },

  invalidate: () => set({ loaded: false }),
  clearError: () => set({ error: null }),
}));
