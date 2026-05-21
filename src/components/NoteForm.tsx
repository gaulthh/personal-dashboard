import { useState, useRef } from "react";
import type { FullNote, LinkCandidate } from "@/types/notes";
import { useNotesStore } from "@/store/notesStore";
import { checkOllama, embedNote, findSimilarNotes } from "@/lib/tauri-api";
import { ConnectionSuggester } from "@/components/ConnectionSuggester";

function getWikilinkQuery(text: string, cursorPos: number): string | null {
  const before = text.slice(0, cursorPos);
  const lastOpen = before.lastIndexOf("[[");
  if (lastOpen === -1) return null;
  const between = before.slice(lastOpen + 2);
  if (between.includes("]]")) return null;
  return between;
}

interface NoteFormProps {
  note?: FullNote;
  onSave: (note: FullNote) => void;
  onClose: () => void;
}

function parseTags(raw: string): string[] {
  return raw
    .split(/[,，\s]+/)
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
}

export function NoteForm({ note, onSave, onClose }: NoteFormProps) {
  const [title, setTitle] = useState(note?.title ?? "");
  const [tagsRaw, setTagsRaw] = useState(note?.tags.join(", ") ?? "");
  const [body, setBody] = useState(note?.body ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState<FullNote | null>(null);
  const [candidates, setCandidates] = useState<LinkCandidate[]>([]);
  const [wikilinkQuery, setWikilinkQuery] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const addNote = useNotesStore((s) => s.addNote);
  const updateNote = useNotesStore((s) => s.updateNote);
  const selectedFolder = useNotesStore((s) => s.selectedFolder);
  const allNotes = useNotesStore((s) => s.notes);

  const isEdit = !!note;

  async function handleSave() {
    if (!title.trim() && !body.trim()) {
      setError("Введите название или текст заметки.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const tags = parseTags(tagsRaw);
      let resultNote: FullNote;
      if (isEdit) {
        const updated: FullNote = { ...note, title: title.trim(), tags, body: body.trim() };
        await updateNote(updated);
        resultNote = updated;
      } else {
        resultNote = await addNote({ title: title.trim(), tags, body: body.trim(), folder: selectedFolder ?? "" });
      }

      // Попытка получить предложения связей через Ollama (не блокирует закрытие при ошибке)
      try {
        const ollamaOk = await checkOllama();
        if (ollamaOk) {
          const searchText = `${resultNote.title}\n\n${resultNote.body}`.trim();
          await embedNote(resultNote.id, searchText);
          const found = await findSimilarNotes(searchText, resultNote.id, 3);
          const filtered = found.filter((c) => c.score >= 0.6);
          if (filtered.length > 0) {
            setSavedNote(resultNote);
            setCandidates(filtered);
            setSaving(false);
            return; // держим форму открытой, показываем ConnectionSuggester
          }
        }
      } catch (_) {
        // Ollama недоступна или ошибка — игнорируем, сохранение уже прошло
      }

      onSave(resultNote);
    } catch (e) {
      setError(String(e));
      setSaving(false);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      if (wikilinkQuery !== null) {
        setWikilinkQuery(null);
        e.stopPropagation();
      } else {
        onClose();
      }
    }
  }

  function handleBodyChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
    const val = e.target.value;
    setBody(val);
    const q = getWikilinkQuery(val, e.target.selectionStart);
    setWikilinkQuery(q);
  }

  function insertWikilink(noteName: string) {
    const el = textareaRef.current;
    const cursorPos = el?.selectionStart ?? body.length;
    const before = body.slice(0, cursorPos);
    const after = body.slice(cursorPos);
    const lastOpen = before.lastIndexOf("[[");
    const newBody = body.slice(0, lastOpen) + "[[" + noteName + "]]" + after;
    setBody(newBody);
    setWikilinkQuery(null);
    setTimeout(() => {
      if (el) {
        const pos = lastOpen + noteName.length + 4;
        el.focus();
        el.setSelectionRange(pos, pos);
      }
    }, 0);
  }

  const wikilinkSuggestions = wikilinkQuery !== null
    ? allNotes
        .filter((n) => n.title && n.title.toLowerCase().includes(wikilinkQuery.toLowerCase()))
        .filter((n) => !note || n.id !== note.id)
        .slice(0, 8)
    : [];

  // После сохранения — показываем ConnectionSuggester если есть кандидаты
  if (savedNote && candidates.length > 0) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
        <div className="bg-card border border-border rounded-xl shadow-xl w-full max-w-xl mx-4 p-6">
          <ConnectionSuggester
            sourceNote={savedNote}
            candidates={candidates}
            onDone={() => onSave(savedNote)}
          />
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm"
      onKeyDown={handleKeyDown}
    >
      <div className="bg-card border border-border rounded-xl shadow-xl w-full max-w-xl mx-4 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">
            {isEdit ? "Редактировать заметку" : "Новая заметка"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="text-muted-foreground hover:text-foreground transition-colors text-xl leading-none"
          >
            ✕
          </button>
        </div>

        <div className="space-y-3">
          <div className="space-y-1">
            <label className="text-sm font-medium text-foreground">Название</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Название заметки"
              autoFocus
              className="w-full px-3 py-2 text-sm bg-input border border-border rounded-md outline-none focus:ring-1 focus:ring-ring"
            />
          </div>

          <div className="space-y-1">
            <label className="text-sm font-medium text-foreground">
              Теги <span className="text-muted-foreground font-normal">(через запятую)</span>
            </label>
            <input
              type="text"
              value={tagsRaw}
              onChange={(e) => setTagsRaw(e.target.value)}
              placeholder="идея, планирование, здоровье"
              className="w-full px-3 py-2 text-sm bg-input border border-border rounded-md outline-none focus:ring-1 focus:ring-ring"
            />
          </div>

          <div className="space-y-1">
            <label className="text-sm font-medium text-foreground">
              Текст заметки{" "}
              <span className="text-muted-foreground font-normal text-xs">([[название]] — вставить ссылку)</span>
            </label>
            <div className="relative">
              <textarea
                ref={textareaRef}
                value={body}
                onChange={handleBodyChange}
                onKeyUp={(e) => {
                  const q = getWikilinkQuery(body, (e.target as HTMLTextAreaElement).selectionStart);
                  setWikilinkQuery(q);
                }}
                onClick={(e) => {
                  const q = getWikilinkQuery(body, (e.target as HTMLTextAreaElement).selectionStart);
                  setWikilinkQuery(q);
                }}
                placeholder="Запишите мысль, инсайт, факт…"
                rows={7}
                className="w-full px-3 py-2 text-sm bg-input border border-border rounded-md outline-none focus:ring-1 focus:ring-ring resize-none"
              />
              {wikilinkQuery !== null && wikilinkSuggestions.length > 0 && (
                <div className="absolute left-0 right-0 top-full z-50 mt-0.5 bg-popover border border-border rounded-lg shadow-lg overflow-y-auto max-h-48">
                  {wikilinkSuggestions.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        insertWikilink(n.title);
                      }}
                      className="w-full text-left px-3 py-2 text-sm hover:bg-accent cursor-pointer truncate"
                    >
                      {n.title}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {error && <p className="text-sm text-destructive">{error}</p>}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            Отмена
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="px-4 py-2 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 disabled:opacity-50 transition-colors"
          >
            {saving ? "Сохраняю…" : "Сохранить"}
          </button>
        </div>
      </div>
    </div>
  );
}
