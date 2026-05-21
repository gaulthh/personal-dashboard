import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { InboxForm } from "@/components/InboxForm";
import { InboxProcessor } from "@/components/InboxProcessor";
import { VoiceRecorder } from "@/components/VoiceRecorder";
import { useInboxStore } from "@/store/inboxStore";
import { useGoalsStore } from "@/store/goalsStore";
import {
  getTodayIso,
  dayOfWeekRu,
  readDay,
  saveDay,
  saveNote,
  getNowIso,
  getAppConfig,
} from "@/lib/tauri-api";
import type { InboxItem, ClaudeProposal } from "@/types/inbox";
import type { Task } from "@/types/day";

const MONTHS_RU = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];

function formatDate(iso: string): string {
  const d = new Date(iso);
  const day = d.getDate();
  const month = MONTHS_RU[d.getMonth()];
  const h = String(d.getHours()).padStart(2, "0");
  const m = String(d.getMinutes()).padStart(2, "0");
  return `${day} ${month}, ${h}:${m}`;
}

interface InboxRowProps {
  item: InboxItem;
  onProcess: (item: InboxItem) => void;
  onDelete: (id: string) => void;
}

function InboxRow({ item, onProcess, onDelete }: InboxRowProps) {
  const [deleting, setDeleting] = useState(false);

  async function handleDelete() {
    setDeleting(true);
    try {
      await onDelete(item.id);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="bg-card border border-border rounded-lg px-4 py-3 space-y-2">
      <p className="text-xs text-muted-foreground">{formatDate(item.created_at)}</p>
      <p className="text-sm whitespace-pre-wrap break-words">{item.text}</p>
      <div className="flex gap-2 pt-1">
        <Button size="sm" variant="outline" onClick={() => onProcess(item)}>
          Разобрать
        </Button>
        <Button size="sm" variant="outline" onClick={handleDelete} disabled={deleting}>
          {deleting ? "…" : "Удалить"}
        </Button>
      </div>
    </div>
  );
}

export function InboxScreen() {
  const { items, loaded, isLoading, error, load, addItem, removeItem } = useInboxStore();
  const { goals, loaded: goalsLoaded, load: loadGoals } = useGoalsStore();
  const [formOpen, setFormOpen] = useState(false);
  const [processingItem, setProcessingItem] = useState<InboxItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [whisperConfigured, setWhisperConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    getAppConfig()
      .then((cfg) => setWhisperConfigured(!!cfg.whisper_bin_path && !!cfg.whisper_model_path))
      .catch(() => setWhisperConfigured(false));
  }, []);

  useEffect(() => {
    if (!loaded) load();
  }, [loaded, load]);

  useEffect(() => {
    if (!goalsLoaded) loadGoals();
  }, [goalsLoaded, loadGoals]);

  async function handleSave(text: string) {
    setSaving(true);
    try {
      await addItem(text);
      setFormOpen(false);
    } finally {
      setSaving(false);
    }
  }

  async function handleAcceptProposal(proposal: ClaudeProposal) {
    if (!processingItem) return;
    const item = processingItem;

    if (proposal.action === "task" && proposal.task_title) {
      const today = getTodayIso();
      const dayData = await readDay(today);
      const existingTasks = dayData?.tasks ?? [];
      const newTask: Task = {
        id: `task-${today}-${String(existingTasks.length + 1).padStart(3, "0")}`,
        title: proposal.task_title,
        goal_id: proposal.goal_id ?? null,
        source: "from_inbox",
        status: "open",
        transferred_to: null,
        transferred_from: null,
        transfers: [],
      };
      const updatedDay = dayData ?? {
        date: today,
        day_of_week: dayOfWeekRu(today),
        wake_time: null,
        self_score: null,
        self_score_notes: "",
        morning_habits: {},
        processed_by_claude: false,
        steps: null,
        sleep_hours: null,
        tasks: [],
        scale_scores: {},
      };
      updatedDay.tasks = [...existingTasks, newTask];
      await saveDay(updatedDay);
      await removeItem(item.id);

    } else if (proposal.action === "note" && proposal.note_title) {
      await saveNote({
        id: `note-${Date.now()}`,
        title: proposal.note_title,
        created_at: getNowIso(),
        source: "from_inbox",
        body: item.text,
      });
      await removeItem(item.id);

    } else if (proposal.action === "delete") {
      await removeItem(item.id);

    }
    // action === "keep": просто закрыть процессор

    setProcessingItem(null);
  }

  const activeGoals = goals.filter((g) => g.status === "active" || g.status === "reopened");

  if (isLoading && !loaded) {
    return (
      <div className="flex items-center justify-center p-16">
        <p className="text-muted-foreground">Загрузка…</p>
      </div>
    );
  }

  async function handleVoiceTranscript(text: string) {
    if (!text.trim()) return;
    setSaving(true);
    try {
      await addItem(text.trim());
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-md mx-auto px-4 py-8 space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">
          Входящие
          {items.length > 0 && (
            <span className="text-muted-foreground font-normal text-lg ml-2">({items.length})</span>
          )}
        </h1>
        <Button size="sm" onClick={() => setFormOpen(true)} disabled={saving}>
          + Добавить
        </Button>
      </div>

      {whisperConfigured === true && (
        <VoiceRecorder onTranscript={handleVoiceTranscript} disabled={saving} />
      )}

      {error && (
        <div className="rounded-lg border border-destructive bg-destructive/10 px-4 py-3">
          <p className="text-sm text-destructive">{error}</p>
        </div>
      )}

      {items.length === 0 && !isLoading && (
        <div className="text-center py-12">
          <p className="text-muted-foreground">Входящие пусты.</p>
        </div>
      )}

      <div className="space-y-3">
        {items.map((item) => (
          <InboxRow
            key={item.id}
            item={item}
            onProcess={setProcessingItem}
            onDelete={removeItem}
          />
        ))}
      </div>

      <InboxForm
        open={formOpen}
        onSave={handleSave}
        onClose={() => setFormOpen(false)}
      />

      {processingItem && (
        <InboxProcessor
          item={processingItem}
          goals={activeGoals}
          onAccept={handleAcceptProposal}
          onClose={() => setProcessingItem(null)}
        />
      )}
    </div>
  );
}
