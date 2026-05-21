import { useState } from "react";
import type { Book, BookStatus } from "@/types/objects";
import { saveBook, deleteBook } from "@/lib/tauri-api";

interface BookFormProps {
  book?: Book;
  onSave: (book: Book) => void;
  onDelete: (id: string) => void;
  onCancel: () => void;
}

const STATUS_OPTIONS: { value: BookStatus; label: string }[] = [
  { value: "reading", label: "Читаю" },
  { value: "finished", label: "Прочитал" },
  { value: "want", label: "Хочу прочитать" },
];

export function BookForm({ book, onSave, onDelete, onCancel }: BookFormProps) {
  const isEdit = !!book?.id;

  const [title, setTitle] = useState(book?.title ?? "");
  const [author, setAuthor] = useState(book?.author ?? "");
  const [status, setStatus] = useState<BookStatus>(book?.status ?? "want");
  const [progressPages, setProgressPages] = useState<string>(
    book?.progress_pages != null ? String(book.progress_pages) : ""
  );
  const [totalPages, setTotalPages] = useState<string>(
    book?.total_pages != null ? String(book.total_pages) : ""
  );
  const [startedAt, setStartedAt] = useState(book?.started_at ?? "");
  const [notes, setNotes] = useState(book?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSave() {
    if (!title.trim()) {
      setError("Введите название.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const payload: Book = {
        id: book?.id ?? "",
        title: title.trim(),
        author: author.trim(),
        status,
        progress_pages: progressPages !== "" ? Number(progressPages) : undefined,
        total_pages: totalPages !== "" ? Number(totalPages) : undefined,
        started_at: startedAt || undefined,
        finished_at: book?.finished_at,
        created_at: book?.created_at ?? "",
        updated_at: "",
        notes: notes.trim(),
      };
      const saved = await saveBook(payload);
      onSave(saved);
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!book?.id) return;
    setSaving(true);
    try {
      await deleteBook(book.id);
      onDelete(book.id);
    } catch (e) {
      setError(String(e));
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <h2 className="font-semibold text-base">
        {isEdit ? "Редактировать книгу" : "Новая книга"}
      </h2>

      {/* Название */}
      <div className="space-y-1">
        <label className="text-xs font-medium text-muted-foreground">Название *</label>
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Название книги"
          className="w-full px-3 py-2 text-sm bg-input border border-border rounded-md outline-none focus:ring-1 focus:ring-ring"
        />
      </div>

      {/* Автор */}
      <div className="space-y-1">
        <label className="text-xs font-medium text-muted-foreground">Автор</label>
        <input
          type="text"
          value={author}
          onChange={(e) => setAuthor(e.target.value)}
          placeholder="Имя автора"
          className="w-full px-3 py-2 text-sm bg-input border border-border rounded-md outline-none focus:ring-1 focus:ring-ring"
        />
      </div>

      {/* Статус */}
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-muted-foreground">Статус</label>
        <div className="flex gap-2">
          {STATUS_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setStatus(opt.value)}
              className={[
                "px-3 py-1.5 text-xs rounded-md border transition-colors",
                status === opt.value
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-muted text-muted-foreground border-border hover:bg-accent",
              ].join(" ")}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Страницы */}
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground">Прочитано страниц</label>
          <input
            type="number"
            min={0}
            value={progressPages}
            onChange={(e) => setProgressPages(e.target.value)}
            placeholder="0"
            className="w-full px-3 py-2 text-sm bg-input border border-border rounded-md outline-none focus:ring-1 focus:ring-ring"
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground">Всего страниц</label>
          <input
            type="number"
            min={1}
            value={totalPages}
            onChange={(e) => setTotalPages(e.target.value)}
            placeholder="320"
            className="w-full px-3 py-2 text-sm bg-input border border-border rounded-md outline-none focus:ring-1 focus:ring-ring"
          />
        </div>
      </div>

      {/* Начал читать */}
      <div className="space-y-1">
        <label className="text-xs font-medium text-muted-foreground">Начал читать</label>
        <input
          type="date"
          value={startedAt}
          onChange={(e) => setStartedAt(e.target.value)}
          className="w-full px-3 py-2 text-sm bg-input border border-border rounded-md outline-none focus:ring-1 focus:ring-ring"
        />
      </div>

      {/* Заметки */}
      <div className="space-y-1">
        <label className="text-xs font-medium text-muted-foreground">Заметки и выводы</label>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder={"## Ключевые мысли\n\n- ..."}
          rows={6}
          className="w-full px-3 py-2 text-sm bg-input border border-border rounded-md outline-none focus:ring-1 focus:ring-ring resize-y font-mono"
        />
      </div>

      {error && <p className="text-xs text-destructive">{error}</p>}

      {/* Кнопки */}
      <div className="flex items-center justify-between pt-1">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="px-4 py-2 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 transition-colors disabled:opacity-50"
          >
            {saving ? "Сохраняю…" : "Сохранить"}
          </button>
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="px-4 py-2 text-sm bg-muted text-foreground rounded-md hover:bg-accent transition-colors disabled:opacity-50"
          >
            Отмена
          </button>
        </div>

        {isEdit && !confirmDelete && (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="text-xs text-destructive hover:underline"
          >
            Удалить
          </button>
        )}
        {isEdit && confirmDelete && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-destructive">Удалить?</span>
            <button
              type="button"
              onClick={handleDelete}
              disabled={saving}
              className="text-xs text-destructive border border-destructive/40 rounded px-2 py-0.5 hover:bg-destructive/10 transition-colors"
            >
              Да
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="text-xs text-muted-foreground hover:underline"
            >
              Нет
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
