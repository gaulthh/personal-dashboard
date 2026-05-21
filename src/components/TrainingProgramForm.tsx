import { useState } from "react";
import type { TrainingProgram, Exercise, ProgramVersion } from "@/types/objects";
import { saveTrainingProgram, deleteTrainingProgram, getTodayIso } from "@/lib/tauri-api";

interface TrainingProgramFormProps {
  program?: TrainingProgram;
  onSave: (program: TrainingProgram) => void;
  onDelete: (id: string) => void;
  onCancel: () => void;
}

function emptyExercise(): Exercise {
  return { name: "", sets: undefined, reps: undefined, duration_sec: undefined };
}

function currentExercises(program?: TrainingProgram): Exercise[] {
  if (!program) return [emptyExercise()];
  const cur = program.versions.find((v) => v.version === program.current_version);
  return cur && cur.exercises.length > 0 ? [...cur.exercises] : [emptyExercise()];
}

const DAYS = [
  { key: "mon", label: "Пн" },
  { key: "tue", label: "Вт" },
  { key: "wed", label: "Ср" },
  { key: "thu", label: "Чт" },
  { key: "fri", label: "Пт" },
  { key: "sat", label: "Сб" },
  { key: "sun", label: "Вс" },
];

export function TrainingProgramForm({ program, onSave, onDelete, onCancel }: TrainingProgramFormProps) {
  const isEdit = !!program?.id;
  const [name, setName] = useState(program?.name ?? "");
  const [exercises, setExercises] = useState<Exercise[]>(currentExercises(program));
  const [scheduledDays, setScheduledDays] = useState<string[]>(program?.scheduled_days ?? []);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [prevExpanded, setPrevExpanded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pastVersions = (program?.versions ?? []).filter(
    (v) => v.version < (program?.current_version ?? 1)
  );

  function updateExercise(index: number, field: keyof Exercise, value: string) {
    setExercises((prev) => {
      const next = [...prev];
      if (field === "name") {
        next[index] = { ...next[index], name: value };
      } else {
        const num = value === "" ? undefined : Number(value);
        next[index] = { ...next[index], [field]: num };
      }
      return next;
    });
  }

  function addExercise() {
    setExercises((prev) => [...prev, emptyExercise()]);
  }

  function removeExercise(index: number) {
    setExercises((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleSave(newVersion: boolean) {
    if (!name.trim()) {
      setError("Введите название.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const cleanExercises = exercises.filter((e) => e.name.trim() !== "");
      let versions: ProgramVersion[];
      let currentVersion: number;

      if (!program) {
        currentVersion = 1;
        versions = [{ version: 1, since: getTodayIso(), exercises: cleanExercises }];
      } else if (newVersion) {
        currentVersion = program.current_version + 1;
        versions = [
          ...program.versions,
          { version: currentVersion, since: getTodayIso(), exercises: cleanExercises },
        ];
      } else {
        currentVersion = program.current_version;
        versions = program.versions.map((v) =>
          v.version === currentVersion ? { ...v, exercises: cleanExercises } : v
        );
      }

      const payload: TrainingProgram = {
        id: program?.id ?? "",
        name: name.trim(),
        current_version: currentVersion,
        versions,
        created_at: program?.created_at ?? "",
        updated_at: "",
        execution_log: program?.execution_log ?? "",
        scheduled_days: scheduledDays,
      };
      const saved = await saveTrainingProgram(payload);
      onSave(saved);
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!program?.id) return;
    setSaving(true);
    try {
      await deleteTrainingProgram(program.id);
      onDelete(program.id);
    } catch (e) {
      setError(String(e));
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <h2 className="font-semibold text-base">
        {isEdit ? "Редактировать программу" : "Новая программа"}
      </h2>

      {/* Название */}
      <div className="space-y-1">
        <label className="text-xs font-medium text-muted-foreground">Название *</label>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Силовая A"
          className="w-full px-3 py-2 text-sm bg-input border border-border rounded-md outline-none focus:ring-1 focus:ring-ring"
        />
      </div>

      {/* Расписание: дни недели */}
      <div className="space-y-1">
        <label className="text-xs font-medium text-muted-foreground">Расписание (дни недели)</label>
        <div className="flex gap-1.5 flex-wrap">
          {DAYS.map(({ key, label }) => {
            const active = scheduledDays.includes(key);
            return (
              <button
                key={key}
                type="button"
                onClick={() =>
                  setScheduledDays((prev) =>
                    active ? prev.filter((d) => d !== key) : [...prev, key]
                  )
                }
                className={[
                  "w-9 h-8 rounded text-xs font-medium transition-colors border",
                  active
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-background text-muted-foreground border-border hover:bg-accent",
                ].join(" ")}
              >
                {label}
              </button>
            );
          })}
        </div>
        {scheduledDays.length === 0 && (
          <p className="text-xs text-muted-foreground/70">Не выбрано — напоминание не показывается</p>
        )}
      </div>

      {/* Упражнения текущей версии */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="text-xs font-medium text-muted-foreground">
            Упражнения{isEdit ? ` (v${program!.current_version})` : ""}
          </label>
        </div>

        <div className="border border-border rounded-md overflow-hidden">
          <table className="w-full text-xs">
            <thead className="bg-muted">
              <tr>
                <th className="text-left px-2 py-1.5 text-muted-foreground font-medium">Упражнение</th>
                <th className="text-center px-2 py-1.5 text-muted-foreground font-medium w-14">Подх.</th>
                <th className="text-center px-2 py-1.5 text-muted-foreground font-medium w-14">Повт.</th>
                <th className="text-center px-2 py-1.5 text-muted-foreground font-medium w-16">Сек.</th>
                <th className="w-6" />
              </tr>
            </thead>
            <tbody>
              {exercises.map((ex, i) => (
                <tr key={i} className="border-t border-border">
                  <td className="px-2 py-1">
                    <input
                      type="text"
                      value={ex.name}
                      onChange={(e) => updateExercise(i, "name", e.target.value)}
                      placeholder="Название"
                      className="w-full bg-transparent outline-none text-xs"
                    />
                  </td>
                  <td className="px-2 py-1">
                    <input
                      type="number"
                      min={0}
                      value={ex.sets ?? ""}
                      onChange={(e) => updateExercise(i, "sets", e.target.value)}
                      className="w-full bg-transparent outline-none text-xs text-center"
                    />
                  </td>
                  <td className="px-2 py-1">
                    <input
                      type="number"
                      min={0}
                      value={ex.reps ?? ""}
                      onChange={(e) => updateExercise(i, "reps", e.target.value)}
                      className="w-full bg-transparent outline-none text-xs text-center"
                    />
                  </td>
                  <td className="px-2 py-1">
                    <input
                      type="number"
                      min={0}
                      value={ex.duration_sec ?? ""}
                      onChange={(e) => updateExercise(i, "duration_sec", e.target.value)}
                      className="w-full bg-transparent outline-none text-xs text-center"
                    />
                  </td>
                  <td className="px-1 py-1 text-center">
                    <button
                      type="button"
                      onClick={() => removeExercise(i)}
                      className="text-muted-foreground/60 hover:text-destructive transition-colors"
                    >
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button
          type="button"
          onClick={addExercise}
          className="text-xs text-muted-foreground hover:text-foreground transition-colors"
        >
          + Добавить упражнение
        </button>
      </div>

      {/* История выполнений (read-only) */}
      {isEdit && (
        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground">
            История выполнений (только чтение)
          </label>
          <textarea
            value={program!.execution_log}
            readOnly
            rows={4}
            className="w-full px-3 py-2 text-sm bg-muted border border-border rounded-md outline-none resize-y font-mono text-muted-foreground"
          />
        </div>
      )}

      {/* Предыдущие версии */}
      {pastVersions.length > 0 && (
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => setPrevExpanded((v) => !v)}
            className="text-xs text-muted-foreground hover:text-foreground transition-colors flex items-center gap-1"
          >
            <span>{prevExpanded ? "▾" : "▸"}</span>
            Предыдущие версии ({pastVersions.length})
          </button>
          {prevExpanded && (
            <div className="space-y-3 pt-1">
              {[...pastVersions].reverse().map((pv) => (
                <div key={pv.version} className="border border-border rounded-md p-3 space-y-1.5">
                  <div className="text-xs font-medium text-muted-foreground">
                    Версия {pv.version} — с {pv.since}
                  </div>
                  {pv.exercises.length === 0 ? (
                    <div className="text-xs text-muted-foreground">Нет упражнений</div>
                  ) : (
                    <ul className="space-y-0.5">
                      {pv.exercises.map((ex, i) => (
                        <li key={i} className="text-xs text-foreground">
                          {ex.name}
                          {ex.sets != null && ex.reps != null
                            ? ` — ${ex.sets}×${ex.reps}`
                            : ex.duration_sec != null
                            ? ` — ${ex.duration_sec}с`
                            : ""}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {error && <p className="text-xs text-destructive">{error}</p>}

      {/* Кнопки */}
      <div className="flex items-center justify-between pt-1">
        <div className="flex gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => handleSave(false)}
            disabled={saving}
            className="px-4 py-2 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 transition-colors disabled:opacity-50"
          >
            {saving ? "Сохраняю…" : "Сохранить"}
          </button>
          {isEdit && (
            <button
              type="button"
              onClick={() => handleSave(true)}
              disabled={saving}
              className="px-4 py-2 text-sm bg-muted border border-border text-foreground rounded-md hover:bg-accent transition-colors disabled:opacity-50"
            >
              Новая версия
            </button>
          )}
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="px-4 py-2 text-sm bg-muted text-foreground rounded-md hover:bg-accent transition-colors disabled:opacity-50"
          >
            Отмена
          </button>
        </div>

        {isEdit && !confirmDelete && (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="text-xs text-destructive hover:underline"
          >
            Удалить
          </button>
        )}
        {isEdit && confirmDelete && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-destructive">Удалить?</span>
            <button
              type="button"
              onClick={handleDelete}
              disabled={saving}
              className="text-xs text-destructive border border-destructive/40 rounded px-2 py-0.5 hover:bg-destructive/10 transition-colors"
            >
              Да
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="text-xs text-muted-foreground hover:underline"
            >
              Нет
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
