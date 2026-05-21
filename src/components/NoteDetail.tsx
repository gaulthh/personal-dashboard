import { useEffect, useState } from "react";
import type { FullNote, Connection, LinkType } from "@/types/notes";
import { useNotesStore } from "@/store/notesStore";
import { listConnections, saveConnection, deleteConnection, getNowIso, resolveWikilink, listBacklinks, runClaude } from "@/lib/tauri-api";
import { NoteForm } from "@/components/NoteForm";

interface NoteDetailProps {
  note: FullNote;
  onClose: () => void;
  onNoteUpdated: (note: FullNote) => void;
  onTagClick?: (tag: string) => void;
}

function isContradiction(conn: Connection): boolean {
  return conn.link_type === "contradicts" || conn.reason.toLowerCase().includes("противоречи");
}

const LINK_TYPE_LABELS: Record<LinkType, string> = {
  develops:   "развивает",
  contradicts: "противоречит",
  example:    "пример",
};

const LINK_TYPE_CLASSES: Record<LinkType, string> = {
  develops:   "bg-primary/10 text-primary",
  contradicts: "bg-destructive/10 text-destructive",
  example:    "bg-muted text-muted-foreground",
};

function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
}

interface AddConnectionFormProps {
  currentNoteId: string;
  allNotes: FullNote[];
  existingConnections: Connection[];
  onSaved: () => void;
  onCancel: () => void;
}

function AddConnectionForm({ currentNoteId, allNotes, existingConnections, onSaved, onCancel }: AddConnectionFormProps) {
  const others = allNotes.filter((n) => n.id !== currentNoteId);
  const [targetId, setTargetId] = useState(others[0]?.id ?? "");
  const [reason, setReason] = useState("");
  const [linkType, setLinkType] = useState<LinkType | "">("");
  const [saving, setSaving] = useState(false);
  const [detectingType, setDetectingType] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function findExisting(tid: string): Connection | undefined {
    return existingConnections.find(
      (c) => (c.from_id === currentNoteId && c.to_id === tid) ||
             (c.to_id === currentNoteId && c.from_id === tid)
    );
  }

  const existingConn = findExisting(targetId);

  function handleTargetChange(tid: string) {
    setTargetId(tid);
    const existing = findExisting(tid);
    if (existing) {
      setReason(existing.reason);
      setLinkType(existing.link_type ?? "");
    } else {
      setReason("");
      setLinkType("");
    }
  }

  async function handleDetectType() {
    const currentNote = allNotes.find((n) => n.id === currentNoteId);
    const targetNote = allNotes.find((n) => n.id === targetId);
    if (!currentNote || !targetNote) return;
    if (!reason.trim()) { setError("Сначала укажите причину связи."); return; }

    setDetectingType(true);
    setError(null);
    try {
      const prompt = `Определи тип семантической связи между двумя заметками.

Заметка A: «${currentNote.title}»
${currentNote.body.slice(0, 300)}

Заметка B: «${targetNote.title}»
${targetNote.body.slice(0, 300)}

Причина связи: ${reason.trim()}

Варианты типов:
- develops: A развивает, дополняет или уточняет идею B
- contradicts: A и B противоречат друг другу
- example: A является примером или частным случаем B

Ответь одним словом: develops, contradicts или example.`;

      const response = await runClaude(prompt);
      const clean = response.trim().toLowerCase();
      if (clean.includes("contradicts")) setLinkType("contradicts");
      else if (clean.includes("develops")) setLinkType("develops");
      else if (clean.includes("example")) setLinkType("example");
      else setError(`Claude ответил неожиданно: ${response.slice(0, 80)}`);
    } catch (e) {
      setError(String(e));
    } finally {
      setDetectingType(false);
    }
  }

  async function handleSave() {
    if (!targetId) { setError("Выберите заметку."); return; }
    if (!reason.trim()) { setError("Укажите причину связи."); return; }
    setSaving(true);
    setError(null);
    try {
      const conn: Connection = {
        id: `conn-${Date.now()}`,
        from_id: currentNoteId,
        to_id: targetId,
        reason: reason.trim(),
        created_at: getNowIso(),
        created_by: "user",
        link_type: linkType || undefined,
      };
      await saveConnection(conn);
      onSaved();
    } catch (e) {
      setError(String(e));
      setSaving(false);
    }
  }

  if (others.length === 0) {
    return (
      <div className="text-sm text-muted-foreground italic">
        Других заметок нет — создайте их сначала.
      </div>
    );
  }

  return (
    <div className="space-y-2 pt-2">
      <div className="flex items-center gap-2">
        <select
          value={targetId}
          onChange={(e) => handleTargetChange(e.target.value)}
          className="flex-1 px-3 py-2 text-sm bg-input border border-border rounded-md outline-none focus:ring-1 focus:ring-ring"
        >
          {others.map((n) => (
            <option key={n.id} value={n.id}>
              {n.title || "(без названия)"}
            </option>
          ))}
        </select>
        {existingConn && (
          <span className="shrink-0 text-xs text-amber-600 dark:text-amber-400 font-medium px-1.5 py-0.5 bg-amber-50 dark:bg-amber-950/30 rounded border border-amber-200 dark:border-amber-800">
            обновление
          </span>
        )}
      </div>
      {existingConn && (
        <p className="text-xs text-muted-foreground -mt-1">
          Связь с этой заметкой уже существует — сохранение заменит её.
        </p>
      )}
      <input
        type="text"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Причина связи (обязательно)"
        autoFocus
        className="w-full px-3 py-2 text-sm bg-input border border-border rounded-md outline-none focus:ring-1 focus:ring-ring"
      />
      <div className="flex items-center gap-2">
        <select
          value={linkType}
          onChange={(e) => setLinkType(e.target.value as LinkType | "")}
          className="flex-1 px-3 py-2 text-sm bg-input border border-border rounded-md outline-none focus:ring-1 focus:ring-ring"
        >
          <option value="">Тип связи не задан</option>
          <option value="develops">развивает</option>
          <option value="contradicts">противоречит</option>
          <option value="example">пример</option>
        </select>
        <button
          type="button"
          onClick={handleDetectType}
          disabled={detectingType || !targetId}
          title="Попросить Claude определить тип"
          className="shrink-0 px-2 py-2 text-xs text-muted-foreground hover:text-foreground border border-border rounded-md hover:bg-muted/50 disabled:opacity-40 transition-colors"
        >
          {detectingType ? "…" : "← AI"}
        </button>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2 justify-end">
        <button type="button" onClick={onCancel} className="text-sm text-muted-foreground hover:text-foreground">
          Отмена
        </button>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="px-3 py-1.5 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 disabled:opacity-50"
        >
          {saving ? "Сохраняю…" : existingConn ? "Обновить" : "Сохранить"}
        </button>
      </div>
    </div>
  );
}

// ── WikiBody — рендерит тело заметки с кликабельными [[...]] ─────────────────

interface WikiBodyProps {
  text: string;
  onWikiClick: (target: string) => void;
}

function WikiBody({ text, onWikiClick }: WikiBodyProps) {
  if (!text) {
    return <span className="italic text-muted-foreground">Текст не добавлен</span>;
  }

  const segments: React.ReactNode[] = [];
  const pattern = /\[\[([^\]]+)\]\]/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIdx) {
      segments.push(text.slice(lastIdx, match.index));
    }
    const target = match[1];
    segments.push(
      <button
        key={match.index}
        type="button"
        onClick={() => onWikiClick(target)}
        className="text-primary hover:underline font-medium"
        title={`Открыть: ${target}`}
      >
        {target}
      </button>
    );
    lastIdx = match.index + match[0].length;
  }
  if (lastIdx < text.length) {
    segments.push(text.slice(lastIdx));
  }

  return <>{segments}</>;
}

// ── BacklinksSection ─────────────────────────────────────────────────────────

interface BacklinksSectionProps {
  noteTitle: string;
  onOpen: (note: FullNote) => void;
}

function BacklinksSection({ noteTitle, onOpen }: BacklinksSectionProps) {
  const [backlinks, setBacklinks] = useState<FullNote[] | null>(null);

  useEffect(() => {
    if (!noteTitle) return;
    listBacklinks(noteTitle)
      .then(setBacklinks)
      .catch(() => setBacklinks([]));
  }, [noteTitle]);

  if (backlinks === null) return null;
  if (backlinks.length === 0) return null;

  return (
    <div className="space-y-2 pt-2 border-t border-border">
      <h3 className="text-sm font-semibold text-foreground">
        Бэклинки ({backlinks.length})
      </h3>
      <div className="space-y-1">
        {backlinks.map((n) => (
          <button
            key={n.id}
            type="button"
            onClick={() => onOpen(n)}
            className="w-full text-left px-3 py-2 rounded-md text-sm hover:bg-muted/60 transition-colors"
          >
            <span className="font-medium">{n.title || <span className="italic text-muted-foreground">Без названия</span>}</span>
            {n.body && (
              <span className="block text-xs text-muted-foreground truncate mt-0.5">
                {n.body.slice(0, 80)}
              </span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}

// ── ConnectionCard ───────────────────────────────────────────────────────────

interface ConnectionCardProps {
  conn: Connection;
  otherNote: FullNote | undefined;
  isContra: boolean;
  deleting: boolean;
  onDelete: () => void;
  onTypeChange: (lt: LinkType | undefined) => void;
}

function ConnectionCard({ conn, otherNote, isContra, deleting, onDelete, onTypeChange }: ConnectionCardProps) {
  const [editingType, setEditingType] = useState(false);

  return (
    <div
      className={[
        "p-3 rounded-lg border text-sm space-y-1",
        isContra
          ? "border-destructive/40 bg-destructive/5"
          : "border-border bg-muted/30",
      ].join(" ")}
    >
      <div className="font-medium flex items-center gap-1.5 flex-wrap">
        {isContra && <span title="Противоречие">⚡</span>}
        <span className="flex-1 min-w-0 truncate">
          {otherNote?.title || <span className="italic text-muted-foreground">(заметка удалена)</span>}
        </span>
        {conn.link_type ? (
          <button
            type="button"
            onClick={() => setEditingType((v) => !v)}
            className={[
              "shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded-full",
              LINK_TYPE_CLASSES[conn.link_type],
            ].join(" ")}
            title="Изменить тип"
          >
            {LINK_TYPE_LABELS[conn.link_type]}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setEditingType((v) => !v)}
            className="shrink-0 text-[10px] text-muted-foreground/60 hover:text-muted-foreground px-1 py-0.5 rounded border border-dashed border-muted-foreground/30 transition-colors"
            title="Задать тип"
          >
            тип?
          </button>
        )}
      </div>
      {editingType && (
        <div className="flex gap-1 flex-wrap pt-0.5">
          {(["develops", "contradicts", "example"] as LinkType[]).map((lt) => (
            <button
              key={lt}
              type="button"
              onClick={() => { onTypeChange(lt); setEditingType(false); }}
              className={[
                "text-[10px] px-1.5 py-0.5 rounded-full font-medium transition-colors",
                conn.link_type === lt
                  ? LINK_TYPE_CLASSES[lt]
                  : "bg-muted text-muted-foreground hover:bg-muted/80",
              ].join(" ")}
            >
              {LINK_TYPE_LABELS[lt]}
            </button>
          ))}
          {conn.link_type && (
            <button
              type="button"
              onClick={() => { onTypeChange(undefined); setEditingType(false); }}
              className="text-[10px] px-1.5 py-0.5 rounded-full text-muted-foreground hover:text-destructive transition-colors"
            >
              сбросить
            </button>
          )}
        </div>
      )}
      <div className="text-muted-foreground">{conn.reason}</div>
      <button
        type="button"
        onClick={onDelete}
        disabled={deleting}
        className="text-xs text-muted-foreground hover:text-destructive transition-colors disabled:opacity-50"
      >
        {deleting ? "Удаляю…" : "Удалить связь"}
      </button>
    </div>
  );
}

// ── NoteDetail ────────────────────────────────────────────────────────────────

export function NoteDetail({ note: initialNote, onClose, onNoteUpdated, onTagClick }: NoteDetailProps) {
  const [note, setNote] = useState<FullNote>(initialNote);
  const [navHistory, setNavHistory] = useState<FullNote[]>([]);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [loadingConn, setLoadingConn] = useState(false);
  const [showAddConn, setShowAddConn] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [deletingConn, setDeletingConn] = useState<string | null>(null);

  const allNotes = useNotesStore((s) => s.notes);
  const removeNote = useNotesStore((s) => s.removeNote);

  useEffect(() => {
    setNote(initialNote);
    setNavHistory([]);
  }, [initialNote]);

  async function handleWikiClick(target: string) {
    const resolved = await resolveWikilink(target).catch(() => null);
    if (!resolved) return;
    setNavHistory((h) => [...h, note]);
    setNote(resolved);
    setShowAddConn(false);
    setShowEdit(false);
  }

  function handleNavBack() {
    if (navHistory.length === 0) return;
    const prev = navHistory[navHistory.length - 1];
    setNavHistory((h) => h.slice(0, -1));
    setNote(prev);
    setShowAddConn(false);
    setShowEdit(false);
  }

  async function loadConnections() {
    setLoadingConn(true);
    try {
      const conns = await listConnections(note.id);
      setConnections(conns);
    } catch (_) {
      // ignore
    } finally {
      setLoadingConn(false);
    }
  }

  useEffect(() => {
    loadConnections();
  }, [note.id]); // eslint-disable-line react-hooks/exhaustive-deps

  function getOtherNote(conn: Connection): FullNote | undefined {
    const otherId = conn.from_id === note.id ? conn.to_id : conn.from_id;
    return allNotes.find((n) => n.id === otherId);
  }

  async function handleDeleteNote() {
    if (!confirm(`Удалить заметку «${note.title || "(без названия)"}»? Связи тоже будут удалены.`)) return;
    await removeNote(note.id);
    onClose();
  }

  async function handleDeleteConnection(id: string) {
    setDeletingConn(id);
    try {
      await deleteConnection(id);
      setConnections((c) => c.filter((x) => x.id !== id));
    } finally {
      setDeletingConn(null);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm"
      onKeyDown={handleKeyDown}
    >
      <div className="bg-card border border-border rounded-xl shadow-xl w-full max-w-2xl mx-4 max-h-[85vh] flex flex-col">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 p-6 pb-4 border-b border-border">
          <div className="flex-1 min-w-0">
            {navHistory.length > 0 && (
              <button
                type="button"
                onClick={handleNavBack}
                className="text-xs text-muted-foreground hover:text-foreground mb-1 flex items-center gap-1"
              >
                ← {navHistory[navHistory.length - 1].title || "Назад"}
              </button>
            )}
            <div className="text-xs text-muted-foreground mb-1 flex flex-wrap items-center gap-1">
              <span>{formatDate(note.updated_at)}</span>
              {note.tags.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => onTagClick?.(t)}
                  className={[
                    "font-mono",
                    onTagClick
                      ? "hover:text-primary cursor-pointer transition-colors"
                      : "cursor-default",
                  ].join(" ")}
                  title={onTagClick ? `Показать все заметки с #${t}` : undefined}
                >
                  #{t}
                </button>
              ))}
            </div>
            <h2 className="text-xl font-semibold leading-snug break-words">
              {note.title || <span className="italic text-muted-foreground">Без названия</span>}
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowEdit(true)}
              className="text-sm text-muted-foreground hover:text-foreground transition-colors"
            >
              Редактировать
            </button>
            <button
              type="button"
              onClick={handleDeleteNote}
              className="text-sm text-destructive hover:opacity-80 transition-colors"
            >
              Удалить
            </button>
            <button
              type="button"
              onClick={onClose}
              className="text-muted-foreground hover:text-foreground transition-colors text-xl leading-none ml-2"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Note body */}
          <div className="text-sm text-foreground whitespace-pre-wrap leading-relaxed">
            <WikiBody text={note.body} onWikiClick={handleWikiClick} />
          </div>

          {/* Backlinks */}
          <BacklinksSection
            noteTitle={note.title}
            onOpen={(n) => {
              setNavHistory((h) => [...h, note]);
              setNote(n);
              setShowAddConn(false);
              setShowEdit(false);
            }}
          />

          {/* Connections */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">
                Связи{connections.length > 0 ? ` (${connections.length})` : ""}
              </h3>
              {!showAddConn && (
                <button
                  type="button"
                  onClick={() => setShowAddConn(true)}
                  className="text-sm text-muted-foreground hover:text-foreground transition-colors"
                >
                  + Добавить связь
                </button>
              )}
            </div>

            {loadingConn && (
              <p className="text-xs text-muted-foreground">Загрузка связей…</p>
            )}

            {!loadingConn && connections.length === 0 && !showAddConn && (
              <p className="text-xs text-muted-foreground italic">Связей нет.</p>
            )}

            {connections.map((conn) => {
              const other = getOtherNote(conn);
              const isContra = isContradiction(conn);
              return (
                <ConnectionCard
                  key={conn.id}
                  conn={conn}
                  otherNote={other}
                  isContra={isContra}
                  deleting={deletingConn === conn.id}
                  onDelete={() => handleDeleteConnection(conn.id)}
                  onTypeChange={async (lt) => {
                    const updated: Connection = { ...conn, link_type: lt };
                    await saveConnection(updated).catch(console.error);
                    setConnections((cs) => cs.map((c) => c.id === conn.id ? updated : c));
                  }}
                />
              );
            })}

            {showAddConn && (
              <AddConnectionForm
                currentNoteId={note.id}
                allNotes={allNotes}
                existingConnections={connections}
                onSaved={() => { setShowAddConn(false); loadConnections(); }}
                onCancel={() => setShowAddConn(false)}
              />
            )}
          </div>
        </div>
      </div>

      {showEdit && (
        <NoteForm
          note={note}
          onSave={(updated) => {
            setNote(updated);
            setShowEdit(false);
            onNoteUpdated(updated);
          }}
          onClose={() => setShowEdit(false)}
        />
      )}
    </div>
  );
}
