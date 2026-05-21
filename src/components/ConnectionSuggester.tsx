import { useState } from "react";
import type { FullNote, Connection, LinkCandidate } from "@/types/notes";
import { saveConnection, getNowIso } from "@/lib/tauri-api";

interface ConnectionSuggesterProps {
  sourceNote: FullNote;
  candidates: LinkCandidate[];
  onDone: () => void;
}

interface CandidateRowProps {
  candidate: LinkCandidate;
  sourceNote: FullNote;
  onLinked: () => void;
  onSkip: () => void;
}

function CandidateRow({ candidate, sourceNote, onLinked, onSkip }: CandidateRowProps) {
  const [showReason, setShowReason] = useState(false);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleLink() {
    if (!reason.trim()) { setError("Введите причину связи."); return; }
    setSaving(true);
    setError(null);
    try {
      const conn: Connection = {
        id: `conn-${Date.now()}`,
        from_id: sourceNote.id,
        to_id: candidate.note.id,
        reason: reason.trim(),
        created_at: getNowIso(),
        created_by: "claude_suggested",
      };
      await saveConnection(conn);
      onLinked();
    } catch (e) {
      setError(String(e));
      setSaving(false);
    }
  }

  const pct = Math.round(candidate.score * 100);

  return (
    <div className="border border-border rounded-lg p-3 space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          <div className="font-medium text-sm text-foreground truncate">
            «{candidate.note.title || "(без названия)"}»
          </div>
          <div className="text-xs text-muted-foreground">сходство: {pct}%</div>
        </div>
        {!showReason && (
          <div className="flex gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowReason(true)}
              className="text-xs px-2 py-1 bg-primary text-primary-foreground rounded hover:bg-primary/90"
            >
              Связать
            </button>
            <button
              type="button"
              onClick={onSkip}
              className="text-xs px-2 py-1 text-muted-foreground hover:text-foreground"
            >
              Пропустить
            </button>
          </div>
        )}
      </div>

      {showReason && (
        <div className="space-y-2">
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Причина связи…"
            autoFocus
            className="w-full px-2 py-1.5 text-sm bg-input border border-border rounded outline-none focus:ring-1 focus:ring-ring"
          />
          {error && <p className="text-xs text-destructive">{error}</p>}
          <div className="flex gap-2 justify-end">
            <button
              type="button"
              onClick={() => { setShowReason(false); setReason(""); setError(null); }}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              Отмена
            </button>
            <button
              type="button"
              onClick={handleLink}
              disabled={saving}
              className="text-xs px-2 py-1 bg-primary text-primary-foreground rounded hover:bg-primary/90 disabled:opacity-50"
            >
              {saving ? "Сохраняю…" : "Сохранить"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function ConnectionSuggester({ sourceNote, candidates, onDone }: ConnectionSuggesterProps) {
  const [remaining, setRemaining] = useState(candidates);

  function handleLinked(id: string) {
    setRemaining((r) => r.filter((c) => c.note.id !== id));
  }

  function handleSkip(id: string) {
    setRemaining((r) => r.filter((c) => c.note.id !== id));
  }

  if (remaining.length === 0) {
    return null;
  }

  return (
    <div className="border border-border bg-card rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Похожие заметки — возможно, стоит связать?</h3>
        <button
          type="button"
          onClick={onDone}
          className="text-xs text-muted-foreground hover:text-foreground"
        >
          Закрыть
        </button>
      </div>

      <div className="space-y-2">
        {remaining.map((c) => (
          <CandidateRow
            key={c.note.id}
            candidate={c}
            sourceNote={sourceNote}
            onLinked={() => handleLinked(c.note.id)}
            onSkip={() => handleSkip(c.note.id)}
          />
        ))}
      </div>
    </div>
  );
}
