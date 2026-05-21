import type { Book, BookStatus } from "@/types/objects";

interface BookCardProps {
  book: Book;
  selected: boolean;
  onClick: () => void;
}

const STATUS_LABEL: Record<BookStatus, string> = {
  reading: "Читаю",
  finished: "Прочитал",
  want: "Хочу прочитать",
};

const STATUS_CLASS: Record<BookStatus, string> = {
  reading: "bg-blue-100 text-blue-700",
  finished: "bg-green-100 text-green-700",
  want: "bg-muted text-muted-foreground",
};

export function BookCard({ book, selected, onClick }: BookCardProps) {
  const hasProgress = book.total_pages != null && book.total_pages > 0;
  const progress = hasProgress
    ? Math.min(100, Math.round(((book.progress_pages ?? 0) / book.total_pages!) * 100))
    : 0;

  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "w-full text-left rounded-lg p-3 transition-colors space-y-2 border",
        selected
          ? "bg-accent border-primary/40"
          : "bg-card border-border hover:bg-accent/40",
      ].join(" ")}
    >
      <div className="font-semibold text-foreground leading-snug text-sm">{book.title}</div>
      {book.author && (
        <div className="text-xs text-muted-foreground">{book.author}</div>
      )}
      <div className="flex items-center gap-2">
        <span className={`text-[11px] rounded px-1.5 py-0.5 font-medium ${STATUS_CLASS[book.status]}`}>
          {STATUS_LABEL[book.status]}
        </span>
        {hasProgress && (
          <span className="text-[11px] text-muted-foreground">
            {book.progress_pages ?? 0} / {book.total_pages}
          </span>
        )}
      </div>
      {hasProgress && (
        <div className="h-1 w-full bg-muted rounded-full overflow-hidden">
          <div
            className="h-full bg-primary rounded-full transition-all"
            style={{ width: `${progress}%` }}
          />
        </div>
      )}
    </button>
  );
}
