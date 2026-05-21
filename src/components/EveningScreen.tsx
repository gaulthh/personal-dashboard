import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { HabitField } from "@/components/HabitField";
import { TaskTransfer } from "@/components/TaskTransfer";
import { VoiceRecorder } from "@/components/VoiceRecorder";
import { DayParsePanel } from "@/components/DayParsePanel";
import { DailyObjectsSection } from "@/components/DailyObjectsSection";
import { Button } from "@/components/ui/button";
import { useDayStore } from "@/store/dayStore";
import {
  getAppConfig, parseDailyLog, applyDayParseResults,
  readDay, importAudioFiles, listVoiceArchive, setDayVoiceLink,
  readVoiceTranscript,
} from "@/lib/tauri-api";
import { getTodayIso } from "@/lib/dates";
import type { DayParseResult, ParseSuggestion } from "@/types/voice";

const MONTHS_GENITIVE = [
  "января","февраля","марта","апреля","мая","июня",
  "июля","августа","сентября","октября","ноября","декабря",
];
const WEEKDAYS_RU = [
  "воскресенье","понедельник","вторник","среда","четверг","пятница","суббота",
];

function formatDateRu(isoDate: string) {
  const d = new Date(isoDate + "T00:00:00");
  const dow = WEEKDAYS_RU[d.getDay()];
  return {
    heading: `${dow.charAt(0).toUpperCase() + dow.slice(1)}, ${d.getDate()} ${MONTHS_GENITIVE[d.getMonth()]}`,
    year: `${d.getFullYear()} год`,
  };
}

export function EveningScreen() {
  const {
    currentDate, habitConfig,
    habits, setHabit,
    steps, setSteps,
    eveningBody, setEveningBody,
    isDirty, saved, saveError, isLoading,
    goToPrevDay, goToNextDay,
    save, clearError,
  } = useDayStore();

  const [whisperConfigured, setWhisperConfigured] = useState<boolean | null>(null);
  const [parseResult, setParseResult] = useState<DayParseResult | null>(null);
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [voiceLink, setVoiceLink] = useState<string | null>(null);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [showUploadBtn, setShowUploadBtn] = useState(false);

  const isToday = currentDate === getTodayIso();

  useEffect(() => {
    getAppConfig()
      .then((cfg) => setWhisperConfigured(!!cfg.whisper_bin_path && !!cfg.whisper_model_path))
      .catch(() => setWhisperConfigured(false));
  }, []);

  useEffect(() => {
    if (!currentDate) return;
    readDay(currentDate)
      .then((day) => setVoiceLink(day?.voice_link ?? null))
      .catch(() => setVoiceLink(null));
  }, [currentDate]);

  async function handleUploadAudio() {
    const selected = await open({
      multiple: false,
      filters: [{ name: "Аудио", extensions: ["mp3", "wav", "m4a", "aac", "ogg", "flac", "opus", "wma"] }],
      title: "Выберите аудиозапись для этого дня",
    });
    if (!selected) return;
    setUploadingAudio(true);
    setUploadError(null);
    try {
      const result = await importAudioFiles([selected as string]);
      const fname = result.imported[0] ?? result.skipped[0];
      if (!fname) {
        throw new Error(result.errors[0] ?? "Не удалось импортировать файл");
      }
      const entries = await listVoiceArchive();
      const entry = entries.find((e) => e.filename === fname);
      if (!entry) throw new Error("Файл не найден в архиве после импорта");
      await setDayVoiceLink(currentDate, entry.audio_path);
      setVoiceLink(entry.audio_path);
    } catch (e) {
      setUploadError(String(e));
    } finally {
      setUploadingAudio(false);
    }
  }

  async function handleUnlinkAudio() {
    try {
      await setDayVoiceLink(currentDate, null);
      setVoiceLink(null);
    } catch (e) {
      setUploadError(String(e));
    }
  }

  function handleTranscript(text: string) {
    setEveningBody(eveningBody ? eveningBody + "\n\n" + text : text);
  }

  async function handleParseDay() {
    if (!eveningBody.trim() && !voiceLink) return;
    setParsing(true);
    setParseError(null);
    try {
      let textToParse = eveningBody;
      if (voiceLink) {
        const transcriptPath = voiceLink.replace(/\.[^.]+$/, ".md");
        try {
          const raw = await readVoiceTranscript(transcriptPath);
          const body = raw.replace(/^---[\s\S]*?---\n\n?/, "").trim();
          if (body) {
            textToParse = body + (eveningBody.trim() ? "\n\n" + eveningBody : "");
          }
        } catch {
          // нет транскрипта — используем только eveningBody
        }
      }
      if (!textToParse.trim()) return;
      const result = await parseDailyLog(textToParse, "{}");
      setParseResult(result);
    } catch (e) {
      setParseError(String(e));
    } finally {
      setParsing(false);
    }
  }

  function handleParsePanelClose() {
    setParseResult(null);
    setParseError(null);
  }

  async function handleApplyParseResults(accepted: ParseSuggestion[]) {
    await applyDayParseResults(currentDate, accepted);
    setParseResult(null);
  }

  if (isLoading || !habitConfig) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center">
        <p className="text-muted-foreground">Загрузка…</p>
      </div>
    );
  }

  const eveningHabits = habitConfig.morning_habits.filter(
    (h) => (h.slot === "evening" || h.slot === "both") && (h.enabled ?? true)
  );

  const { heading, year } = formatDateRu(currentDate);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="max-w-md mx-auto px-4 py-8 space-y-8">

        {saveError && (
          <div className="rounded-lg border border-destructive bg-destructive/10 px-4 py-3 flex items-start justify-between gap-3">
            <p className="text-sm text-destructive">{saveError}</p>
            <button type="button" onClick={clearError}
              className="text-destructive hover:text-destructive/70 shrink-0 leading-none">✕</button>
          </div>
        )}

        {/* Заголовок с навигацией */}
        <div className="flex items-center gap-3">
          <button type="button" onClick={goToPrevDay}
            className="text-2xl text-muted-foreground hover:text-foreground transition-colors w-8 h-8 flex items-center justify-center rounded hover:bg-accent"
            aria-label="Предыдущий день">‹</button>
          <div className="flex-1 min-w-0">
            <h1 className="text-3xl font-semibold tracking-tight truncate">{heading}</h1>
            <p className="text-sm text-muted-foreground mt-1">{year}</p>
          </div>
          <button type="button" onClick={goToNextDay} disabled={isToday}
            className="text-2xl text-muted-foreground hover:text-foreground transition-colors w-8 h-8 flex items-center justify-center rounded hover:bg-accent disabled:opacity-30 disabled:cursor-not-allowed"
            aria-label="Следующий день">›</button>
        </div>

        {/* Вечерние привычки */}
        {eveningHabits.length > 0 && (
          <div className="space-y-3">
            <p className="font-medium text-foreground">Привычки</p>
            {eveningHabits.map((def) => (
              <HabitField
                key={def.id}
                def={def}
                entry={habits[def.id]}
                onChange={(entry) => setHabit(def.id, entry)}
              />
            ))}
          </div>
        )}

        {/* Задачи дня — перенос / завершение */}
        <TaskTransfer />

        {/* Числовые показатели */}
        <div className="space-y-2">
          <label className="text-sm text-muted-foreground" htmlFor="steps">Шаги за день</label>
          <input
            id="steps"
            type="number"
            min={0}
            value={steps ?? ""}
            onChange={(e) => setSteps(e.target.value === "" ? null : Number(e.target.value))}
            placeholder="0"
            className="block w-28 rounded border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
          />
        </div>

        {/* Итог дня */}
        <div className="space-y-2">
          <label className="text-sm text-muted-foreground" htmlFor="evening-body">
            Как прошёл день
          </label>

          {whisperConfigured === false && (
            <div className="rounded-md border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
              Голосовой ввод недоступен — укажите пути к Whisper в{" "}
              <span className="font-medium">Настройки → Голосовой ввод</span>.
            </div>
          )}

          {whisperConfigured !== false && (
            <VoiceRecorder
              onTranscript={handleTranscript}
              disabled={whisperConfigured === null}
            />
          )}

          {/* Ссылка на аудиофайл дня */}
          {voiceLink ? (
            <div className="flex items-center gap-2 rounded-md border border-border bg-muted/30 px-3 py-2">
              <span className="text-sm flex-1 truncate text-muted-foreground">
                {voiceLink.split(/[/\\]/).pop()}
              </span>
              <button
                type="button"
                onClick={handleUnlinkAudio}
                className="text-xs text-muted-foreground hover:text-destructive shrink-0"
              >
                Убрать
              </button>
            </div>
          ) : showUploadBtn ? (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleUploadAudio}
                disabled={uploadingAudio}
              >
                {uploadingAudio ? "Загружаю…" : "Загрузить аудио дня"}
              </Button>
              <button
                type="button"
                onClick={() => setShowUploadBtn(false)}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                Отмена
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowUploadBtn(true)}
              className="inline-flex items-center rounded border border-border px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
            >
              Прикрепить аудиофайл
            </button>
          )}
          {uploadError && <p className="text-xs text-destructive">{uploadError}</p>}

          <textarea
            id="evening-body"
            value={eveningBody}
            onChange={(e) => setEveningBody(e.target.value)}
            rows={5}
            placeholder="Свободные заметки о дне…"
            className="block w-full rounded border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring resize-none"
          />

          {parseError && (
            <p className="text-xs text-destructive">{parseError}</p>
          )}

          {(eveningBody.trim().length > 20 || voiceLink) && (
            <div className="flex justify-end">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleParseDay}
                disabled={parsing}
              >
                {parsing ? "Анализирую…" : "🔍 Разобрать день"}
              </Button>
            </div>
          )}
        </div>

        {parseResult && (
          <DayParsePanel
            date={currentDate}
            result={parseResult}
            onApply={handleApplyParseResults}
            onClose={handleParsePanelClose}
          />
        )}

        {/* День стучится в объект */}
        <DailyObjectsSection currentDate={currentDate} />

        <Button
          size="lg"
          className="w-full"
          disabled={!isDirty && !saved}
          onClick={save}
        >
          {saved ? (
            <span className="animate-in fade-in duration-200">✓ Сохранено</span>
          ) : (
            "Сохранить"
          )}
        </Button>

      </div>
    </div>
  );
}
