import { useState } from "react";
import type { Scale, ScaleSlot } from "@/lib/tauri-api";

interface Props {
  initial?: Scale;
  stateOptions: { id: string; name: string }[];
  onSave: (scale: Scale) => Promise<void>;
  onCancel: () => void;
}

const SLOT_LABELS: Record<ScaleSlot, string> = {
  morning: "Утро",
  evening: "Вечер",
  on_demand: "По запросу",
};

function generateId(name: string): string {
  return name
    .toLowerCase()
    .replace(/[а-яёА-ЯЁ]/g, (c) => {
      const map: Record<string, string> = {
        а:"a",б:"b",в:"v",г:"g",д:"d",е:"e",ё:"yo",ж:"zh",з:"z",и:"i",й:"j",
        к:"k",л:"l",м:"m",н:"n",о:"o",п:"p",р:"r",с:"s",т:"t",у:"u",ф:"f",
        х:"h",ц:"ts",ч:"ch",ш:"sh",щ:"sch",ъ:"",ы:"y",ь:"",э:"e",ю:"yu",я:"ya",
      };
      return map[c] ?? c;
    })
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    || `scale_${Date.now()}`;
}

export function ScaleForm({ initial, stateOptions, onSave, onCancel }: Props) {
  const [name, setName] = useState(initial?.name ?? "");
  const [slot, setSlot] = useState<ScaleSlot>(initial?.slot ?? "morning");
  const [rangeMin, setRangeMin] = useState(initial?.range_min ?? 1);
  const [rangeMax, setRangeMax] = useState(initial?.range_max ?? 5);
  const [stateId, setStateId] = useState<string>(initial?.state_id ?? "");
  const [active, setActive] = useState(initial?.active ?? true);
  const [criteria, setCriteria] = useState<Record<string, string>>(
    initial?.criteria ?? {}
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function setCriterionKey(oldKey: string, newKey: string) {
    setCriteria((prev) => {
      const next: Record<string, string> = {};
      for (const [k, v] of Object.entries(prev)) {
        next[k === oldKey ? newKey : k] = v;
      }
      return next;
    });
  }

  function setCriterionValue(key: string, value: string) {
    setCriteria((prev) => ({ ...prev, [key]: value }));
  }

  function removeCriterion(key: string) {
    setCriteria((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  function addCriterion() {
    const nextKey = String(Object.keys(criteria).length + 1);
    setCriteria((prev) => ({ ...prev, [nextKey]: "" }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) { setError("Укажите название шкалы"); return; }
    if (rangeMin >= rangeMax) { setError("Минимум должен быть меньше максимума"); return; }
    setSaving(true);
    try {
      const scale: Scale = {
        id: initial?.id ?? generateId(name),
        name: name.trim(),
        slot,
        range_min: rangeMin,
        range_max: rangeMax,
        criteria,
        state_id: stateId || null,
        active,
      };
      await onSave(scale);
    } catch (e) {
      setError(String(e));
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50 p-4">
      <form
        onSubmit={handleSubmit}
        className="bg-card border border-border rounded-xl shadow-lg w-full max-w-md p-6 flex flex-col gap-4 max-h-[90vh] overflow-y-auto"
      >
        <h2 className="text-base font-semibold text-foreground">
          {initial ? "Редактировать шкалу" : "Новая шкала"}
        </h2>

        <div className="flex flex-col gap-1">
          <label className="text-sm text-muted-foreground">Название</label>
          <input
            className="border border-border rounded-lg px-3 py-2 text-sm bg-background"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Самочувствие"
            autoFocus
          />
        </div>

        <div className="flex gap-3">
          <div className="flex flex-col gap-1 flex-1">
            <label className="text-sm text-muted-foreground">Слот</label>
            <select
              className="border border-border rounded-lg px-3 py-2 text-sm bg-background"
              value={slot}
              onChange={(e) => setSlot(e.target.value as ScaleSlot)}
            >
              {(Object.keys(SLOT_LABELS) as ScaleSlot[]).map((s) => (
                <option key={s} value={s}>{SLOT_LABELS[s]}</option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1 w-20">
            <label className="text-sm text-muted-foreground">Мин</label>
            <input
              type="number"
              className="border border-border rounded-lg px-3 py-2 text-sm bg-background"
              value={rangeMin}
              onChange={(e) => setRangeMin(Number(e.target.value))}
            />
          </div>
          <div className="flex flex-col gap-1 w-20">
            <label className="text-sm text-muted-foreground">Макс</label>
            <input
              type="number"
              className="border border-border rounded-lg px-3 py-2 text-sm bg-background"
              value={rangeMax}
              onChange={(e) => setRangeMax(Number(e.target.value))}
            />
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <label className="text-sm text-muted-foreground">Состояние (необязательно)</label>
          <select
            className="border border-border rounded-lg px-3 py-2 text-sm bg-background"
            value={stateId}
            onChange={(e) => setStateId(e.target.value)}
          >
            <option value="">— не привязана —</option>
            {stateOptions.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <label className="text-sm text-muted-foreground">Критерии оценок</label>
            <button
              type="button"
              onClick={addCriterion}
              className="text-xs text-primary hover:underline"
            >
              + Добавить
            </button>
          </div>
          {Object.entries(criteria).map(([key, value]) => (
            <div key={key} className="flex gap-2 items-center">
              <input
                className="border border-border rounded-lg px-2 py-1.5 text-sm bg-background w-14 text-center"
                value={key}
                onChange={(e) => setCriterionKey(key, e.target.value)}
                placeholder="1"
              />
              <input
                className="border border-border rounded-lg px-2 py-1.5 text-sm bg-background flex-1"
                value={value}
                onChange={(e) => setCriterionValue(key, e.target.value)}
                placeholder="Описание"
              />
              <button
                type="button"
                onClick={() => removeCriterion(key)}
                className="text-muted-foreground hover:text-destructive text-lg leading-none"
              >
                ×
              </button>
            </div>
          ))}
        </div>

        <label className="flex items-center gap-2 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={active}
            onChange={(e) => setActive(e.target.checked)}
            className="rounded"
          />
          <span className="text-foreground">Активна</span>
        </label>

        {error && <p className="text-destructive text-sm">{error}</p>}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-sm rounded-lg border border-border hover:bg-muted"
          >
            Отмена
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-sm rounded-lg bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            {saving ? "Сохранение…" : "Сохранить"}
          </button>
        </div>
      </form>
    </div>
  );
}
