mod config;
mod util;
pub mod day;
mod vault;
mod goals;
mod inbox;
mod notes;
mod voice;
mod voice_archive;
mod detective;
mod objects;
mod scales;
mod oracle;
mod assistant;
mod graph;

use std::path::PathBuf;
use tauri::Manager;
use config::{load_config, save_config, AppConfig};
use vault::{init_vault, is_vault_valid as is_vault_valid_impl, read_habit_config as read_habit_config_impl, save_habit_config as save_habit_config_impl, HabitConfig, VisionData, read_vision as read_vision_impl, save_vision as save_vision_impl};
use day::{read_days_range as read_days_range_impl, read_day_body as read_day_body_impl, save_day_body as save_day_body_impl, transfer_task as transfer_task_impl, list_all_tasks as list_all_tasks_impl};

/// Возвращает путь к vault из конфига приложения.
/// Возвращает None при первом запуске (конфига ещё нет).
#[tauri::command]
fn get_vault_path() -> Result<Option<String>, String> {
    load_config()
        .map(|opt| opt.map(|cfg| cfg.vault_path))
        .map_err(|e| e.to_string())
}

/// Сохраняет путь к vault в конфиг приложения и инициализирует структуру vault.
#[tauri::command]
fn set_vault_path(path: String) -> Result<(), String> {
    let vault_path = PathBuf::from(&path);

    // Инициализируем vault на диске (создаём папки и habit-config)
    init_vault(&vault_path).map_err(|e| e.to_string())?;
    // Инициализируем дефолтные шкалы (T4)
    scales::init_default_scales(&vault_path).map_err(|e| e.to_string())?;
    // Инициализируем SQLite для embeddings и связей (Срез 5)
    notes::init_embeddings_db(&vault_path).map_err(|e| e.to_string())?;

    // Сохраняем путь, сохраняя остальные поля конфига если они уже были
    let existing = load_config().map_err(|e| e.to_string())?;
    let config = if let Some(mut c) = existing {
        c.vault_path = path;
        c
    } else {
        AppConfig {
            vault_path: path,
            schema_version: "1.0".to_string(),
            whisper_bin_path: String::new(),
            whisper_model_path: String::new(),
            daily_log_parser_model: "llama3.2:3b".to_string(),
            detective_model: "llama3.2:3b".to_string(),
            detective_lookback_days: 14,
            detective_auto_run: false,
            weekly_review_enabled: true,
            voice_archive_path: String::new(),
            ffmpeg_path: String::new(),
        }
    };
    save_config(&config).map_err(|e| e.to_string())?;

    Ok(())
}

/// Сбрасывает путь к vault в конфиге (vault_path = ""), сохраняя остальные настройки.
/// После вызова приложение должно перейти в онбординг.
#[tauri::command]
fn clear_vault_path() -> Result<(), String> {
    let existing = load_config().map_err(|e| e.to_string())?;
    if let Some(mut c) = existing {
        c.vault_path = String::new();
        save_config(&c).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Возвращает всю конфигурацию приложения (включая голосовые настройки).
#[tauri::command]
fn get_app_config() -> Result<AppConfig, String> {
    load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())
}

/// Сохраняет настройки голосового ввода (whisper paths, ffmpeg path, parser model).
#[tauri::command]
fn save_voice_config(
    whisper_bin_path: String,
    whisper_model_path: String,
    daily_log_parser_model: String,
    ffmpeg_path: String,
) -> Result<(), String> {
    let mut config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    config.whisper_bin_path = whisper_bin_path;
    config.whisper_model_path = whisper_model_path;
    config.daily_log_parser_model = if daily_log_parser_model.is_empty() {
        "llama3.2:3b".to_string()
    } else {
        daily_log_parser_model
    };
    config.ffmpeg_path = ffmpeg_path;
    save_config(&config).map_err(|e| e.to_string())
}

/// Сохраняет настройки Pattern Detective.
#[tauri::command]
fn save_detective_config(
    detective_model: String,
    detective_lookback_days: u32,
    detective_auto_run: bool,
    weekly_review_enabled: bool,
) -> Result<(), String> {
    let mut config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    config.detective_model = detective_model;
    config.detective_lookback_days = detective_lookback_days.clamp(1, 90);
    config.detective_auto_run = detective_auto_run;
    config.weekly_review_enabled = weekly_review_enabled;
    save_config(&config).map_err(|e| e.to_string())
}

/// Возвращает кэш Pattern Detective (без перезапуска анализа).
/// Возвращает null если анализ ещё не запускался.
#[tauri::command]
fn get_detective_insights() -> Result<Option<detective::DetectiveCache>, String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = std::path::PathBuf::from(&config.vault_path);
    Ok(detective::load_cache(&vault_path))
}

/// Запускает полный анализ Pattern Detective (локальный + опционально LLM) и сохраняет кэш.
#[tauri::command]
async fn run_pattern_detective() -> Result<detective::DetectiveCache, String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = std::path::PathBuf::from(&config.vault_path);

    let today = chrono::Local::now().date_naive();
    let from = today - chrono::Duration::days(config.detective_lookback_days as i64 - 1);
    let from_str = from.format("%Y-%m-%d").to_string();
    let to_str = today.format("%Y-%m-%d").to_string();
    let days = crate::day::read_days_range(&vault_path, &from_str, &to_str)
        .unwrap_or_default();

    let mut insights = detective::run_local_analysis(&vault_path, config.detective_lookback_days);

    let llm_insights = detective::run_llm_analysis(&vault_path, &days, &config.detective_model).await;
    let llm_used = !llm_insights.is_empty();
    insights.extend(llm_insights);

    // Пересортировать после добавления LLM-инсайтов
    insights.sort_by_key(|i| match i.severity {
        detective::InsightSeverity::Alert   => 0u8,
        detective::InsightSeverity::Warning => 1,
        detective::InsightSeverity::Info    => 2,
    });
    insights.truncate(10);

    let cache = detective::DetectiveCache {
        insights,
        analyzed_at: chrono::Utc::now().to_rfc3339(),
        days_analyzed: config.detective_lookback_days,
        llm_used,
    };
    detective::save_cache(&vault_path, &cache)?;
    Ok(cache)
}

// ── Oracle Mode (T14) ─────────────────────────────────────────────────────────

#[tauri::command]
async fn oracle_query(
    question: String,
    history: Vec<oracle::ChatMessage>,
    model: String,
    mode: Option<oracle::OracleMode>,
) -> Result<oracle::OracleResponse, String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let lookback = config.detective_lookback_days;
    let oracle_mode = mode.unwrap_or_default();
    oracle::query_oracle(
        &PathBuf::from(&config.vault_path),
        &question,
        &history,
        &model,
        lookback,
        oracle_mode,
    ).await
}

/// T23: AI-гид по функциям приложения — отвечает на вопросы про сам инструмент.
/// В отличие от Oracle (вопросы по данным vault'а), Assistant получает USER_GUIDE.md
/// + лёгкий снимок состояния пользователя как контекст.
#[tauri::command]
async fn assistant_query(
    question: String,
    history: Vec<oracle::ChatMessage>,
    model: String,
) -> Result<assistant::AssistantResponse, String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    assistant::query_assistant(
        &PathBuf::from(&config.vault_path),
        &question,
        &history,
        &model,
    ).await
}

/// Возвращает данные для графа связей (T16): узлы + рёбра.
#[tauri::command]
fn get_graph_data() -> Result<graph::GraphData, String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    graph::get_graph_data(&vault_path)
}

/// Читает Day из vault по дате YYYY-MM-DD. Возвращает null если файл не существует.
#[tauri::command]
fn read_day(date: String) -> Result<Option<day::Day>, String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    day::read_day(&vault_path, &date).map_err(|e| e.to_string())
}

/// Сохраняет Day в vault (создаёт или обновляет файл дня).
#[tauri::command]
fn save_day(day: day::Day) -> Result<(), String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    day::save_day(&vault_path, &day).map_err(|e| e.to_string())
}

/// Устанавливает/снимает ссылку на аудиофайл в архиве для конкретного дня (T11).
#[tauri::command]
fn set_day_voice_link(date: String, audio_path: Option<String>) -> Result<(), String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    let mut day = day::read_day(&vault_path, &date)
        .map_err(|e| e.to_string())?
        .ok_or_else(|| format!("файл дня {} не найден", date))?;
    day.voice_link = audio_path;
    day::save_day(&vault_path, &day).map_err(|e| e.to_string())
}

/// Проверяет, что vault по указанному пути существует и валиден.
#[tauri::command]
fn is_vault_valid(path: String) -> bool {
    is_vault_valid_impl(&PathBuf::from(path))
}

/// Читает все дни в диапазоне дат [from, to] (YYYY-MM-DD).
#[tauri::command]
fn read_days_range(from: String, to: String) -> Result<Vec<day::Day>, String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    read_days_range_impl(&vault_path, &from, &to).map_err(|e| e.to_string())
}

/// Читает пользовательский текст из тела файла дня (после заголовка).
#[tauri::command]
fn read_day_body(date: String) -> Result<Option<String>, String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    read_day_body_impl(&vault_path, &date).map_err(|e| e.to_string())
}

/// Сохраняет пользовательский текст в тело файла дня.
#[tauri::command]
fn save_day_body(date: String, body: String) -> Result<(), String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    save_day_body_impl(&vault_path, &date, &body).map_err(|e| e.to_string())
}

/// Возвращает все Состояния из vault/states/.
#[tauri::command]
fn list_states() -> Result<Vec<goals::State>, String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    goals::list_states(&vault_path).map_err(|e| e.to_string())
}

/// Сохраняет (создаёт или обновляет) Состояние в vault/states/{id}.md.
#[tauri::command]
fn save_state(state: goals::State) -> Result<(), String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    goals::save_state(&vault_path, &state).map_err(|e| e.to_string())
}

/// Возвращает все Цели. include_archived=true включает цели из archive/.
#[tauri::command]
fn list_goals(include_archived: bool) -> Result<Vec<goals::Goal>, String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    goals::list_goals(&vault_path, include_archived).map_err(|e| e.to_string())
}

/// Сохраняет (создаёт или обновляет) Цель. При смене статуса перемещает файл.
#[tauri::command]
fn save_goal(goal: goals::Goal) -> Result<(), String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    goals::save_goal(&vault_path, &goal).map_err(|e| e.to_string())
}

/// Меняет статус цели и перемещает файл в нужную папку archive/.
#[tauri::command]
fn update_goal_status(id: String, status: goals::GoalStatus) -> Result<(), String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    goals::update_goal_status(&vault_path, &id, status).map_err(|e| e.to_string())
}

/// Создаёт ретроспективную заметку для цели (T15).
#[tauri::command]
fn save_retro_note(
    goal_id: String,
    goal_name: String,
    date: String,
    text: String,
) -> Result<notes::FullNote, String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    notes::save_retro_note(&vault_path, &goal_id, &goal_name, &date, &text)
        .map_err(|e| e.to_string())
}

/// Возвращает список ретроспектив конкретной цели (T15).
#[tauri::command]
fn list_goal_retros(goal_id: String) -> Result<Vec<notes::FullNote>, String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    notes::list_goal_retros(&vault_path, &goal_id).map_err(|e| e.to_string())
}

/// Читает конфиг привычек из vault.
#[tauri::command]
fn read_habit_config() -> Result<HabitConfig, String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    read_habit_config_impl(&vault_path).map_err(|e| e.to_string())
}

/// Сохраняет обновлённый конфиг привычек в vault/system/habit-config.yaml.
#[tauri::command]
fn save_habit_config(config: HabitConfig) -> Result<(), String> {
    let app_config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&app_config.vault_path);
    save_habit_config_impl(&vault_path, &config).map_err(|e| e.to_string())
}

/// Переносит задачу из from_date в to_date.
#[tauri::command]
fn transfer_task(task_id: String, from_date: String, to_date: String) -> Result<(), String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    transfer_task_impl(&vault_path, &task_id, &from_date, &to_date).map_err(|e| e.to_string())
}

/// Возвращает все задачи из всех дней vault (T1/Шаг 5).
/// Используется во вкладке «Задачи» для общего среза с фильтрами.
#[tauri::command]
fn list_all_tasks() -> Result<Vec<day::TaskWithDate>, String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    list_all_tasks_impl(&vault_path).map_err(|e| e.to_string())
}

/// Возвращает все записи из vault/inbox/, отсортированные по дате (новые сверху).
#[tauri::command]
fn list_inbox() -> Result<Vec<inbox::InboxItem>, String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    inbox::list_inbox(&vault_path).map_err(|e| e.to_string())
}

/// Сохраняет запись во Входящих в vault/inbox/{id}.md.
#[tauri::command]
fn save_inbox_item(item: inbox::InboxItem) -> Result<(), String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    inbox::save_inbox_item(&vault_path, &item).map_err(|e| e.to_string())
}

/// Удаляет запись из vault/inbox/. Если файл не найден — не ошибка.
#[tauri::command]
fn delete_inbox_item(id: String) -> Result<(), String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    inbox::delete_inbox_item(&vault_path, &id).map_err(|e| e.to_string())
}

/// Показывает окно быстрой записи и фокусирует его.
#[tauri::command]
async fn show_quick_capture(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("quick-capture") {
        win.center().map_err(|e| e.to_string())?;
        win.show().map_err(|e| e.to_string())?;
        win.set_focus().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Запускает claude CLI как субпроцесс и возвращает ответ.
#[tauri::command]
async fn run_claude(prompt: String) -> Result<String, String> {
    inbox::run_claude(&prompt)
}

/// Сохраняет простую заметку в vault/notes/{id}.md.
#[tauri::command]
fn save_note(note: inbox::Note) -> Result<(), String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    inbox::save_note(&vault_path, &note).map_err(|e| e.to_string())
}

/// Возвращает все заметки из vault/notes/, отсортированные по updated_at (новые сверху).
#[tauri::command]
fn list_notes() -> Result<Vec<notes::FullNote>, String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    notes::list_notes(&vault_path).map_err(|e| e.to_string())
}

/// Сохраняет (создаёт или обновляет) заметку в vault/notes/{id}.md.
#[tauri::command]
fn save_full_note(note: notes::FullNote) -> Result<(), String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    notes::save_full_note(&vault_path, &note).map_err(|e| e.to_string())
}

/// Удаляет заметку и все её связи.
#[tauri::command]
fn delete_note(id: String) -> Result<(), String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    notes::delete_note(&vault_path, &id).map_err(|e| e.to_string())
}

/// Сохраняет связь между двумя заметками.
#[tauri::command]
fn save_connection(connection: notes::Connection) -> Result<(), String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    notes::save_connection(&vault_path, &connection).map_err(|e| e.to_string())
}

/// Возвращает все связи заметки (where from_id=id OR to_id=id).
#[tauri::command]
fn list_connections(note_id: String) -> Result<Vec<notes::Connection>, String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    notes::list_connections(&vault_path, &note_id).map_err(|e| e.to_string())
}

/// Удаляет связь по id.
#[tauri::command]
fn delete_connection(id: String) -> Result<(), String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    notes::delete_connection(&vault_path, &id).map_err(|e| e.to_string())
}

/// Проверяет, запущен ли Ollama (GET /api/tags → true если 200).
#[tauri::command]
async fn check_ollama() -> bool {
    notes::check_ollama().await
}

/// Вычисляет embedding через Ollama и сохраняет в SQLite.
#[tauri::command]
async fn embed_note(note_id: String, text: String) -> Result<(), String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    notes::embed_note(&vault_path, &note_id, &text).await.map_err(|e| e.to_string())
}

/// Находит заметки, похожие по смыслу (через Ollama embeddings + cosine similarity).
#[tauri::command]
async fn find_similar_notes(
    text: String,
    exclude_id: String,
    limit: u32,
) -> Result<Vec<notes::LinkCandidate>, String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    notes::find_similar_notes(&vault_path, &text, &exclude_id, limit)
        .await
        .map_err(|e| e.to_string())
}

/// Анализирует текст итога дня через Ollama и возвращает структурированные предложения.
#[tauri::command]
async fn parse_daily_log(
    day_text: String,
    frontmatter_json: String,
) -> Result<voice::DayParseResult, String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    voice::parse_daily_log_impl(&vault_path, &day_text, &frontmatter_json, &config.daily_log_parser_model)
        .await
}

/// Применяет принятые предложения Daily Log-парсера (frontmatter, заметки, Входящие).
#[tauri::command]
fn apply_day_parse_results(
    date: String,
    accepted: Vec<voice::ParseSuggestion>,
) -> Result<(), String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    voice::apply_parse_results_impl(&vault_path, &date, &accepted)
}

/// Транскрибирует аудио через Whisper.cpp. Принимает WAV-байты, возвращает текст.
#[tauri::command]
fn transcribe_audio(audio_bytes: Vec<u8>) -> Result<String, String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    voice::transcribe_audio_impl(&audio_bytes, &config.whisper_bin_path, &config.whisper_model_path)
}

// ── Папки в vault (T5) ───────────────────────────────────────────────────────

/// Возвращает список папок внутри vault/notes/ (относительные пути, разделитель «/»).
#[tauri::command]
fn list_folders() -> Result<Vec<String>, String> {
    let config = load_config().map_err(|e| e.to_string())?.ok_or_else(|| "vault не сконфигурирован".to_string())?;
    notes::list_folders(&PathBuf::from(&config.vault_path)).map_err(|e| e.to_string())
}

/// Создаёт папку внутри vault/notes/{path}.
#[tauri::command]
fn create_folder(path: String) -> Result<(), String> {
    let config = load_config().map_err(|e| e.to_string())?.ok_or_else(|| "vault не сконфигурирован".to_string())?;
    notes::create_folder(&PathBuf::from(&config.vault_path), &path).map_err(|e| e.to_string())
}

/// Переименовывает папку vault/notes/{old_path} → vault/notes/{new_path}.
#[tauri::command]
fn rename_folder(old_path: String, new_path: String) -> Result<(), String> {
    let config = load_config().map_err(|e| e.to_string())?.ok_or_else(|| "vault не сконфигурирован".to_string())?;
    notes::rename_folder(&PathBuf::from(&config.vault_path), &old_path, &new_path).map_err(|e| e.to_string())
}

/// Удаляет папку vault/notes/{path}. Ошибка если внутри есть .md-файлы.
#[tauri::command]
fn delete_folder(path: String) -> Result<(), String> {
    let config = load_config().map_err(|e| e.to_string())?.ok_or_else(|| "vault не сконфигурирован".to_string())?;
    notes::delete_folder(&PathBuf::from(&config.vault_path), &path).map_err(|e| e.to_string())
}

/// Перемещает заметку в другую папку. new_folder="" — переместить в корень.
#[tauri::command]
fn move_note(note_id: String, new_folder: String) -> Result<(), String> {
    let config = load_config().map_err(|e| e.to_string())?.ok_or_else(|| "vault не сконфигурирован".to_string())?;
    notes::move_note(&PathBuf::from(&config.vault_path), &note_id, &new_folder).map_err(|e| e.to_string())
}

// ── Wikilinks + бэклинки (T6) ────────────────────────────────────────────────

/// Находит заметку по точному совпадению заголовка (без учёта регистра).
#[tauri::command]
fn resolve_wikilink(name: String) -> Result<Option<notes::FullNote>, String> {
    let config = load_config().map_err(|e| e.to_string())?.ok_or_else(|| "vault не сконфигурирован".to_string())?;
    notes::resolve_wikilink(&PathBuf::from(&config.vault_path), &name).map_err(|e| e.to_string())
}

/// Возвращает список заметок, в теле которых есть [[note_title]].
#[tauri::command]
fn list_backlinks(note_title: String) -> Result<Vec<notes::FullNote>, String> {
    let config = load_config().map_err(|e| e.to_string())?.ok_or_else(|| "vault не сконфигурирован".to_string())?;
    notes::list_backlinks(&PathBuf::from(&config.vault_path), &note_title).map_err(|e| e.to_string())
}

#[tauri::command]
fn migrate_objects_to_notes() -> Result<u32, String> {
    let config = load_config().map_err(|e| e.to_string())?.ok_or_else(|| "vault не сконфигурирован".to_string())?;
    notes::migrate_objects_to_notes(&PathBuf::from(&config.vault_path))
}

// ── Шкалы (T4) ───────────────────────────────────────────────────────────────

#[tauri::command]
fn list_scales() -> Result<Vec<scales::Scale>, String> {
    let config = load_config().map_err(|e| e.to_string())?.ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let vault_path = PathBuf::from(&config.vault_path);
    // Создаём дефолтную шкалу «Самочувствие» если её ещё нет (идемпотентно)
    scales::init_default_scales(&vault_path).map_err(|e| e.to_string())?;
    scales::list_scales(&vault_path).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_scale(scale: scales::Scale) -> Result<(), String> {
    let config = load_config().map_err(|e| e.to_string())?.ok_or_else(|| "vault не сконфигурирован".to_string())?;
    scales::save_scale(&PathBuf::from(&config.vault_path), &scale).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_scale(id: String) -> Result<(), String> {
    let config = load_config().map_err(|e| e.to_string())?.ok_or_else(|| "vault не сконфигурирован".to_string())?;
    scales::delete_scale(&PathBuf::from(&config.vault_path), &id).map_err(|e| e.to_string())
}

// ── Видение (T3) ─────────────────────────────────────────────────────────────

/// Читает Видение из vault/system/vision.md. Возвращает null если файл ещё не создан.
#[tauri::command]
fn read_vision() -> Result<Option<VisionData>, String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    read_vision_impl(&PathBuf::from(&config.vault_path)).map_err(|e| e.to_string())
}

/// Сохраняет тело Видения в vault/system/vision.md.
#[tauri::command]
fn save_vision(body: String) -> Result<(), String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    save_vision_impl(&PathBuf::from(&config.vault_path), &body).map_err(|e| e.to_string())
}

// ── Объекты (Срез 8) ─────────────────────────────────────────────────────────

#[tauri::command]
fn list_people() -> Result<Vec<objects::Person>, String> {
    let config = load_config().map_err(|e| e.to_string())?.ok_or_else(|| "vault не сконфигурирован".to_string())?;
    objects::list_people(&PathBuf::from(&config.vault_path))
}

#[tauri::command]
fn save_person(person: objects::Person) -> Result<objects::Person, String> {
    let config = load_config().map_err(|e| e.to_string())?.ok_or_else(|| "vault не сконфигурирован".to_string())?;
    objects::save_person(&PathBuf::from(&config.vault_path), person)
}

#[tauri::command]
fn delete_person(id: String) -> Result<(), String> {
    let config = load_config().map_err(|e| e.to_string())?.ok_or_else(|| "vault не сконфигурирован".to_string())?;
    objects::delete_person(&PathBuf::from(&config.vault_path), &id)
}

#[tauri::command]
fn list_books() -> Result<Vec<objects::Book>, String> {
    let config = load_config().map_err(|e| e.to_string())?.ok_or_else(|| "vault не сконфигурирован".to_string())?;
    objects::list_books(&PathBuf::from(&config.vault_path))
}

#[tauri::command]
fn save_book(book: objects::Book) -> Result<objects::Book, String> {
    let config = load_config().map_err(|e| e.to_string())?.ok_or_else(|| "vault не сконфигурирован".to_string())?;
    objects::save_book(&PathBuf::from(&config.vault_path), book)
}

#[tauri::command]
fn delete_book(id: String) -> Result<(), String> {
    let config = load_config().map_err(|e| e.to_string())?.ok_or_else(|| "vault не сконфигурирован".to_string())?;
    objects::delete_book(&PathBuf::from(&config.vault_path), &id)
}

#[tauri::command]
fn list_training_programs() -> Result<Vec<objects::TrainingProgram>, String> {
    let config = load_config().map_err(|e| e.to_string())?.ok_or_else(|| "vault не сконфигурирован".to_string())?;
    objects::list_training_programs(&PathBuf::from(&config.vault_path))
}

#[tauri::command]
fn save_training_program(program: objects::TrainingProgram) -> Result<objects::TrainingProgram, String> {
    let config = load_config().map_err(|e| e.to_string())?.ok_or_else(|| "vault не сконфигурирован".to_string())?;
    objects::save_training_program(&PathBuf::from(&config.vault_path), program)
}

#[tauri::command]
fn delete_training_program(id: String) -> Result<(), String> {
    let config = load_config().map_err(|e| e.to_string())?.ok_or_else(|| "vault не сконфигурирован".to_string())?;
    objects::delete_training_program(&PathBuf::from(&config.vault_path), &id)
}

#[tauri::command]
fn get_todays_scheduled_programs() -> Result<Vec<objects::TrainingProgram>, String> {
    let config = load_config().map_err(|e| e.to_string())?.ok_or_else(|| "vault не сконфигурирован".to_string())?;
    objects::get_todays_scheduled_programs(&PathBuf::from(&config.vault_path))
}

#[tauri::command]
fn log_training_session(program_id: String, date: String, notes: String) -> Result<(), String> {
    let config = load_config().map_err(|e| e.to_string())?.ok_or_else(|| "vault не сконфигурирован".to_string())?;
    objects::log_training_session(&PathBuf::from(&config.vault_path), &program_id, &date, &notes)
}

#[tauri::command]
fn log_reading_session(book_id: String, date: String, pages_read: u32) -> Result<(), String> {
    let config = load_config().map_err(|e| e.to_string())?.ok_or_else(|| "vault не сконфигурирован".to_string())?;
    objects::log_reading_session(&PathBuf::from(&config.vault_path), &book_id, &date, pages_read)
}

// ── Голосовой архив (T9) ─────────────────────────────────────────────────────

/// Вспомогательная функция: возвращает путь к voice-archive.
/// Если поле voice_archive_path пустое — использует сиблинг vault.
fn resolve_voice_archive_path(config: &config::AppConfig) -> std::path::PathBuf {
    if config.voice_archive_path.is_empty() {
        let vault = std::path::PathBuf::from(&config.vault_path);
        vault.parent().unwrap_or(&vault).join("voice-archive")
    } else {
        std::path::PathBuf::from(&config.voice_archive_path)
    }
}

/// Возвращает эффективный путь к voice-archive (с учётом дефолта).
#[tauri::command]
fn get_voice_archive_path() -> Result<String, String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    Ok(resolve_voice_archive_path(&config).to_string_lossy().to_string())
}

/// Сохраняет кастомный путь к voice-archive в конфиг.
/// Передать пустую строку — сбросить к дефолту (сиблинг vault).
#[tauri::command]
fn set_voice_archive_path(path: String) -> Result<(), String> {
    let mut config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    config.voice_archive_path = path;
    save_config(&config).map_err(|e| e.to_string())
}

/// Возвращает список записей голосового архива (audio + transcript статус).
#[tauri::command]
fn list_voice_archive() -> Result<Vec<voice_archive::VoiceEntry>, String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let archive_path = resolve_voice_archive_path(&config);
    voice_archive::list_voice_archive(&archive_path)
}

/// Импортирует аудиофайлы в voice-archive/YYYY/MM/ (копирует, не перемещает).
/// Возвращает результат: импортированы / пропущены / ошибки.
#[tauri::command]
fn import_audio_files(paths: Vec<String>) -> Result<voice_archive::ImportResult, String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let archive_path = resolve_voice_archive_path(&config);
    Ok(voice_archive::import_audio_files(&archive_path, &paths))
}

/// Читает аудиофайл и возвращает его содержимое как base64-строку.
/// Используется для воспроизведения файлов в HTML5 audio через data URL,
/// чтобы обойти ограничения asset-protocol в Tauri 2.
#[tauri::command]
async fn read_audio_base64(path: String) -> Result<String, String> {
    use base64::Engine;
    tokio::task::spawn_blocking(move || {
        let bytes = std::fs::read(&path)
            .map_err(|e| format!("Не удалось прочитать аудиофайл: {e}"))?;
        Ok(base64::engine::general_purpose::STANDARD.encode(&bytes))
    })
    .await
    .map_err(|e| format!("Задача прервана: {e}"))?
}

/// Транскрибирует файл из голосового архива через Whisper.cpp.
/// Сохраняет .md рядом с аудио с таймкодами [HH:MM:SS].
/// Возвращает текст транскрипта.
#[tauri::command]
async fn transcribe_archive_file(audio_path: String) -> Result<String, String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    tokio::task::spawn_blocking(move || {
        voice_archive::transcribe_archive_file(
            std::path::Path::new(&audio_path),
            &config.whisper_bin_path,
            &config.whisper_model_path,
            &config.ffmpeg_path,
        )
    })
    .await
    .map_err(|e| format!("Задача прервана: {e}"))?
}

/// Рекурсивно импортирует все аудиофайлы из указанной папки.
/// Дата берётся из имени файла или из структуры папок (год/месяц).
#[tauri::command]
fn import_audio_folder(folder: String) -> Result<voice_archive::ImportResult, String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let archive_path = resolve_voice_archive_path(&config);
    Ok(voice_archive::import_audio_folder(&archive_path, std::path::Path::new(&folder)))
}

/// Сохраняет аудиобайты (WAV) в архив как запись конкретного дня (T11).
/// Если transcript непустой — сохраняет рядом .md транскрипт.
/// Возвращает путь к аудиофайлу; вызывающий устанавливает voice_link дня.
#[tauri::command]
async fn save_recording_for_day(
    audio_bytes: Vec<u8>,
    date: String,
    transcript: String,
) -> Result<String, String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let archive_path = resolve_voice_archive_path(&config);
    tokio::task::spawn_blocking(move || {
        voice_archive::save_recording_for_day(
            &archive_path,
            &audio_bytes,
            &date,
            if transcript.is_empty() { None } else { Some(&transcript) },
        )
    }).await.map_err(|e| e.to_string())?
}

/// Ищет по тексту транскриптов. Пустой запрос возвращает все записи.
#[tauri::command]
fn search_voice_archive(query: String) -> Result<Vec<voice_archive::VoiceEntry>, String> {
    let config = load_config()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "vault не сконфигурирован".to_string())?;
    let archive_path = resolve_voice_archive_path(&config);
    voice_archive::search_voice_archive(&archive_path, &query)
}

/// Читает текст транскрипта по абсолютному пути.
#[tauri::command]
fn read_voice_transcript(transcript_path: String) -> Result<String, String> {
    voice_archive::read_voice_transcript(&transcript_path)
}

/// Скрывает окно быстрой записи (вызывается из QuickCapture.tsx после сохранения/отмены).
#[tauri::command]
async fn close_quick_capture(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("quick-capture") {
        win.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            // Окно быстрой записи (скрыто при запуске)
            tauri::WebviewWindowBuilder::new(
                app,
                "quick-capture",
                tauri::WebviewUrl::App("quick-capture.html".into()),
            )
            .title("Быстрая запись")
            .inner_size(480.0, 260.0)
            .decorations(false)
            .always_on_top(true)
            .visible(false)
            .center()
            .build()?;

            // При закрытии главного окна — скрывать, а не завершать приложение
            if let Some(main_win) = app.get_webview_window("main") {
                let win_clone = main_win.clone();
                main_win.on_window_event(move |event| {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        let _ = win_clone.hide();
                    }
                });
            }

            // Системный трей
            use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
            use tauri::tray::TrayIconBuilder;

            let qc_item = MenuItem::with_id(app, "qc", "Быстрая запись", true, None::<&str>)?;
            let show_item = MenuItem::with_id(app, "show", "Открыть дашборд", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let quit_item = MenuItem::with_id(app, "quit", "Выход", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&qc_item, &show_item, &sep, &quit_item])?;

            TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .menu(&menu)
                .show_menu_on_left_click(true)
                .tooltip("Личный дашборд")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "qc" => {
                        if let Some(win) = app.get_webview_window("quick-capture") {
                            let _ = win.center();
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                    }
                    "show" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .build(app)?;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_vault_path,
            set_vault_path,
            clear_vault_path,
            is_vault_valid,
            get_app_config,
            save_voice_config,
            save_detective_config,
            get_detective_insights,
            run_pattern_detective,
            oracle_query,
            assistant_query,
            transcribe_audio,
            parse_daily_log,
            apply_day_parse_results,
            read_habit_config,
            read_day,
            save_day,
            set_day_voice_link,
            read_days_range,
            read_day_body,
            save_day_body,
            list_states,
            save_state,
            list_goals,
            save_goal,
            update_goal_status,
            save_retro_note,
            list_goal_retros,
            get_graph_data,
            save_habit_config,
            transfer_task,
            list_all_tasks,
            list_inbox,
            save_inbox_item,
            delete_inbox_item,
            show_quick_capture,
            close_quick_capture,
            run_claude,
            save_note,
            list_notes,
            save_full_note,
            delete_note,
            save_connection,
            list_connections,
            delete_connection,
            check_ollama,
            embed_note,
            find_similar_notes,
            list_folders,
            create_folder,
            rename_folder,
            delete_folder,
            move_note,
            resolve_wikilink,
            list_backlinks,
            migrate_objects_to_notes,
            list_scales,
            save_scale,
            delete_scale,
            read_vision,
            save_vision,
            list_people,
            save_person,
            delete_person,
            list_books,
            save_book,
            delete_book,
            list_training_programs,
            save_training_program,
            delete_training_program,
            get_todays_scheduled_programs,
            log_training_session,
            log_reading_session,
            get_voice_archive_path,
            set_voice_archive_path,
            list_voice_archive,
            import_audio_files,
            import_audio_folder,
            transcribe_archive_file,
            read_audio_base64,
            search_voice_archive,
            read_voice_transcript,
            save_recording_for_day,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}