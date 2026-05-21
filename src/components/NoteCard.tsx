import type { FullNote } from "@/types/notes";

interface NoteCardProps {
  note: FullNote;
  onClick: () => void;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
}

export function NoteCard({ note, onClick }: NoteCardProps) {
  const preview = note.body.slice(0, 120).trimEnd();
  const truncated = note.body.length > 120;

  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full text-left bg-card border border-border rounded-lg p-4 hover:bg-accent/30 transition-colors space-y-1"
    >
      <div className="text-xs text-muted-foreground">{formatDate(note.updated_at)}</div>
      <div className="font-semibold text-foreground leading-snug">
        {note.title || <span className="italic text-muted-foreground">Без названия</span>}
      </div>
      {note.tags.length > 0 && (
        <div className="flex flex-wrap gap-1 pt-0.5">
          {note.tags.map((tag) => (
            <span
              key={tag}
              className="text-[11px] bg-muted text-muted-foreground rounded px-1.5 py-0.5"
            >
              #{tag}
            </span>
          ))}
        </div>
      )}
      {preview && (
        <div className="text-sm text-muted-foreground leading-relaxed">
          {preview}{truncated ? "…" : ""}
        </div>
      )}
    </button>
  );
}
