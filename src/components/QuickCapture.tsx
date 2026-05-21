import { useState, useRef, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Button } from "@/components/ui/button";
import type { InboxItem } from "@/types/inbox";
import { getNowIso } from "@/lib/tauri-api";

export function QuickCapture() {
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  async function handleSave() {
    if (!text.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      const item: InboxItem = {
        id: `inbox-${Date.now()}`,
        text: text.trim(),
        created_at: getNowIso(),
        processed: false,
      };
      await invoke("save_inbox_item", { item });
      await invoke("close_quick_capture");
    } catch (e) {
      setError(String(e));
      setSaving(false);
    }
  }

  async function handleCancel() {
    await invoke("close_quick_capture");
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter" && e.ctrlKey) handleSave();
    if (e.key === "Escape") handleCancel();
  }

  return (
    <div className="min-h-screen bg-card text-foreground p-4 flex flex-col gap-3">
      <p className="text-sm font-semibold text-foreground">Быстрая запись во Входящие</p>
      <textarea
        ref={textareaRef}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Запишите мысль, задачу, ссылку — что угодно"
        rows={4}
        disabled={saving}
        className="w-full rounded border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring resize-none"
      />
      <p className="text-xs text-muted-foreground -mt-1">Ctrl+Enter — сохранить · Esc — отмена</p>
      {error && <p className="text-xs text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button onClick={handleSave} disabled={saving || !text.trim()} className="flex-1">
          {saving ? "Сохраняю…" : "Сохранить"}
        </Button>
        <Button variant="outline" onClick={handleCancel} disabled={saving}>
          Отмена
        </Button>
      </div>
    </div>
  );
}
