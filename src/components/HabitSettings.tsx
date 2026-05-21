import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { HabitForm } from "@/components/HabitForm";
import { useSettingsStore } from "@/store/settingsStore";
import type { HabitDef, HabitSlot } from "@/types/day";

const SLOT_LABELS: Record<HabitSlot, string> = {
  morning:   "Утренние привычки",
  evening:   "Вечерние привычки",
  both:      "Обе (утро и вечер)",
  on_demand: "По требованию",
};

const SLOT_ORDER: HabitSlot[] = ["morning", "evening", "both", "on_demand"];

const TYPE_LABELS: Record<string, string> = {
  boolean:         "да/нет",
  duration_min_sec: "мин:сек",
  sets_reps:       "подходы×повт.",
};

interface HabitSettingsProps {
  embedded?: boolean;
}

export function HabitSettings({ embedded }: HabitSettingsProps = {}) {
  const { habitConfig, loaded, isLoading, error, load, saveConfig } = useSettingsStore();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<HabitDef | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!loaded) load();
  }, [loaded, load]);

  if (isLoading || !habitConfig) {
    return (
      <div className="flex items-center justify-center p-16">
        <p className="text-muted-foreground">Загрузка…</p>
      </div>
    );
  }

  async function toggleEnabled(id: string) {
    if (!habitConfig) return;
    const updated = habitConfig.morning_habits.map((h) =>
      h.id === id ? { ...h, enabled: !(h.enabled ?? true) } : h
    );
    setSaving(true);
    try {
      await saveConfig({ morning_habits: updated });
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveHabit(def: HabitDef) {
    if (!habitConfig) return;
    const exists = habitConfig.morning_habits.some((h) => h.id === def.id);
    const updated = exists
      ? habitConfig.morning_habits.map((h) => h.id === def.id ? def : h)
      : [...habitConfig.morning_habits, def];
    setSaving(true);
    try {
      await saveConfig({ morning_habits: updated });
      setFormOpen(false);
      setEditing(null);
    } finally {
      setSaving(false);
    }
  }

  function openAdd() {
    setEditing(null);
    setFormOpen(true);
  }

  function openEdit(def: HabitDef) {
    setEditing(def);
    setFormOpen(true);
  }

  const grouped = SLOT_ORDER.map((slot) => ({
    slot,
    habits: habitConfig.morning_habits.filter((h) => h.slot === slot),
  })).filter((g) => g.habits.length > 0);

  const inner = (
    <div className={embedded ? "space-y-8" : "max-w-md mx-auto px-4 py-8 space-y-8"}>
      {!embedded && (
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-semibold">Настройки привычек</h1>
          <Button size="sm" onClick={openAdd} disabled={saving}>
            + Добавить
          </Button>
        </div>
      )}
      {embedded && (
        <div className="flex items-center justify-between">
          <span />
          <Button size="sm" onClick={openAdd} disabled={saving}>
            + Добавить
          </Button>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-destructive bg-destructive/10 px-4 py-3">
          <p className="text-sm text-destructive">{error}</p>
        </div>
      )}

      {grouped.map(({ slot, habits }) => (
        <section key={slot}>
          <h2 className="text-sm font-medium text-muted-foreground mb-3 uppercase tracking-wide">
            {SLOT_LABELS[slot]}
          </h2>
          <div className="space-y-2">
            {habits.map((h) => {
              const enabled = h.enabled ?? true;
              return (
                <div
                  key={h.id}
                  className="flex items-center gap-3 rounded-lg border border-border bg-card px-4 py-3"
                >
                  <span className="text-xl w-7 text-center shrink-0">{h.icon}</span>
                  <div className="flex-1 min-w-0">
                    <p className={["text-sm font-medium truncate", !enabled ? "text-muted-foreground line-through" : ""].join(" ")}>
                      {h.name}
                    </p>
                    <p className="text-xs text-muted-foreground">{TYPE_LABELS[h.type] ?? h.type}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleEnabled(h.id)}
                    disabled={saving}
                    title={enabled ? "Отключить" : "Включить"}
                    className={[
                      "relative w-10 h-6 rounded-full transition-colors shrink-0",
                      enabled ? "bg-primary" : "bg-muted-foreground/30",
                      "disabled:opacity-50",
                    ].join(" ")}
                    aria-pressed={enabled}
                  >
                    <span
                      className={[
                        "absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform",
                        enabled ? "translate-x-4" : "translate-x-0",
                      ].join(" ")}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(h)}
                    disabled={saving}
                    className="text-xs text-muted-foreground hover:text-foreground px-2 py-1 rounded hover:bg-accent transition-colors shrink-0"
                  >
                    Изменить
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      ))}

      {habitConfig.morning_habits.length === 0 && (
        <p className="text-center text-muted-foreground py-8">
          Нет привычек. Нажмите «+ Добавить».
        </p>
      )}

      <HabitForm
        open={formOpen}
        initial={editing}
        onSave={handleSaveHabit}
        onClose={() => { setFormOpen(false); setEditing(null); }}
      />
    </div>
  );
  return inner;
}
