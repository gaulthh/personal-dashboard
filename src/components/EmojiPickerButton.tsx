import { useState, useRef, useEffect, useSyncExternalStore } from "react";
import EmojiPicker, { EmojiStyle, Theme } from "emoji-picker-react";

interface EmojiPickerButtonProps {
  value: string;
  onChange: (emoji: string) => void;
  label?: string;
}

function subscribeDarkClass(callback: () => void): () => void {
  if (typeof document === "undefined") return () => {};
  const obs = new MutationObserver(callback);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => obs.disconnect();
}

function getDarkClassSnapshot(): boolean {
  if (typeof document === "undefined") return false;
  return document.documentElement.classList.contains("dark");
}

export function EmojiPickerButton({ value, onChange, label }: EmojiPickerButtonProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const isDark = useSyncExternalStore(subscribeDarkClass, getDarkClassSnapshot, () => false);

  useEffect(() => {
    if (!open) return;
    function onMouseDown(e: MouseEvent) {
      if (!containerRef.current) return;
      if (!containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="relative" ref={containerRef}>
      {label && (
        <label className="text-xs text-muted-foreground mb-1 block">{label}</label>
      )}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full rounded border border-border bg-background px-2 py-2 text-center text-lg hover:bg-accent focus:outline-none focus:ring-1 focus:ring-ring"
        aria-label="Выбрать эмодзи"
      >
        {value || "🙂"}
      </button>
      {open && (
        <div className="absolute z-50 mt-1 left-0 shadow-xl rounded-md overflow-hidden">
          <EmojiPicker
            onEmojiClick={(data) => {
              onChange(data.emoji);
              setOpen(false);
            }}
            theme={isDark ? Theme.DARK : Theme.LIGHT}
            emojiStyle={EmojiStyle.NATIVE}
            searchPlaceholder="Поиск эмодзи..."
            previewConfig={{ showPreview: false }}
            skinTonesDisabled
            lazyLoadEmojis
            width={320}
            height={400}
          />
        </div>
      )}
    </div>
  );
}
