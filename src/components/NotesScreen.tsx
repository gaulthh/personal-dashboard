import { useEffect, useState, useRef, useCallback } from "react";
import { useNotesStore } from "@/store/notesStore";
import { NoteCard } from "@/components/NoteCard";
import { NoteForm } from "@/components/NoteForm";
import { NoteDetail } from "@/components/NoteDetail";
import { FolderTree } from "@/components/FolderTree";
import { BookForm } from "@/components/BookForm";
import { PersonForm } from "@/components/PersonForm";
import { TrainingProgramForm } from "@/components/TrainingProgramForm";
import {
  checkOllama,
  migrateObjectsToNotes,
  listBooks,
  listPeople,
  listTrainingPrograms,
} from "@/lib/tauri-api";
import type { FullNote } from "@/types/notes";
import type { Book, Person, TrainingProgram } from "@/types/objects";

const SIDEBAR_MIN = 120;
const SIDEBAR_MAX = 400;
const SIDEBAR_DEFAULT = 176;

type TypeFilter = "all" | "note" | "book" | "person" | "program";

type ObjectModal =
  | { kind: "book"; data: Book }
  | { kind: "person"; data: Person }
  | { kind: "program"; data: TrainingProgram }
  | { kind: "loading" }
  | null;

const TYPE_FILTERS: { id: TypeFilter; label: string }[] = [
  { id: "all", label: "Все" },
  { id: "note", label: "Заметки" },
  { id: "book", label: "Книги" },
  { id: "person", label: "Люди" },
  { id: "program", label: "Программы" },
];

function noteTypeLabel(type: FullNote["note_type"]): string {
  if (type === "book") return "Книга";
  if (type === "person") return "Человек";
  if (type === "program") return "Программа";
  return "";
}

// --- Меню перемещения заметки в папку (только для обычных заметок) ---

interface MoveFolderMenuProps {
  noteId: string;
  currentFolder: string;
  folders: string[];
  onMove: (noteId: string, folder: string) => void;
}

function MoveFolderMenu({ noteId, currentFolder, folders, onMove }: MoveFolderMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [open]);

  const options = [
    { label: "Корень", value: "" },
    ...folders.map((f) => ({ label: f, value: f })),
  ];

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
        title="Переместить в папку"
        className="flex items-center justify-center w-7 h-full text-muted-foreground/30 hover:text-primary hover:bg-primary/10 transition-colors rounded-l-lg select-none"
      >
        <svg width="15" height="15" viewBox="0 0 15 15" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <path d="M1 3.5A1.5 1.5 0 0 1 2.5 2h3.086a1.5 1.5 0 0 1 1.06.44L7.5 3.293l.854-.854A1.5 1.5 0 0 1 9.414 2H12.5A1.5 1.5 0 0 1 14 3.5v7A1.5 1.5 0 0 1 12.5 12h-10A1.5 1.5 0 0 1 1 10.5v-7Z" stroke="currentColor" strokeWidth="1.2" fill="none"/>
          <path d="M5.5 7.5 L8 7.5 M6.5 6 L8 7.5 L6.5 9" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      </button>

      {open && (
        <div className="absolute left-0 top-full z-50 mt-0.5 bg-popover border border-border rounded-lg shadow-lg py-1 min-w-44">
          <div className="px-3 py-1 text-xs text-muted-foreground border-b border-border mb-1">
            Переместить в папку
          </div>
          {options.map(({ label, value }) => {
            const isCurrent = currentFolder === value;
            return (
              <button
                key={value}
                type="button"
                disabled={isCurrent}
                onClick={() => { onMove(noteId, value); setOpen(false); }}
                className={[
                  "w-full text-left px-3 py-1.5 text-sm",
                  isCurrent
                    ? "text-muted-foreground cursor-default"
                    : "hover:bg-accent cursor-pointer",
                ].join(" ")}
              >
                {isCurrent && <span className="mr-1 text-primary">✓</span>}
                {label}
              </button>
            );
          })}
          {options.length === 1 && (
            <p className="px-3 py-1 text-xs text-muted-foreground italic">
              Нет папок — создайте папку в сайдбаре
            </p>
          )}
        </div>
      )}
    </div>
  );
}

// --- Модальное окно для редактирования объектов (книга / человек / программа) ---

interface ObjectModalProps {
  modal: ObjectModal;
  onClose: () => void;
  onRefresh: () => void;
}

function ObjectModalPanel({ modal, onClose, onRefresh }: ObjectModalProps) {
  if (!modal) return null;

  function done() {
    onRefresh();
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-6 overflow-y-auto"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="bg-background border border-border rounded-xl shadow-xl w-full max-w-2xl my-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-6">
          {modal.kind === "loading" && (
            <p className="text-muted-foreground text-sm py-8 text-center">Загрузка…</p>
          )}
          {modal.kind === "book" && (
            <BookForm
              book={modal.data}
              onSave={() => done()}
              onDelete={() => done()}
              onCancel={onClose}
            />
          )}
          {modal.kind === "person" && (
            <PersonForm
              person={modal.data}
              onSave={() => done()}
              onDelete={() => done()}
              onCancel={onClose}
            />
          )}
          {modal.kind === "program" && (
            <TrainingProgramForm
              program={modal.data}
              onSave={() => done()}
              onDelete={() => done()}
              onCancel={onClose}
            />
          )}
        </div>
      </div>
    </div>
  );
}

// --- NotesScreen ---

interface NotesScreenProps {
  onOpenNote?: (note: FullNote) => void;
}

export function NotesScreen({ onOpenNote }: NotesScreenProps) {
  const notes = useNotesStore((s) => s.notes);
  const folders = useNotesStore((s) => s.folders);
  const selectedFolder = useNotesStore((s) => s.selectedFolder);
  const loaded = useNotesStore((s) => s.loaded);
  const isLoading = useNotesStore((s) => s.isLoading);
  const error = useNotesStore((s) => s.error);
  const load = useNotesStore((s) => s.load);
  const setSelectedFolder = useNotesStore((s) => s.setSelectedFolder);
  const createFolder = useNotesStore((s) => s.createFolder);
  const renameFolder = useNotesStore((s) => s.renameFolder);
  const removeFolder = useNotesStore((s) => s.removeFolder);
  const moveNote = useNotesStore((s) => s.moveNote);

  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [showForm, setShowForm] = useState(false);
  const [openNote, setOpenNote] = useState<FullNote | null>(null);
  const [objectModal, setObjectModal] = useState<ObjectModal>(null);
  const [ollamaAvailable, setOllamaAvailable] = useState<boolean | null>(null);
  const [migratedMsg, setMigratedMsg] = useState<string | null>(null);

  const [sidebarWidth, setSidebarWidth] = useState(SIDEBAR_DEFAULT);
  const isResizing = useRef(false);
  const resizeStartX = useRef(0);
  const resizeStartWidth = useRef(0);

  useEffect(() => {
    if (!loaded) load();
  }, [loaded, load]);

  // Автоматически переносим vault/objects/ → vault/notes/ при первой загрузке.
  useEffect(() => {
    migrateObjectsToNotes()
      .then((count) => {
        if (count > 0) {
          setMigratedMsg(`Перенесено объектов: ${count}`);
          load();
        }
      })
      .catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    checkOllama().then(setOllamaAvailable).catch(() => setOllamaAvailable(false));
  }, []);

  const startResize = useCallback((e: React.MouseEvent) => {
    isResizing.current = true;
    resizeStartX.current = e.clientX;
    resizeStartWidth.current = sidebarWidth;
    e.preventDefault();
  }, [sidebarWidth]);

  useEffect(() => {
    function handleMouseMove(e: MouseEvent) {
      if (!isResizing.current) return;
      const delta = e.clientX - resizeStartX.current;
      const next = Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, resizeStartWidth.current + delta));
      setSidebarWidth(next);
    }
    function handleMouseUp() {
      isResizing.current = false;
    }
    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);
    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
    };
  }, []);

  const folderFiltered =
    selectedFolder === null
      ? notes
      : notes.filter((n) => n.folder === selectedFolder);

  const typeFiltered =
    typeFilter === "all"
      ? folderFiltered
      : typeFilter === "note"
        ? folderFiltered.filter((n) => !n.note_type)
        : folderFiltered.filter((n) => n.note_type === typeFilter);

  const filtered = search.trim()
    ? typeFiltered.filter((n) => {
        const q = search.toLowerCase();
        return (
          n.title.toLowerCase().includes(q) ||
          n.body.toLowerCase().includes(q) ||
          n.tags.some((t) => t.toLowerCase().includes(q))
        );
      })
    : typeFiltered;

  function folderLabel(): string {
    if (selectedFolder === null) return "Все заметки";
    if (selectedFolder === "") return "Корень";
    return selectedFolder;
  }

  function handleMove(noteId: string, targetFolder: string) {
    moveNote(noteId, targetFolder).catch(console.error);
  }

  function handleDropNote(noteId: string, targetFolder: string) {
    handleMove(noteId, targetFolder);
  }

  async function handleNoteClick(note: FullNote) {
    if (!note.note_type) {
      setOpenNote(note);
      onOpenNote?.(note);
      return;
    }
    // Объект: загружаем полные данные и открываем форму
    setObjectModal({ kind: "loading" });
    try {
      if (note.note_type === "book") {
        const books = await listBooks();
        const found = books.find((b) => b.id === note.id);
        if (found) setObjectModal({ kind: "book", data: found });
        else setObjectModal(null);
      } else if (note.note_type === "person") {
        const people = await listPeople();
        const found = people.find((p) => p.id === note.id);
        if (found) setObjectModal({ kind: "person", data: found });
        else setObjectModal(null);
      } else if (note.note_type === "program") {
        const programs = await listTrainingPrograms();
        const found = programs.find((p) => p.id === note.id);
        if (found) setObjectModal({ kind: "program", data: found });
        else setObjectModal(null);
      }
    } catch {
      setObjectModal(null);
    }
  }

  return (
    <div className="flex h-full overflow-hidden">
      {/* Sidebar */}
      <div
        className="shrink-0 overflow-y-auto p-2 bg-background"
        style={{ width: sidebarWidth }}
      >
        <FolderTree
          folders={folders}
          selectedFolder={selectedFolder}
          onSelect={setSelectedFolder}
          onCreateFolder={createFolder}
          onRenameFolder={renameFolder}
          onDeleteFolder={removeFolder}
          onDropNote={handleDropNote}
        />
      </div>

      {/* Resize handle */}
      <div
        className="w-1.5 shrink-0 cursor-col-resize hover:bg-primary/40 active:bg-primary/60 transition-colors border-r border-border"
        onMouseDown={startResize}
        title="Потяните для изменения ширины"
      />

      {/* Main content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-lg font-semibold truncate">{folderLabel()}</h1>
          <button
            type="button"
            onClick={() => setShowForm(true)}
            className="shrink-0 px-3 py-1.5 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 transition-colors"
          >
            + Создать
          </button>
        </div>

        {/* Type filter chips */}
        <div className="flex flex-wrap gap-1.5">
          {TYPE_FILTERS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTypeFilter(id)}
              className={[
                "px-2.5 py-1 text-xs rounded-full border transition-colors",
                typeFilter === id
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-background text-muted-foreground border-border hover:border-primary/60 hover:text-foreground",
              ].join(" ")}
            >
              {label}
            </button>
          ))}
        </div>

        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Поиск по заметкам…"
          className="w-full px-3 py-2 text-sm bg-input border border-border rounded-md outline-none focus:ring-1 focus:ring-ring"
        />

        {ollamaAvailable === false && (
          <div className="text-xs text-muted-foreground bg-muted/50 border border-border rounded-lg px-3 py-2">
            Ollama не запущена — предложение связей недоступно.
            Запустите Ollama и установите модель{" "}
            <code className="font-mono">nomic-embed-text</code>.
          </div>
        )}

        {isLoading && <p className="text-sm text-muted-foreground">Загрузка…</p>}
        {error && <p className="text-sm text-destructive">{error}</p>}

        {!isLoading && loaded && filtered.length === 0 && (
          <p className="text-sm text-muted-foreground py-8 text-center">
            {search.trim()
              ? "По запросу ничего не найдено."
              : "Заметок пока нет. Создайте первую."}
          </p>
        )}

        <div className="space-y-2">
          {filtered.map((note) => (
            <div key={note.id} className="group flex items-stretch">
              {/* MoveFolderMenu — только для обычных заметок */}
              {!note.note_type ? (
                <MoveFolderMenu
                  noteId={note.id}
                  currentFolder={note.folder}
                  folders={folders}
                  onMove={handleMove}
                />
              ) : (
                <div className="w-7 shrink-0" />
              )}
              <div className="flex-1 min-w-0 relative">
                {note.note_type && (
                  <span className="absolute top-3 right-3 text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-medium z-10 pointer-events-none">
                    {noteTypeLabel(note.note_type)}
                  </span>
                )}
                <NoteCard note={note} onClick={() => handleNoteClick(note)} />
              </div>
            </div>
          ))}
        </div>

        {/* Одноразовое уведомление об автоматической миграции объектов */}
        {migratedMsg && (
          <p className="text-xs text-muted-foreground">{migratedMsg}</p>
        )}

        {showForm && (
          <NoteForm
            onSave={() => setShowForm(false)}
            onClose={() => setShowForm(false)}
          />
        )}

        {openNote && (
          <NoteDetail
            note={openNote}
            onClose={() => setOpenNote(null)}
            onNoteUpdated={(updated) => setOpenNote(updated)}
            onTagClick={(tag) => {
              setOpenNote(null);
              setSearch(tag);
            }}
          />
        )}
      </div>

      {/* Модальное окно объекта (книга / человек / программа) */}
      <ObjectModalPanel
        modal={objectModal}
        onClose={() => setObjectModal(null)}
        onRefresh={() => load()}
      />
    </div>
  );
}
