import { invoke } from "@tauri-apps/api/core";
import type { Day, HabitConfig, TaskWithDate } from "@/types/day";
import type { State, Goal, GoalStatus } from "@/types/goals";
import type { InboxItem, Note } from "@/types/inbox";
import type { FullNote, Connection, LinkCandidate } from "@/types/notes";
import type { Person, Book, TrainingProgram } from "@/types/objects";

export interface AppConfig {
  vault_path: string;
  schema_version: string;
  whisper_bin_path: string;
  whisper_model_path: string;
  daily_log_parser_model: string;
  detective_model: string;
  detective_lookback_days: number;
  detective_auto_run: boolean;
  weekly_review_enabled: boolean;
  ffmpeg_path: string;
}

const WEEKDAYS_RU = [
  "воскресенье", "понедельник", "вторник", "среда",
  "четверг", "пятница", "суббота",
];

export { getTodayIso, addDays, toIsoLocal } from "@/lib/dates";

export interface VisionData {
  body: string;
  modified: string | null;
}

export async function getVaultPath(): Promise<string | null> {
  return invoke<string | null>("get_vault_path");
}

export async function setVaultPath(path: string): Promise<void> {
  return invoke<void>("set_vault_path", { path });
}

export async function clearVaultPath(): Promise<void> {
  return invoke<void>("clear_vault_path");
}

export async function readVision(): Promise<VisionData | null> {
  return invoke<VisionData | null>("read_vision");
}

export async function saveVision(body: string): Promise<void> {
  return invoke<void>("save_vision", { body });
}

export function dayOfWeekRu(isoDate: string): string {
  const d = new Date(isoDate + "T00:00:00");
  return WEEKDAYS_RU[d.getDay()];
}

export async function readHabitConfig(): Promise<HabitConfig> {
  return invoke<HabitConfig>("read_habit_config");
}

export async function readDay(date: string): Promise<Day | null> {
  return invoke<Day | null>("read_day", { date });
}

export async function saveDay(day: Day): Promise<void> {
  return invoke<void>("save_day", { day });
}

export async function readDaysRange(from: string, to: string): Promise<Day[]> {
  return invoke<Day[]>("read_days_range", { from, to });
}

export async function readDayBody(date: string): Promise<string | null> {
  return invoke<string | null>("read_day_body", { date });
}

export async function saveDayBody(date: string, body: string): Promise<void> {
  return invoke<void>("save_day_body", { date, body });
}

export async function listStates(): Promise<State[]> {
  return invoke<State[]>("list_states");
}

export async function saveState(state: State): Promise<void> {
  return invoke<void>("save_state", { state });
}

export async function listGoals(includeArchived: boolean): Promise<Goal[]> {
  return invoke<Goal[]>("list_goals", { includeArchived });
}

export async function saveGoal(goal: Goal): Promise<void> {
  return invoke<void>("save_goal", { goal });
}

export async function updateGoalStatus(id: string, status: GoalStatus): Promise<void> {
  return invoke<void>("update_goal_status", { id, status });
}

export async function saveHabitConfig(config: HabitConfig): Promise<void> {
  return invoke<void>("save_habit_config", { config });
}

export async function transferTask(
  taskId: string,
  fromDate: string,
  toDate: string,
): Promise<void> {
  return invoke<void>("transfer_task", { taskId, fromDate, toDate });
}

export async function listAllTasks(): Promise<TaskWithDate[]> {
  return invoke<TaskWithDate[]>("list_all_tasks");
}

export function getNowIso(): string {
  return new Date().toISOString().slice(0, 19);
}

export async function listInbox(): Promise<InboxItem[]> {
  return invoke<InboxItem[]>("list_inbox");
}

export async function saveInboxItem(item: InboxItem): Promise<void> {
  return invoke<void>("save_inbox_item", { item });
}

export async function deleteInboxItem(id: string): Promise<void> {
  return invoke<void>("delete_inbox_item", { id });
}

export async function saveNote(note: Note): Promise<void> {
  return invoke<void>("save_note", { note });
}

export async function runClaude(prompt: string): Promise<string> {
  return invoke<string>("run_claude", { prompt });
}

// --- Notes (Срез 5) ---

export async function listNotes(): Promise<FullNote[]> {
  return invoke<FullNote[]>("list_notes");
}

export async function saveFullNote(note: FullNote): Promise<void> {
  return invoke<void>("save_full_note", { note });
}

export async function deleteNote(id: string): Promise<void> {
  return invoke<void>("delete_note", { id });
}

export async function saveConnection(connection: Connection): Promise<void> {
  return invoke<void>("save_connection", { connection });
}

export async function listConnections(noteId: string): Promise<Connection[]> {
  return invoke<Connection[]>("list_connections", { noteId });
}

export async function deleteConnection(id: string): Promise<void> {
  return invoke<void>("delete_connection", { id });
}

// ── T5: Папки в vault ─────────────────────────────────────────────────────────

export async function listFolders(): Promise<string[]> {
  return invoke<string[]>("list_folders");
}

export async function createFolder(path: string): Promise<void> {
  return invoke<void>("create_folder", { path });
}

export async function renameFolder(oldPath: string, newPath: string): Promise<void> {
  return invoke<void>("rename_folder", { oldPath, newPath });
}

export async function deleteFolder(path: string): Promise<void> {
  return invoke<void>("delete_folder", { path });
}

export async function moveNote(noteId: string, newFolder: string): Promise<void> {
  return invoke<void>("move_note", { noteId, newFolder });
}

// ── T6: Wikilinks + бэклинки ─────────────────────────────────────────────────

export async function resolveWikilink(name: string): Promise<FullNote | null> {
  return invoke<FullNote | null>("resolve_wikilink", { name });
}

export async function listBacklinks(noteTitle: string): Promise<FullNote[]> {
  return invoke<FullNote[]>("list_backlinks", { noteTitle });
}

/** T8: Переносит vault/objects/ → vault/notes/, возвращает число перенесённых файлов. */
export async function migrateObjectsToNotes(): Promise<number> {
  return invoke<number>("migrate_objects_to_notes");
}

export async function checkOllama(): Promise<boolean> {
  return invoke<boolean>("check_ollama");
}

export async function embedNote(noteId: string, text: string): Promise<void> {
  return invoke<void>("embed_note", { noteId, text });
}

export async function findSimilarNotes(
  text: string,
  excludeId: string,
  limit: number,
): Promise<LinkCandidate[]> {
  return invoke<LinkCandidate[]>("find_similar_notes", { text, excludeId, limit });
}

// ── T4: Настраиваемые шкалы ───────────────────────────────────────────────────

export type ScaleSlot = "morning" | "evening" | "on_demand";

export interface Scale {
  id: string;
  name: string;
  range_min: number;
  range_max: number;
  criteria: Record<string, string>;
  state_id: string | null;
  slot: ScaleSlot;
  active: boolean;
}

export async function listScales(): Promise<Scale[]> {
  return invoke<Scale[]>("list_scales");
}

export async function saveScale(scale: Scale): Promise<void> {
  return invoke<void>("save_scale", { scale });
}

export async function deleteScale(id: string): Promise<void> {
  return invoke<void>("delete_scale", { id });
}

// ── Объекты (Срез 8) ─────────────────────────────────────────────────────────

export async function listPeople(): Promise<Person[]> {
  return invoke<Person[]>("list_people");
}
export async function savePerson(person: Person): Promise<Person> {
  return invoke<Person>("save_person", { person });
}
export async function deletePerson(id: string): Promise<void> {
  return invoke<void>("delete_person", { id });
}

export async function listBooks(): Promise<Book[]> {
  return invoke<Book[]>("list_books");
}
export async function saveBook(book: Book): Promise<Book> {
  return invoke<Book>("save_book", { book });
}
export async function deleteBook(id: string): Promise<void> {
  return invoke<void>("delete_book", { id });
}

export async function listTrainingPrograms(): Promise<TrainingProgram[]> {
  return invoke<TrainingProgram[]>("list_training_programs");
}
export async function getTodaysScheduledPrograms(): Promise<TrainingProgram[]> {
  return invoke<TrainingProgram[]>("get_todays_scheduled_programs");
}
export async function saveTrainingProgram(program: TrainingProgram): Promise<TrainingProgram> {
  return invoke<TrainingProgram>("save_training_program", { program });
}
export async function deleteTrainingProgram(id: string): Promise<void> {
  return invoke<void>("delete_training_program", { id });
}

export async function logTrainingSession(programId: string, date: string, notes: string): Promise<void> {
  return invoke<void>("log_training_session", { programId, date, notes });
}
export async function logReadingSession(bookId: string, date: string, pagesRead: number): Promise<void> {
  return invoke<void>("log_reading_session", { bookId, date, pagesRead });
}

// --- Конфиг приложения (Срез 6) ---

export async function getAppConfig(): Promise<AppConfig> {
  return invoke<AppConfig>("get_app_config");
}

export async function saveVoiceConfig(
  whisperBinPath: string,
  whisperModelPath: string,
  dailyLogParserModel: string,
  ffmpegPath: string,
): Promise<void> {
  return invoke<void>("save_voice_config", {
    whisperBinPath,
    whisperModelPath,
    dailyLogParserModel,
    ffmpegPath,
  });
}

export async function transcribeAudio(audioBytes: number[]): Promise<string> {
  return invoke<string>("transcribe_audio", { audioBytes });
}

export async function parseDailyLog(
  dayText: string,
  frontmatterJson: string,
): Promise<import("@/types/voice").DayParseResult> {
  return invoke("parse_daily_log", { dayText, frontmatterJson });
}

export async function saveDetectiveConfig(
  detectiveModel: string,
  detectiveLookbackDays: number,
  detectiveAutoRun: boolean,
  weeklyReviewEnabled: boolean,
): Promise<void> {
  return invoke<void>("save_detective_config", {
    detectiveModel,
    detectiveLookbackDays,
    detectiveAutoRun,
    weeklyReviewEnabled,
  });
}

export async function runPatternDetective(): Promise<import("@/types/detective").DetectiveCache> {
  return invoke("run_pattern_detective");
}

export async function getDetectiveInsights(): Promise<import("@/types/detective").DetectiveCache | null> {
  return invoke("get_detective_insights");
}

export async function applyDayParseResults(
  date: string,
  accepted: import("@/types/voice").ParseSuggestion[],
): Promise<void> {
  return invoke<void>("apply_day_parse_results", { date, accepted });
}

// ── Голосовой архив (T9) ─────────────────────────────────────────────────────

export interface VoiceEntry {
  date: string;
  filename: string;
  audio_path: string;
  transcript_path: string | null;
  has_transcript: boolean;
  size_bytes: number | null;
}

export interface ImportResult {
  imported: string[];
  skipped: string[];
  errors: string[];
}

export async function getVoiceArchivePath(): Promise<string> {
  return invoke<string>("get_voice_archive_path");
}

export async function setVoiceArchivePath(path: string): Promise<void> {
  return invoke<void>("set_voice_archive_path", { path });
}

export async function listVoiceArchive(): Promise<VoiceEntry[]> {
  return invoke<VoiceEntry[]>("list_voice_archive");
}

export async function importAudioFiles(paths: string[]): Promise<ImportResult> {
  return invoke<ImportResult>("import_audio_files", { paths });
}

export async function importAudioFolder(folder: string): Promise<ImportResult> {
  return invoke<ImportResult>("import_audio_folder", { folder });
}

export async function searchVoiceArchive(query: string): Promise<VoiceEntry[]> {
  return invoke<VoiceEntry[]>("search_voice_archive", { query });
}

export async function readVoiceTranscript(transcriptPath: string): Promise<string> {
  return invoke<string>("read_voice_transcript", { transcriptPath });
}

export async function transcribeArchiveFile(audioPath: string): Promise<string> {
  return invoke<string>("transcribe_archive_file", { audioPath });
}

export async function readAudioBase64(path: string): Promise<string> {
  return invoke<string>("read_audio_base64", { path });
}

export async function setDayVoiceLink(date: string, audioPath: string | null): Promise<void> {
  return invoke<void>("set_day_voice_link", { date, audioPath });
}

export async function saveRecordingForDay(
  audioBytes: number[],
  date: string,
  transcript: string,
): Promise<string> {
  return invoke<string>("save_recording_for_day", { audioBytes, date, transcript });
}

// ── T16: Граф связей ─────────────────────────────────────────────────────────

export interface GraphNode {
  id: string;
  label: string;
  /** "note" | "book" | "person" | "program" | "retro" */
  node_type: string;
  folder: string;
}

export interface GraphLink {
  source: string;
  target: string;
  /** "wikilink" | "semantic" */
  kind: string;
}

export interface GraphData {
  nodes: GraphNode[];
  links: GraphLink[];
}

export async function getGraphData(): Promise<GraphData> {
  return invoke<GraphData>("get_graph_data");
}

// ── T15: Ретроспективы целей ─────────────────────────────────────────────────

export async function saveRetroNote(
  goalId: string,
  goalName: string,
  date: string,
  text: string,
): Promise<import("@/types/notes").FullNote> {
  return invoke("save_retro_note", { goalId, goalName, date, text });
}

export async function listGoalRetros(goalId: string): Promise<import("@/types/notes").FullNote[]> {
  return invoke("list_goal_retros", { goalId });
}

// ── T14: Oracle Mode ─────────────────────────────────────────────────────────

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export type OracleMode = "recent" | "semantic" | "hybrid";

export interface OracleSource {
  kind: "note" | "book" | "person" | "program" | "retro" | "day";
  id: string;
  title: string;
  snippet: string;
  score: number;
}

export interface OracleResponse {
  answer: string;
  sources: OracleSource[];
}

export async function oracleQuery(
  question: string,
  history: ChatMessage[],
  model: string,
  mode: OracleMode = "recent",
): Promise<OracleResponse> {
  return invoke<OracleResponse>("oracle_query", { question, history, model, mode });
}

// ── T23: Assistant (гид по функциям приложения) ─────────────────────────────

export interface AssistantResponse {
  answer: string;
}

export async function assistantQuery(
  question: string,
  history: ChatMessage[],
  model: string,
): Promise<AssistantResponse> {
  return invoke<AssistantResponse>("assistant_query", { question, history, model });
}
