import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { EmojiPickerButton } from "@/components/EmojiPickerButton";
import type { HabitDef, HabitType, HabitSlot } from "@/types/day";

const HABIT_TYPES: { value: HabitType; label: string }[] = [
  { value: "boolean",        label: "Да/нет" },
  { value: "duration_min_sec", label: "Длительность (мин:сек)" },
  { value: "sets_reps",      label: "Подходы × Повторения" },
];

const HABIT_SLOTS: { value: HabitSlot; label: string }[] = [
  { value: "morning",   label: "Утренний" },
  { value: "evening",   label: "Вечерний" },
  { value: "both",      label: "Оба" },
  { value: "on_demand", label: "По требованию" },
];

interface HabitFormProps {
  open: boolean;
  initial?: HabitDef | null;
  onSave: (def: HabitDef) => void;
  onClose: () => void;
}

export function HabitForm({ open, initial, onSave, onClose }: HabitFormProps) {
  const [name, setName]   = useState("");
  const [icon, setIcon]   = useState("✅");
  const [type, setType]   = useState<HabitType>("boolean");
  const [slot, setSlot]   = useState<HabitSlot>("morning");

  useEffect(() => {
    if (open) {
      setName(initial?.name ?? "");
      setIcon(initial?.icon ?? "✅");
      setType(initial?.type ?? "boolean");
      setSlot(initial?.slot ?? "morning");
    }
  }, [open, initial]);

  if (!open) return null;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const id = initial?.id ?? `habit-${Date.now()}`;
    onSave({
      id,
      name: name.trim(),
      icon: icon.trim() || "✅",
      type,
      slot,
      enabled: initial?.enabled ?? true,
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="fixed inset-0 bg-black/40" onClick={onClose} />
      <div className="relative z-10 bg-card border border-border rounded-lg p-6 w-full max-w-sm mx-4 shadow-xl">
        <h2 className="text-base font-semibold mb-4">
          {initial ? "Изменить привычку" : "Добавить привычку"}
        </h2>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex gap-3">
            <div className="w-20">
              <EmojiPickerButton value={icon} onChange={setIcon} label="Иконка" />
            </div>
            <div className="flex-1">
              <label className="text-xs text-muted-foreground mb-1 block">Название</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Например: Медитация"
                className="w-full rounded border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                required
                autoFocus
              />
            </div>
          </div>

          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Тип</label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as HabitType)}
              className="w-full rounded border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
            >
              {HABIT_TYPES.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Слот</label>
            <select
              value={slot}
              onChange={(e) => setSlot(e.target.value as HabitSlot)}
              className="w-full rounded border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
            >
              {HABIT_SLOTS.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
          </div>

          <div className="flex gap-2 pt-2">
            <Button type="submit" className="flex-1">
              {initial ? "Сохранить" : "Добавить"}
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
