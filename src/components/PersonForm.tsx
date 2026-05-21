import { useState } from "react";
import type { Person } from "@/types/objects";
import { savePerson, deletePerson } from "@/lib/tauri-api";

interface PersonFormProps {
  person?: Person;
  onSave: (person: Person) => void;
  onDelete: (id: string) => void;
  onCancel: () => void;
}

export function PersonForm({ person, onSave, onDelete, onCancel }: PersonFormProps) {
  const isEdit = !!person?.id;

  const [name, setName] = useState(person?.name ?? "");
  const [howMet, setHowMet] = useState(person?.how_met ?? "");
  const [birthday, setBirthday] = useState(person?.birthday ?? "");
  const [interests, setInterests] = useState<string[]>(person?.interests ?? []);
  const [interestInput, setInterestInput] = useState("");
  const [interactions, setInteractions] = useState(person?.interactions ?? "");
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function addInterest() {
    const v = interestInput.trim();
    if (v && !interests.includes(v)) {
      setInterests([...interests, v]);
    }
    setInterestInput("");
  }

  function handleInterestKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      addInterest();
    }
  }

  function removeInterest(interest: string) {
    setInterests(interests.filter((i) => i !== interest));
  }

  async function handleSave() {
    if (!name.trim()) {
      setError("Введите имя.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const payload: Person = {
        id: person?.id ?? "",
        name: name.trim(),
        how_met: howMet.trim(),
        birthday: birthday || undefined,
        interests,
        created_at: person?.created_at ?? "",
        updated_at: "",
        interactions: interactions.trim(),
      };
      const saved = await savePerson(payload);
      onSave(saved);
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!person?.id) return;
    setSaving(true);
    try {
      await deletePerson(person.id);
      onDelete(person.id);
    } catch (e) {
      setError(String(e));
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <h2 className="font-semibold text-base">
        {isEdit ? "Редактировать" : "Новый человек"}
      </h2>

      {/* Имя */}
      <div className="space-y-1">
        <label className="text-xs font-medium text-muted-foreground">Имя *</label>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Имя Фамилия"
          className="w-full px-3 py-2 text-sm bg-input border border-border rounded-md outline-none focus:ring-1 focus:ring-ring"
        />
      </div>

      {/* Как познакомились */}
      <div className="space-y-1">
        <label className="text-xs font-medium text-muted-foreground">Как познакомились</label>
        <input
          type="text"
          value={howMet}
          onChange={(e) => setHowMet(e.target.value)}
          placeholder="Конференция, работа, общий друг…"
          className="w-full px-3 py-2 text-sm bg-input border border-border rounded-md outline-none focus:ring-1 focus:ring-ring"
        />
      </div>

      {/* День рождения */}
      <div className="space-y-1">
        <label className="text-xs font-medium text-muted-foreground">День рождения</label>
        <input
          type="date"
          value={birthday}
          onChange={(e) => setBirthday(e.target.value)}
          className="w-full px-3 py-2 text-sm bg-input border border-border rounded-md outline-none focus:ring-1 focus:ring-ring"
        />
      </div>

      {/* Интересы */}
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-muted-foreground">Интересы</label>
        <div className="flex gap-2">
          <input
            type="text"
            value={interestInput}
            onChange={(e) => setInterestInput(e.target.value)}
            onKeyDown={handleInterestKey}
            placeholder="Добавить интерес → Enter"
            className="flex-1 px-3 py-2 text-sm bg-input border border-border rounded-md outline-none focus:ring-1 focus:ring-ring"
          />
          <button
            type="button"
            onClick={addInterest}
            className="px-3 py-2 text-sm bg-muted border border-border rounded-md hover:bg-accent transition-colors"
          >
            +
          </button>
        </div>
        {interests.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {interests.map((interest) => (
              <span
                key={interest}
                className="inline-flex items-center gap-1 text-xs bg-muted text-muted-foreground rounded px-2 py-0.5"
              >
                {interest}
                <button
                  type="button"
                  onClick={() => removeInterest(interest)}
                  className="text-muted-foreground/60 hover:text-destructive transition-colors"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* История взаимодействий */}
      <div className="space-y-1">
        <label className="text-xs font-medium text-muted-foreground">
          История взаимодействий
        </label>
        <textarea
          value={interactions}
          onChange={(e) => setInteractions(e.target.value)}
          placeholder={"- **2026-01-10**: Встреча, обсудили..."}
          rows={6}
          className="w-full px-3 py-2 text-sm bg-input border border-border rounded-md outline-none focus:ring-1 focus:ring-ring resize-y font-mono"
        />
      </div>

      {error && <p className="text-xs text-destructive">{error}</p>}

      {/* Кнопки */}
      <div className="flex items-center justify-between pt-1">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="px-4 py-2 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 transition-colors disabled:opacity-50"
          >
            {saving ? "Сохраняю…" : "Сохранить"}
          </button>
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
