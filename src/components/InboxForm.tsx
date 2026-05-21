import { useState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";

interface InboxFormProps {
  open: boolean;
  onSave: (text: string) => void;
  onClose: () => void;
}

export function InboxForm({ open, onSave, onClose }: InboxFormProps) {
  const [text, setText] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (open) {
      setText("");
      setTimeout(() => textareaRef.current?.focus(), 0);
    }
  }, [open]);

  if (!open) return null;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    onSave(text.trim());
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter" && e.ctrlKey) {
      if (text.trim()) onSave(text.trim());
    }
    if (e.key === "Escape") onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="fixed inset-0 bg-black/40" onClick={onClose} />
      <div className="relative z-10 bg-card border border-border rounded-lg p-6 w-full max-w-sm mx-4 shadow-xl">
        <h2 className="text-base font-semibold mb-4">Добавить во Входящие</h2>
        <form onSubmit={handleSubmit} className="space-y-4">
          <textarea
            ref={textareaRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Запишите мысль, задачу, ссылку — что угодно"
            rows={4}
            className="w-full rounded border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring resize-none"
          />
          <p className="text-xs text-muted-foreground -mt-2">Ctrl+Enter для сохранения</p>
          <div className="flex gap-2">
            <Button type="submit" className="flex-1" disabled={!text.trim()}>
              Сохранить
            </Button>
            <Button type="button" variant="outline" onClick={onClose}>
              Отмена
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
