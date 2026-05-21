import { useState, useEffect } from "react";
import type { Scale } from "@/lib/tauri-api";
import { listScales, saveScale, deleteScale } from "@/lib/tauri-api";
import { listStates } from "@/lib/tauri-api";
import { ScaleForm } from "@/components/ScaleForm";

const SLOT_LABELS: Record<string, string> = {
  morning: "Утро",
  evening: "Вечер",
  on_demand: "По запросу",
};

export function ScalesScreen() {
  const [scales, setScales] = useState<Scale[]>([]);
  const [stateOptions, setStateOptions] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Scale | null | "new">(null);
  const [error, setError] = useState("");

  async function load() {
    setLoading(true);
    try {
      const [loaded, states] = await Promise.all([listScales(), listStates()]);
      setScales(loaded);
      setStateOptions(states.map((s) => ({ id: s.id, name: s.name })));
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  async function handleSave(scale: Scale) {
    await saveScale(scale);
    setEditing(null);
    await load();
  }

  async function handleDelete(id: string) {
    if (!confirm("Удалить шкалу? Данные оценок в днях сохранятся.")) return;
    try {
      await deleteScale(id);
      await load();
    } catch (e) {
      setError(String(e));
    }
  }

  return (
    <div className="p-4 max-w-2xl mx-auto flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-foreground">Шкалы оценок</h2>
        <button
          type="button"
          onClick={() => setEditing("new")}
          className="text-sm px-3 py-1.5 rounded-lg bg-primary text-primary-foreground hover:opacity-90"
        >
          + Добавить
        </button>
      </div>

      {error && (
        <p className="text-destructive text-sm bg-destructive/10 rounded-lg px-3 py-2">{error}</p>
      )}

      {loading ? (
        <p className="text-muted-foreground text-sm">Загрузка…</p>
      ) : scales.length === 0 ? (
        <p className="text-muted-foreground text-sm">Нет шкал. Нажмите «+ Добавить».</p>
      ) : (
        <div className="flex flex-col gap-2">
          {scales.map((scale) => (
            <div
              key={scale.id}
              className="bg-card border border-border rounded-xl p-4 flex flex-col gap-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex flex-col gap-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-sm text-foreground">{scale.name}</span>
                    {!scale.active && (
                      <span className="text-xs px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                        неактивна
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {SLOT_LABELS[scale.slot] ?? scale.slot} · {scale.range_min}–{scale.range_max}
                    {scale.state_id ? ` · ${scale.state_id}` : ""}
                  </span>
                </div>
                <div className="flex gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setEditing(scale)}
                    className="text-xs text-muted-foreground hover:text-foreground"
                  >
                    Изменить
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(scale.id)}
                    className="text-xs text-muted-foreground hover:text-destructive"
                  >
                    Удалить
                  </button>
                </div>
              </div>
              {Object.keys(scale.criteria).length > 0 && (
                <div className="flex flex-col gap-0.5 border-t border-border pt-2">
                  {Object.entries(scale.criteria)
                    .sort(([a], [b]) => Number(a) - Number(b))
                    .map(([k, v]) => (
                      <div key={k} className="flex gap-2 text-xs text-muted-foreground">
                        <span className="font-mono w-4 shrink-0">{k}</span>
                        <span>{v}</span>
                      </div>
                    ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {editing !== null && (
        <ScaleForm
          initial={editing === "new" ? undefined : editing}
          stateOptions={stateOptions}
          onSave={handleSave}
          onCancel={() => setEditing(null)}
        />
      )}
    </div>
  );
}
