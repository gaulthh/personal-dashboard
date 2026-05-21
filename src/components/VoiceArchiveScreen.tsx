import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { Button } from "@/components/ui/button";
import {
  listVoiceArchive,
  importAudioFiles,
  importAudioFolder,
  searchVoiceArchive,
  readVoiceTranscript,
  transcribeArchiveFile,
  readAudioBase64,
  type VoiceEntry,
  type ImportResult,
} from "@/lib/tauri-api";

const AUDIO_MIME: Record<string, string> = {
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  aac: "audio/aac",
  ogg: "audio/ogg",
  opus: "audio/ogg; codecs=opus",
  flac: "audio/flac",
  wma: "audio/x-ms-wma",
};

const MONTH_NAMES = [
  "", "Январь", "Февраль", "Март", "Апрель", "Май", "Июнь",
  "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь",
];

function formatBytes(bytes: number | null): string {
  if (bytes === null) return "";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

type MonthGroup = { monthKey: string; label: string; entries: VoiceEntry[] };
type YearGroup  = { year: string; months: MonthGroup[]; total: number };

function buildTree(entries: VoiceEntry[]): YearGroup[] {
  const yearMap = new Map<string, Map<string, VoiceEntry[]>>();
  for (const e of entries) {
    const year  = e.date.slice(0, 4);
    const month = e.date.slice(0, 7);
    if (!yearMap.has(year)) yearMap.set(year, new Map());
    const m = yearMap.get(year)!;
    if (!m.has(month)) m.set(month, []);
    m.get(month)!.push(e);
  }
  return Array.from(yearMap.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([year, months]) => {
      const sortedMonths = Array.from(months.entries())
        .sort(([a], [b]) => b.localeCompare(a))
        .map(([mk, es]) => ({
          monthKey: mk,
          label: `${MONTH_NAMES[parseInt(mk.slice(5))]} ${mk.slice(0, 4)}`,
          entries: es,
        }));
      return { year, months: sortedMonths, total: sortedMonths.reduce((s, m) => s + m.entries.length, 0) };
    });
}

export function VoiceArchiveScreen() {
  const [entries, setEntries]               = useState<VoiceEntry[]>([]);
  const [loading, setLoading]               = useState(true);
  const [query, setQuery]                   = useState("");
  const [searching, setSearching]           = useState(false);
  const [importing, setImporting]           = useState(false);
  const [importResult, setImportResult]     = useState<ImportResult | null>(null);
  const [selectedEntry, setSelectedEntry]     = useState<VoiceEntry | null>(null);
  const [transcript, setTranscript]           = useState<string | null>(null);
  const [transcriptLoading, setTranscriptLoading] = useState(false);
  const [transcribing, setTranscribing]       = useState(false);
  const [transcribeError, setTranscribeError] = useState<string | null>(null);
  const [transcribeElapsed, setTranscribeElapsed] = useState(0);
  const [batchProgress, setBatchProgress]     = useState<{ current: number; total: number; elapsed: number } | null>(null);
  const [audioSrc, setAudioSrc]               = useState<string | null>(null);
  const [audioLoading, setAudioLoading]       = useState(false);
  const [error, setError]                     = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);

  // свёрнутые года и месяцы
  const [collapsedYears,  setCollapsedYears]  = useState<Set<string>>(new Set());
  const [collapsedMonths, setCollapsedMonths] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listVoiceArchive();
      setEntries(data);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // После загрузки: свернуть всё кроме самого свежего месяца
  useEffect(() => {
    if (entries.length === 0) return;
    const tree = buildTree(entries);
    const allYears  = new Set(tree.map(g => g.year));
    const allMonths = new Set(tree.flatMap(g => g.months.map(m => m.monthKey)));
    // самый свежий месяц — первый в первом году
    const newestMonth = tree[0]?.months[0]?.monthKey;
    if (newestMonth) allMonths.delete(newestMonth);
    // не сворачиваем год, в котором есть открытый месяц
    const newestYear = tree[0]?.year;
    if (newestYear) allYears.delete(newestYear);
    setCollapsedYears(allYears);
    setCollapsedMonths(allMonths);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries.length > 0 && entries[0]?.date]);

  // Загружаем аудио в data URL при смене выбранной записи
  useEffect(() => {
    if (!selectedEntry) {
      setAudioSrc(null);
      return;
    }
    let cancelled = false;
    setAudioLoading(true);
    setAudioSrc(null);
    const ext = selectedEntry.audio_path.split(".").pop()?.toLowerCase() ?? "mp3";
    const mime = AUDIO_MIME[ext] ?? "audio/mpeg";
    readAudioBase64(selectedEntry.audio_path)
      .then(b64 => {
        if (!cancelled) setAudioSrc(`data:${mime};base64,${b64}`);
      })
      .catch(() => {
        if (!cancelled) setAudioSrc(null);
      })
      .finally(() => {
        if (!cancelled) setAudioLoading(false);
      });
    return () => { cancelled = true; };
  }, [selectedEntry?.audio_path]);

  const tree = useMemo(() => buildTree(entries), [entries]);

  function toggleYear(year: string) {
    setCollapsedYears(prev => {
      const next = new Set(prev);
      if (next.has(year)) next.delete(year); else next.add(year);
      return next;
    });
  }

  function toggleMonth(monthKey: string) {
    setCollapsedMonths(prev => {
      const next = new Set(prev);
      if (next.has(monthKey)) next.delete(monthKey); else next.add(monthKey);
      return next;
    });
  }

  async function handleSearch(q: string) {
    setQuery(q);
    if (!q.trim()) { load(); return; }
    setSearching(true);
    setError(null);
    try {
      const data = await searchVoiceArchive(q);
      setEntries(data);
    } catch (e) {
      setError(String(e));
    } finally {
      setSearching(false);
    }
  }

  async function handleImportFiles() {
    setImportResult(null);
    setError(null);
    const selected = await open({
      multiple: true,
      filters: [{ name: "Аудио", extensions: ["mp3", "wav", "m4a", "ogg", "flac", "aac", "opus", "wma"] }],
      title: "Выберите аудиофайлы для импорта",
    });
    if (!selected) return;
    const paths = Array.isArray(selected) ? selected : [selected];
    setImporting(true);
    try {
      const result = await importAudioFiles(paths);
      setImportResult(result);
      if (result.imported.length > 0) await load();
    } catch (e) {
      setError(String(e));
    } finally {
      setImporting(false);
    }
  }

  async function handleImportFolder() {
    setImportResult(null);
    setError(null);
    const selected = await open({
      directory: true,
      multiple: false,
      title: "Выберите папку с архивом надиктовок",
    });
    if (!selected) return;
    setImporting(true);
    try {
      const result = await importAudioFolder(Array.isArray(selected) ? selected[0] : selected);
      setImportResult(result);
      if (result.imported.length > 0) await load();
    } catch (e) {
      setError(String(e));
    } finally {
      setImporting(false);
    }
  }

  async function handleTranscribe(entry: VoiceEntry) {
    setTranscribing(true);
    setTranscribeError(null);
    setTranscribeElapsed(0);
    const timer = setInterval(() => setTranscribeElapsed(s => s + 1), 1000);
    try {
      const text = await transcribeArchiveFile(entry.audio_path);
      setTranscript(text);
      setEntries(prev => prev.map(e =>
        e.audio_path === entry.audio_path
          ? { ...e, has_transcript: true, transcript_path: entry.audio_path.replace(/\.[^.]+$/, ".md") }
          : e
      ));
      if (selectedEntry?.audio_path === entry.audio_path) {
        setSelectedEntry(e => e ? { ...e, has_transcript: true } : e);
      }
    } catch (e) {
      setTranscribeError(String(e));
    } finally {
      clearInterval(timer);
      setTranscribing(false);
    }
  }

  async function handleTranscribeAll() {
    const pending = entries.filter(e => !e.has_transcript);
    if (pending.length === 0) return;
    setBatchProgress({ current: 0, total: pending.length, elapsed: 0 });
    let elapsed = 0;
    const timer = setInterval(() => {
      elapsed += 1;
      setBatchProgress(p => p ? { ...p, elapsed } : null);
    }, 1000);
    for (let i = 0; i < pending.length; i++) {
      const entry = pending[i];
      setBatchProgress(p => p ? { ...p, current: i + 1, elapsed } : null);
      try {
        const text = await transcribeArchiveFile(entry.audio_path);
        setEntries(prev => prev.map(e =>
          e.audio_path === entry.audio_path
            ? { ...e, has_transcript: true, transcript_path: entry.audio_path.replace(/\.[^.]+$/, ".md") }
            : e
        ));
        if (selectedEntry?.audio_path === entry.audio_path) {
          setTranscript(text);
          setSelectedEntry(e => e ? { ...e, has_transcript: true } : e);
        }
      } catch {
        // продолжаем с остальными
      }
    }
    clearInterval(timer);
    setBatchProgress(null);
  }

  function seekTo(timestamp: string) {
    if (!audioRef.current) return;
    const parts = timestamp.split(":").map(Number);
    if (parts.length !== 3) return;
    const secs = parts[0] * 3600 + parts[1] * 60 + parts[2];
    audioRef.current.currentTime = secs;
    audioRef.current.play();
  }

  async function handleSelectEntry(entry: VoiceEntry) {
    if (selectedEntry?.audio_path === entry.audio_path) {
      setSelectedEntry(null);
      setTranscript(null);
      return;
    }
    setSelectedEntry(entry);
    setTranscript(null);
    if (entry.has_transcript && entry.transcript_path) {
      setTranscriptLoading(true);
      try {
        const text = await readVoiceTranscript(entry.transcript_path);
        setTranscript(text);
      } catch {
        setTranscript(null);
      } finally {
        setTranscriptLoading(false);
      }
    }
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-3 px-6 py-4 border-b border-border">
        <h2 className="text-lg font-semibold text-foreground flex-1">Голосовой архив</h2>
        {batchProgress && (
          <span className="text-sm text-muted-foreground">
            {batchProgress.current}/{batchProgress.total} · {batchProgress.elapsed}с
          </span>
        )}
        {!batchProgress && entries.some(e => !e.has_transcript) && (
          <Button variant="outline" size="sm" onClick={handleTranscribeAll}>
            Расшифровать всё
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={handleImportFolder} disabled={importing || !!batchProgress}>
          {importing ? "Импортируем…" : "Импортировать папку"}
        </Button>
        <Button variant="outline" size="sm" onClick={handleImportFiles} disabled={importing || !!batchProgress}>
          Выбрать файлы
        </Button>
      </div>

      {/* Search */}
      <div className="px-6 py-3 border-b border-border">
        <input
          type="text"
          placeholder="Поиск по транскриптам…"
          value={query}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => handleSearch(e.target.value)}
          className="w-full max-w-sm rounded-md border border-border bg-background px-3 py-1.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
        />
      </div>

      {/* Import result */}
      {importResult && (
        <div className="mx-6 mt-3 rounded-md border border-border bg-muted/40 px-4 py-3 text-sm space-y-1">
          {importResult.imported.length > 0 && (
            <p className="text-foreground">Импортировано: {importResult.imported.length} файлов</p>
          )}
          {importResult.skipped.length > 0 && (
            <p className="text-muted-foreground">Пропущено (уже есть): {importResult.skipped.length}</p>
          )}
          {importResult.errors.length > 0 && (
            <div>
              <p className="text-destructive">Ошибки ({importResult.errors.length}):</p>
              <ul className="list-disc list-inside text-destructive/80 text-xs">
                {importResult.errors.map((err, i) => <li key={i}>{err}</li>)}
              </ul>
            </div>
          )}
          <button className="text-xs text-muted-foreground hover:text-foreground underline" onClick={() => setImportResult(null)}>
            Закрыть
          </button>
        </div>
      )}

      {error && <div className="mx-6 mt-3 text-sm text-destructive">{error}</div>}

      {/* Content */}
      <div className="flex flex-1 overflow-hidden">
        <div className="flex-1 overflow-y-auto px-6 py-4">
          {loading && <p className="text-muted-foreground text-sm">Загрузка…</p>}
          {!loading && searching && <p className="text-muted-foreground text-sm">Поиск…</p>}
          {!loading && !searching && entries.length === 0 && (
            <div className="text-center py-16 space-y-2">
              <p className="text-muted-foreground">Архив пуст</p>
              <p className="text-sm text-muted-foreground">Импортируйте аудиофайлы — они разложатся по датам автоматически</p>
            </div>
          )}

          {tree.map((yearGroup) => {
            const yearCollapsed = collapsedYears.has(yearGroup.year);
            return (
              <div key={yearGroup.year} className="mb-4">
                {/* Год */}
                <button
                  onClick={() => toggleYear(yearGroup.year)}
                  className="w-full flex items-center gap-2 py-1.5 text-left group"
                >
                  <span className="text-muted-foreground text-xs w-3 shrink-0">
                    {yearCollapsed ? "▶" : "▼"}
                  </span>
                  <span className="text-sm font-bold text-foreground">{yearGroup.year}</span>
                  <span className="text-xs text-muted-foreground">{yearGroup.total} записей</span>
                </button>

                {!yearCollapsed && (
                  <div className="ml-5 space-y-2 mt-1">
                    {yearGroup.months.map((monthGroup) => {
                      const monthCollapsed = collapsedMonths.has(monthGroup.monthKey);
                      return (
                        <div key={monthGroup.monthKey}>
                          {/* Месяц */}
                          <button
                            onClick={() => toggleMonth(monthGroup.monthKey)}
                            className="w-full flex items-center gap-2 py-1 text-left"
                          >
                            <span className="text-muted-foreground text-xs w-3 shrink-0">
                              {monthCollapsed ? "▶" : "▼"}
                            </span>
                            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                              {monthGroup.label}
                            </span>
                            <span className="text-xs text-muted-foreground">{monthGroup.entries.length}</span>
                          </button>

                          {!monthCollapsed && (
                            <div className="ml-5 space-y-0.5 mt-0.5">
                              {monthGroup.entries.map((entry) => {
                                const isSelected = selectedEntry?.audio_path === entry.audio_path;
                                return (
                                  <button
                                    key={entry.audio_path}
                                    onClick={() => handleSelectEntry(entry)}
                                    className={[
                                      "w-full text-left px-3 py-1.5 rounded-md flex items-center gap-3 text-sm transition-colors",
                                      isSelected ? "bg-primary/10" : "hover:bg-muted/60",
                                    ].join(" ")}
                                  >
                                    <span className="text-xs text-muted-foreground shrink-0">
                                      {entry.has_transcript ? "📝" : "🎙️"}
                                    </span>
                                    <span className="flex-1 truncate text-foreground">{entry.filename}</span>
                                    {entry.size_bytes !== null && (
                                      <span className="text-muted-foreground text-xs shrink-0">{formatBytes(entry.size_bytes)}</span>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Right panel */}
        {selectedEntry && (
          <div className="w-96 border-l border-border flex flex-col overflow-hidden">
            {/* Header */}
            <div className="px-4 py-3 border-b border-border">
              <p className="text-sm font-medium text-foreground truncate">{selectedEntry.filename}</p>
              <p className="text-xs text-muted-foreground">{selectedEntry.date}</p>
            </div>

            {/* Player */}
            <div className="px-4 py-3 border-b border-border">
              {audioLoading && (
                <p className="text-xs text-muted-foreground py-1">Загрузка аудио…</p>
              )}
              {!audioLoading && audioSrc && (
                <audio
                  ref={audioRef}
                  src={audioSrc}
                  controls
                  className="w-full h-8"
                  style={{ colorScheme: "light" }}
                />
              )}
              {!audioLoading && !audioSrc && (
                <p className="text-xs text-muted-foreground py-1">Не удалось загрузить аудио</p>
              )}
            </div>

            {/* Transcribe button / error */}
            {!selectedEntry.has_transcript && (
              <div className="px-4 py-3 border-b border-border space-y-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full"
                  onClick={() => handleTranscribe(selectedEntry)}
                  disabled={transcribing || !!batchProgress}
                >
                  {transcribing ? `Расшифровываем… ${transcribeElapsed}с` : "Расшифровать"}
                </Button>
                {transcribeError && (
                  <p className="text-xs text-destructive">{transcribeError}</p>
                )}
              </div>
            )}

            {/* Transcript */}
            <div className="flex-1 overflow-y-auto px-4 py-3">
              {selectedEntry.has_transcript && transcriptLoading && (
                <p className="text-muted-foreground text-sm">Загрузка…</p>
              )}
              {selectedEntry.has_transcript && !transcriptLoading && !transcript && (
                <p className="text-muted-foreground text-sm">Не удалось прочитать транскрипт</p>
              )}
              {transcript && (
                <div className="space-y-1">
                  {transcript.split("\n").map((line, i) => {
                    const match = line.match(/^\[(\d{2}:\d{2}:\d{2})\]\s(.+)$/);
                    if (match) {
                      return (
                        <p key={i} className="text-sm text-foreground leading-relaxed">
                          <button
                            onClick={() => seekTo(match[1])}
                            className="text-xs text-primary hover:underline font-mono mr-2 shrink-0"
                          >
                            [{match[1]}]
                          </button>
                          {match[2]}
                        </p>
                      );
                    }
                    return (
                      <p key={i} className="text-sm text-foreground leading-relaxed">{line}</p>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
