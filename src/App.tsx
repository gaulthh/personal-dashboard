import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { Button } from "@/components/ui/button";
import { NavTabs } from "@/components/NavTabs";
import { MorningScreen } from "@/components/MorningScreen";
import { EveningScreen } from "@/components/EveningScreen";
import { DayFeed } from "@/components/DayFeed";
import { ChartsScreen } from "@/components/ChartsScreen";
import { SettingsScreen } from "@/components/SettingsScreen";
import { GoalsScreen } from "@/components/GoalsScreen";
import { GoalsListScreen } from "@/components/GoalsListScreen";
import { InboxScreen } from "@/components/InboxScreen";
import { TasksScreen } from "@/components/TasksScreen";
import { NotesScreen } from "@/components/NotesScreen";
import { ScalesScreen } from "@/components/ScalesScreen";
import { VoiceArchiveScreen } from "@/components/VoiceArchiveScreen";
import { OracleScreen } from "@/components/OracleScreen";
import { AssistantScreen } from "@/components/AssistantScreen";
import { GraphScreen } from "@/components/GraphScreen";
import { useDayStore } from "@/store/dayStore";
import { useInboxStore } from "@/store/inboxStore";
import { useThemeStore } from "@/store/themeStore";
import { getTodayIso } from "@/lib/dates";
import "./App.css";

type AppState = "checking" | "onboarding" | "ready";

function App() {
  const [state, setState] = useState<AppState>("checking");
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const storeInit = useDayStore((s) => s.init);
  const activeTab = useDayStore((s) => s.activeTab);
  const currentDate = useDayStore((s) => s.currentDate);
  const loadInbox = useInboxStore((s) => s.load);
  const initTheme = useThemeStore((s) => s.init);

  useEffect(() => initTheme(), [initTheme]);

  // На будущей дате вечерний экран скрывается (T1, Р1.1) — подменяем на утренний.
  const isFuture = currentDate > getTodayIso();
  const effectiveTab = isFuture && activeTab === "evening" ? "morning" : activeTab;

  useEffect(() => {
    if (state === "ready") {
      storeInit();
      loadInbox();
    }
  }, [state, storeInit, loadInbox]);

  useEffect(() => {
    invoke<string | null>("get_vault_path")
      .then(async (path) => {
        if (!path) { setState("onboarding"); return; }
        const valid = await invoke<boolean>("is_vault_valid", { path });
        setState(valid ? "ready" : "onboarding");
        if (!valid) setError("Сохранённое хранилище недоступно. Выберите папку заново.");
      })
      .catch(() => setState("onboarding"));
  }, []);

  async function handlePickFolder() {
    setPicking(true);
    setError(null);
    try {
      const selected = await open({ directory: true, multiple: false, title: "Выберите папку для хранилища" });
      if (!selected) return;
      await invoke("set_vault_path", { path: selected });
      setState("ready");
    } catch (e) {
      setError(String(e));
    } finally {
      setPicking(false);
    }
  }

  if (state === "checking") {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center">
        <p className="text-muted-foreground">Загрузка…</p>
      </div>
    );
  }

  if (state === "onboarding") {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-8">
        <div className="max-w-md w-full text-center space-y-6">
          <div className="space-y-2">
            <h1 className="text-3xl font-semibold">Добро пожаловать в Личный дашборд</h1>
            <p className="text-muted-foreground">Выберите папку для хранилища данных.</p>
          </div>
          <Button onClick={handlePickFolder} disabled={picking} size="lg">
            {picking ? "Открываем диалог…" : "Выбрать папку"}
          </Button>
          {error && <p className="text-destructive text-sm">{error}</p>}
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen bg-background text-foreground flex flex-col overflow-hidden">
      <NavTabs />
      <div className="flex-1 overflow-auto min-h-0">
        {effectiveTab === "morning"  && <MorningScreen />}
        {effectiveTab === "evening"  && <EveningScreen />}
        {effectiveTab === "feed"     && <DayFeed />}
        {effectiveTab === "charts"   && <ChartsScreen />}
        {effectiveTab === "inbox"    && <InboxScreen />}
        {effectiveTab === "tasks"    && <TasksScreen />}
        {effectiveTab === "notes"    && <NotesScreen />}
        {effectiveTab === "goals"        && <GoalsScreen />}
        {effectiveTab === "goalsList"   && <GoalsListScreen />}
        {effectiveTab === "scales"      && <ScalesScreen />}
        {effectiveTab === "voiceArchive" && <VoiceArchiveScreen />}
        {effectiveTab === "oracle"      && <OracleScreen />}
        {effectiveTab === "assistant"   && <AssistantScreen />}
        {effectiveTab === "graph"       && <GraphScreen />}
        {effectiveTab === "settings"    && <SettingsScreen />}
      </div>
    </div>
  );
}

export default App;
