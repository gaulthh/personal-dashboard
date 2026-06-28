import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { Button } from "@/components/ui/button";
import { HabitSettings } from "@/components/HabitSettings";
import {
  getAppConfig,
  saveVoiceConfig,
  saveDetectiveConfig,
  getVaultPath,
  setVaultPath,
  clearVaultPath,
} from "@/lib/tauri-api";
import type { AppConfig } from "@/lib/tauri-api";
import { useThemeStore, type Theme } from "@/store/themeStore";
import { useTabsVisibilityStore, TOGGLEABLE_TABS } from "@/store/tabsVisibilityStore";

type SettingsTab = "habits" | "voice" | "detective" | "appearance" | "vault";

export function SettingsScreen() {
  const [tab, setTab] = useState<SettingsTab>("habits");

  return (
    <div className="max-w-xl mx-auto px-4 py-8 space-y-6">
      <h1 className="text-2xl font-semibold">Настройки</h1>

      <div className="flex gap-1 border-b border-border">
        <button
          type="button"
          onClick={() => setTab("habits")}
          className={[
            "px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors",
            tab === "habits"
              ? "border-primary text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground",
          ].join(" ")}
        >
          Привычки
        </button>
        <button
          type="button"
          onClick={() => setTab("voice")}
          className={[
            "px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors",
            tab === "voice"
              ? "border-primary text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground",
          ].join(" ")}
        >
          Голосовой ввод
        </button>
        <button
          type="button"
          onClick={() => setTab("detective")}
          className={[
            "px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors",
            tab === "detective"
              ? "border-primary text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground",
          ].join(" ")}
        >
          Детектив
        </button>
        <button
          type="button"
          onClick={() => setTab("appearance")}
          className={[
            "px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors",
            tab === "appearance"
              ? "border-primary text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground",
          ].join(" ")}
        >
          Внешний вид
        </button>
        <button
          type="button"
          onClick={() => setTab("vault")}
          className={[
            "px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors",
            tab === "vault"
              ? "border-primary text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground",
          ].join(" ")}
        >
          Хранилище
        </button>
      </div>

      {tab === "habits" && <HabitSettings embedded />}
      {tab === "voice" && <VoiceSettings />}
      {tab === "detective" && <DetectiveSettings />}
      {tab === "appearance" && <AppearanceSettings />}
      {tab === "vault" && <VaultSettings />}
    </div>
  );
}

function VaultSettings() {
  const [path, setPath] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    getVaultPath()
      .then((p) => setPath(p ?? ""))
      .catch((e) => setError(String(e)));
  }, []);

  async function handleChange() {
    setBusy(true);
    setError(null);
    try {
      const selected = await open({
        directory: true,
        multiple: false,
        title: "Выберите папку для хранилища",
      });
      if (!selected) return;
      await setVaultPath(selected as string);
      // Перезагружаем окно — сторы держат данные старого vault.
      window.location.reload();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleReset() {
    setBusy(true);
    setError(null);
    try {
      await clearVaultPath();
      window.location.reload();
    } catch (e) {
      setError(String(e));
      setBusy(false);
    }
  }

  if (path === null && !error) {
    return (
      <div className="flex items-center justify-center p-16">
        <p className="text-muted-foreground">Загрузка…</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-lg border border-destructive bg-destructive/10 px-4 py-3">
          <p className="text-sm text-destructive">{error}</p>
        </div>
      )}

      <section className="space-y-3">
        <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wide">
          Текущая папка хранилища
        </h2>
        <div className="rounded-md border border-border bg-muted/30 px-3 py-2 text-sm font-mono break-all">
          {path || <span className="text-muted-foreground italic">не задана</span>}
        </div>
        <p className="text-xs text-muted-foreground">
          В этой папке лежат дни, заметки, цели и весь остальной vault.
          Смена папки перезагрузит приложение.
        </p>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={handleChange} disabled={busy}>
            {busy ? "…" : "Сменить папку"}
          </Button>

          {!confirmReset ? (
            <Button
              variant="outline"
              onClick={() => setConfirmReset(true)}
              disabled={busy || !path}
            >
              Сбросить
            </Button>
          ) : (
            <>
              <Button variant="destructive" onClick={handleReset} disabled={busy}>
                Подтвердить сброс
              </Button>
              <Button variant="outline" onClick={() => setConfirmReset(false)} disabled={busy}>
                Отмена
              </Button>
            </>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          «Сбросить» очищает путь к vault в конфиге и возвращает экран онбординга.
          Сами файлы в папке не удаляются.
        </p>
      </section>
    </div>
  );
}

function AppearanceSettings() {
  const theme = useThemeStore((s) => s.theme);
  const setTheme = useThemeStore((s) => s.setTheme);

  const options: { value: Theme; label: string; hint: string }[] = [
    { value: "light",  label: "Светлая",  hint: "Тёплая палитра по умолчанию." },
    { value: "dark",   label: "Тёмная",   hint: "Для работы вечером и длительных сессий." },
    { value: "system", label: "Системная", hint: "Следует за настройкой операционной системы." },
  ];

  return (
    <div className="space-y-6">
      <section className="space-y-4">
        <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wide">
          Тема оформления
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {options.map((opt) => {
            const active = theme === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setTheme(opt.value)}
                className={[
                  "rounded-lg border px-4 py-3 text-left transition-colors",
                  active
                    ? "border-primary bg-accent text-foreground"
                    : "border-border bg-background text-muted-foreground hover:bg-accent/40 hover:text-foreground",
                ].join(" ")}
              >
                <div className="text-sm font-medium">{opt.label}</div>
                <div className="text-xs mt-1 opacity-80">{opt.hint}</div>
              </button>
            );
          })}
        </div>

        <p className="text-xs text-muted-foreground">
          Переключение применяется мгновенно. Настройка сохраняется в браузерном хранилище приложения.
        </p>
      </section>

      <TabsVisibilitySettings />
    </div>
  );
}

function TabsVisibilitySettings() {
  const hidden = useTabsVisibilityStore((s) => s.hidden);
  const toggle = useTabsVisibilityStore((s) => s.toggle);
  const showAll = useTabsVisibilityStore((s) => s.showAll);

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wide">
          Видимые вкладки
        </h2>
        {hidden.size > 0 && (
          <button
            type="button"
            onClick={showAll}
            className="text-xs text-muted-foreground hover:text-foreground transition-colors border border-border rounded px-2 py-1"
          >
            Показать все
          </button>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        Сними галочку, чтобы скрыть вкладку из навигации. Вкладку «Настройки» нельзя отключить.
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {TOGGLEABLE_TABS.map((tab) => {
          const checked = !hidden.has(tab.id);
          return (
            <label
              key={tab.id}
              className="flex items-center gap-3 rounded-md border border-border bg-background px-3 py-2 cursor-pointer hover:bg-accent/40 transition-colors"
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={() => toggle(tab.id)}
                className="h-4 w-4 rounded border-input"
              />
              <span className="text-sm">{tab.label}</span>
            </label>
          );
        })}
      </div>
    </section>
  );
}

function DetectiveSettings() {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [model, setModel] = useState("llama3.2:3b");
  const [lookbackDays, setLookbackDays] = useState(14);
  const [autoRun, setAutoRun] = useState(false);
  const [weeklyReview, setWeeklyReview] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getAppConfig()
      .then((cfg) => {
        setConfig(cfg);
        setModel(cfg.detective_model || "llama3.2:3b");
        setLookbackDays(cfg.detective_lookback_days ?? 14);
        setAutoRun(cfg.detective_auto_run ?? false);
        setWeeklyReview(cfg.weekly_review_enabled ?? true);
      })
      .catch((e) => setError(String(e)));
  }, []);

  async function handleSave() {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      await saveDetectiveConfig(model, lookbackDays, autoRun, weeklyReview);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  }

  if (!config && !error) {
    return (
      <div className="flex items-center justify-center p-16">
        <p className="text-muted-foreground">Загрузка…</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-lg border border-destructive bg-destructive/10 px-4 py-3">
          <p className="text-sm text-destructive">{error}</p>
        </div>
      )}

      <section className="space-y-4">
        <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wide">
          Анализ данных
        </h2>

        <div className="space-y-2">
          <label className="text-sm font-medium">Глубина анализа (дней)</label>
          <select
            value={lookbackDays}
            onChange={(e) => setLookbackDays(Number(e.target.value))}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm
                       focus:outline-none focus:ring-2 focus:ring-ring"
          >
            <option value={7}>7 дней</option>
            <option value={14}>14 дней</option>
            <option value={30}>30 дней</option>
          </select>
        </div>

        <div className="flex items-center gap-3">
          <input
            id="autorun"
            type="checkbox"
            checked={autoRun}
            onChange={(e) => setAutoRun(e.target.checked)}
            className="h-4 w-4 rounded border-input"
          />
          <label htmlFor="autorun" className="text-sm font-medium cursor-pointer">
            Запускать анализ при открытии утреннего экрана
          </label>
        </div>

        <hr className="border-border" />

        <div className="space-y-1">
          <div className="flex items-center gap-3">
            <input
              id="weekly-review"
              type="checkbox"
              checked={weeklyReview}
              onChange={(e) => setWeeklyReview(e.target.checked)}
              className="h-4 w-4 rounded border-input"
            />
            <label htmlFor="weekly-review" className="text-sm font-medium cursor-pointer">
              Еженедельный обзор
            </label>
          </div>
          <p className="text-xs text-muted-foreground pl-7">
            Запускать анализ раз в неделю при открытии приложения
            (если последний анализ был менее 7 дней назад — пропускается)
          </p>
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wide">
          Ollama — LLM-анализ (опционально)
        </h2>

        <div className="space-y-2">
          <label className="text-sm font-medium">Модель для детектива</label>
          <input
            type="text"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="llama3.2:3b"
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm
                       placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          />
          <p className="text-xs text-muted-foreground">
            Оставьте пустым для отключения LLM-анализа (только локальный).
            Имя должно точно совпадать с тем, что показывает <span className="font-mono">ollama list</span>.
            Рекомендации по выбору модели под твоё железо — в <span className="font-mono">OLLAMA_SETUP.md</span>.
          </p>
        </div>

        <div className="rounded-lg border border-border bg-muted/30 px-4 py-3 text-sm text-muted-foreground">
          Локальный анализ (задачи-зомби, старые Входящие, пробелы привычек) работает всегда
          без Ollama. LLM-анализ добавляет поиск противоречий и забытых связей между заметками.
        </div>
      </section>

      <div className="flex items-center gap-3">
        <Button onClick={handleSave} disabled={saving}>
          {saving ? "Сохраняю…" : "Сохранить"}
        </Button>
        {saved && (
          <span className="text-sm text-green-700">Сохранено</span>
        )}
      </div>
    </div>
  );
}

function VoiceSettings() {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [whisperBin, setWhisperBin] = useState("");
  const [whisperModel, setWhisperModel] = useState("");
  const [parserModel, setParserModel] = useState("llama3.2:3b");
  const [ffmpegPath, setFfmpegPath] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getAppConfig()
      .then((cfg) => {
        setConfig(cfg);
        setWhisperBin(cfg.whisper_bin_path);
        setWhisperModel(cfg.whisper_model_path);
        setParserModel(cfg.daily_log_parser_model || "llama3.2:3b");
        setFfmpegPath(cfg.ffmpeg_path || "");
      })
      .catch((e) => setError(String(e)));
  }, []);

  async function pickBin() {
    const selected = await open({
      multiple: false,
      filters: [{ name: "Исполняемый файл", extensions: ["exe"] }],
      title: "Выберите whisper-cli.exe",
    });
    if (selected) setWhisperBin(selected as string);
  }

  async function pickFfmpeg() {
    const selected = await open({
      multiple: false,
      filters: [{ name: "Исполняемый файл", extensions: ["exe"] }],
      title: "Выберите ffmpeg.exe",
    });
    if (selected) setFfmpegPath(selected as string);
  }

  async function pickModel() {
    const selected = await open({
      multiple: false,
      filters: [{ name: "Модель Whisper", extensions: ["bin", "gguf", "ggml"] }],
      title: "Выберите модель Whisper (.bin или .gguf)",
    });
    if (selected) setWhisperModel(selected as string);
  }

  async function handleSave() {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      await saveVoiceConfig(whisperBin, whisperModel, parserModel, ffmpegPath);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  }

  if (!config && !error) {
    return (
      <div className="flex items-center justify-center p-16">
        <p className="text-muted-foreground">Загрузка…</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-lg border border-destructive bg-destructive/10 px-4 py-3">
          <p className="text-sm text-destructive">{error}</p>
        </div>
      )}

      <section className="space-y-4">
        <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wide">
          Whisper — транскрипция голоса
        </h2>

        <div className="space-y-2">
          <label className="text-sm font-medium">Путь к Whisper-бинарнику</label>
          <div className="flex gap-2">
            <input
              type="text"
              value={whisperBin}
              onChange={(e) => setWhisperBin(e.target.value)}
              placeholder="C:\tools\whisper\whisper-cli.exe"
              className="flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm
                         placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <Button type="button" variant="outline" size="sm" onClick={pickBin}>
              Обзор
            </Button>
          </div>
        </div>

        <div className="space-y-2">
          <label className="text-sm font-medium">Путь к модели Whisper</label>
          <div className="flex gap-2">
            <input
              type="text"
              value={whisperModel}
              onChange={(e) => setWhisperModel(e.target.value)}
              placeholder="C:\tools\whisper\models\ggml-small.bin"
              className="flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm
                         placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <Button type="button" variant="outline" size="sm" onClick={pickModel}>
              Обзор
            </Button>
          </div>
        </div>

        <div className="rounded-lg border border-border bg-muted/30 px-4 py-3 text-sm text-muted-foreground space-y-1">
          <p>Скачайте <strong>whisper-cli.exe</strong> и модель с:</p>
          <p className="font-mono text-xs break-all">
            github.com/ggerganov/whisper.cpp/releases
          </p>
          <p>Рекомендуемая модель: <strong>ggml-small.bin</strong> (~460 MB, хорошее качество для русского)</p>
        </div>

        <div className="space-y-2">
          <label className="text-sm font-medium">Путь к ffmpeg.exe</label>
          <div className="flex gap-2">
            <input
              type="text"
              value={ffmpegPath}
              onChange={(e) => setFfmpegPath(e.target.value)}
              placeholder="C:\ffmpeg\bin\ffmpeg.exe"
              className="flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm
                         placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <Button type="button" variant="outline" size="sm" onClick={pickFfmpeg}>
              Обзор
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Нужен для конвертации AAC/M4A/WMA перед транскрипцией. Если пусто — ищется в PATH.
          </p>
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wide">
          Ollama — парсинг итога дня
        </h2>

        <div className="space-y-2">
          <label className="text-sm font-medium">Модель для Daily Log-парсера</label>
          <input
            type="text"
            value={parserModel}
            onChange={(e) => setParserModel(e.target.value)}
            placeholder="llama3.2:3b"
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm
                       placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          />
          <p className="text-xs text-muted-foreground">
            Имя должно точно совпадать с тем, что показывает <span className="font-mono">ollama list</span>.
            Рекомендации по выбору модели — в <span className="font-mono">OLLAMA_SETUP.md</span>.
          </p>
        </div>
      </section>

      <div className="flex items-center gap-3">
        <Button onClick={handleSave} disabled={saving}>
          {saving ? "Сохраняю…" : "Сохранить"}
        </Button>
        {saved && (
          <span className="text-sm text-green-700">Сохранено</span>
        )}
      </div>
    </div>
  );
}
