import { useState, useEffect } from "react";
import type { Book, TrainingProgram } from "@/types/objects";
import { listBooks, listTrainingPrograms, logTrainingSession, logReadingSession } from "@/lib/tauri-api";

interface DailyObjectsSectionProps {
  currentDate: string;
}

export function DailyObjectsSection({ currentDate }: DailyObjectsSectionProps) {
  const [books, setBooks] = useState<Book[]>([]);
  const [programs, setPrograms] = useState<TrainingProgram[]>([]);
  const [loaded, setLoaded] = useState(false);

  // Training state
  const [selectedProgramId, setSelectedProgramId] = useState("");
  const [trainingNotes, setTrainingNotes] = useState("");
  const [trainingSaving, setTrainingSaving] = useState(false);
  const [trainingSaved, setTrainingSaved] = useState(false);
  const [trainingError, setTrainingError] = useState<string | null>(null);

  // Reading state
  const [selectedBookId, setSelectedBookId] = useState("");
  const [pagesRead, setPagesRead] = useState("");
  const [readingSaving, setReadingSaving] = useState(false);
  const [readingSaved, setReadingSaved] = useState(false);
  const [readingError, setReadingError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([listBooks(), listTrainingPrograms()])
      .then(([bks, prgs]) => {
        const reading = bks.filter((b) => b.status === "reading");
        setBooks(reading);
        setPrograms(prgs);
        if (reading.length > 0) setSelectedBookId(reading[0].id);
        if (prgs.length > 0) setSelectedProgramId(prgs[0].id);
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
  }, []);

  if (!loaded) return null;
  if (books.length === 0 && programs.length === 0) return null;

  async function handleLogTraining() {
    if (!selectedProgramId) return;
    setTrainingSaving(true);
    setTrainingError(null);
    try {
      await logTrainingSession(selectedProgramId, currentDate, trainingNotes.trim());
      setTrainingSaved(true);
      setTrainingNotes("");
    } catch (e) {
      setTrainingError(String(e));
    } finally {
      setTrainingSaving(false);
    }
  }

  async function handleLogReading() {
    if (!selectedBookId || !pagesRead) return;
    const pages = Number(pagesRead);
    if (!pages || pages <= 0) return;
    setReadingSaving(true);
    setReadingError(null);
    try {
      await logReadingSession(selectedBookId, currentDate, pages);
      setReadingSaved(true);
      setPagesRead("");
    } catch (e) {
      setReadingError(String(e));
    } finally {
      setReadingSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <p className="font-medium text-foreground">Что делал сегодня</p>

      <div className="rounded-lg border border-border bg-card p-4 space-y-4">

        {/* Тренировка */}
        {programs.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">Тренировался?</p>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={selectedProgramId}
                onChange={(e) => {
                  setSelectedProgramId(e.target.value);
                  setTrainingSaved(false);
                }}
                className="px-3 py-2 text-sm bg-input border border-border rounded-md outline-none focus:ring-1 focus:ring-ring"
              >
                {programs.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
              <input
                type="text"
                value={trainingNotes}
                onChange={(e) => setTrainingNotes(e.target.value)}
                placeholder="Заметки (опционально)"
                disabled={trainingSaved}
                className="flex-1 min-w-0 px-3 py-2 text-sm bg-input border border-border rounded-md outline-none focus:ring-1 focus:ring-ring disabled:opacity-50"
              />
              {trainingSaved ? (
                <span className="text-sm text-green-700 font-medium whitespace-nowrap">Записано ✓</span>
              ) : (
                <button
                  type="button"
                  onClick={handleLogTraining}
                  disabled={trainingSaving || !selectedProgramId}
                  className="px-3 py-2 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 transition-colors disabled:opacity-50 whitespace-nowrap"
                >
                  {trainingSaving ? "…" : "✓ Записать"}
                </button>
              )}
            </div>
            {trainingError && <p className="text-xs text-destructive">{trainingError}</p>}
          </div>
        )}

        {/* Чтение */}
        {books.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">Что читал?</p>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={selectedBookId}
                onChange={(e) => {
                  setSelectedBookId(e.target.value);
                  setReadingSaved(false);
                }}
                className="px-3 py-2 text-sm bg-input border border-border rounded-md outline-none focus:ring-1 focus:ring-ring"
              >
                {books.map((b) => (
                  <option key={b.id} value={b.id}>{b.title}</option>
                ))}
              </select>
              <div className="flex items-center gap-1.5">
                <span className="text-sm text-muted-foreground whitespace-nowrap">Страниц:</span>
                <input
                  type="number"
                  min={1}
                  value={pagesRead}
                  onChange={(e) => setPagesRead(e.target.value)}
                  placeholder="0"
                  disabled={readingSaved}
                  className="w-20 px-3 py-2 text-sm bg-input border border-border rounded-md outline-none focus:ring-1 focus:ring-ring disabled:opacity-50"
                />
              </div>
              {readingSaved ? (
                <span className="text-sm text-green-700 font-medium whitespace-nowrap">Записано ✓</span>
              ) : (
                <button
                  type="button"
                  onClick={handleLogReading}
                  disabled={readingSaving || !selectedBookId || !pagesRead}
                  className="px-3 py-2 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 transition-colors disabled:opacity-50 whitespace-nowrap"
                >
                  {readingSaving ? "…" : "✓ Записать"}
                </button>
              )}
            </div>
            {readingError && <p className="text-xs text-destructive">{readingError}</p>}
          </div>
        )}

      </div>
    </div>
  );
}
