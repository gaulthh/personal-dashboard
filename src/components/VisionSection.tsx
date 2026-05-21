import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { readVision, saveVision } from "@/lib/tauri-api";

export function VisionSection() {
  const [body, setBody] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    readVision()
      .then((v) => setBody(v?.body ?? ""))
      .catch(() => setBody(""));
  }, []);

  function startEdit() {
    setDraft(body ?? "");
    setEditing(true);
    setTimeout(() => textareaRef.current?.focus(), 0);
  }

  async function handleSave() {
    setSaving(true);
    try {
      await saveVision(draft);
      setBody(draft);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  }

  if (body === null) {
    return <div className="text-xs text-muted-foreground">Загрузка…</div>;
  }

  return (
    <div className="rounded-lg border border-border bg-card overflow-hidden">
      <div className="px-4 py-3 flex items-center justify-between gap-3">
        <p className="font-medium text-foreground">Видение</p>
        {!editing && (
          <button
            type="button"
            onClick={startEdit}
            className="text-xs text-muted-foreground hover:text-foreground px-2 py-1 rounded hover:bg-accent transition-colors shrink-0"
          >
            {body ? "Изменить" : "Написать"}
          </button>
        )}
      </div>

      {editing ? (
        <div className="border-t border-border px-4 pb-4 pt-3 space-y-3">
          <textarea
            ref={textareaRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={6}
            placeholder="Кем я становлюсь, чем хочу заниматься, куда движусь…"
            className="w-full rounded border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring resize-none"
          />
          <div className="flex gap-2">
            <Button size="sm" onClick={handleSave} disabled={saving}>
              {saving ? "Сохранение…" : "Сохранить"}
            </Button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="text-xs text-muted-foreground hover:text-foreground transition-colors px-2 py-1"
            >
              Отмена
            </button>
          </div>
        </div>
      ) : body ? (
        <div className="border-t border-border px-4 py-3">
          <p className="text-sm text-foreground whitespace-pre-wrap">{body}</p>
        </div>
      ) : (
        <div className="border-t border-border px-4 py-3">
          <p className="text-sm text-muted-foreground italic">
            Видение не задано. Нажмите «Написать», чтобы описать, кем вы становитесь и куда движетесь.
          </p>
        </div>
      )}
    </div>
  );
}
